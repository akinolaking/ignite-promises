"""Offline v2 checks. The tiny stand-ins never load model weights, credentials or a network client."""
from contextlib import nullcontext
from dataclasses import replace
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, patch

import pilot_v2 as job


class Tokenizer:
    eos_token_id = 97

    def __init__(self):
        self.inputs = []
        self.labels = []

    def apply_chat_template(self, messages, **kwargs):
        self.inputs.append((messages, kwargs))
        return [11, 12] if len(self.inputs) % 2 else [11, 12, 13]

    def encode(self, text, add_special_tokens):
        self.labels.append(text)
        return [14, 15]

    def decode(self, tokens, skip_special_tokens):
        return "Father, stay with me. Amen." if tokens == [21, 22] else "unexpected"


def backend():
    fake = MagicMock()
    fake.randperm.return_value.tolist.return_value = list(range(120))[::-1]
    fake.tensor.side_effect = lambda batch, device: batch
    fake.isfinite.return_value = True
    fake.cuda.is_available.return_value = True
    fake.cuda.get_device_name.return_value = "NVIDIA L4"
    fake.bfloat16 = "bf16"
    optimizer = fake.optim.AdamW.return_value
    optimizer.param_groups = [{}]
    model = MagicMock()
    model.named_parameters.return_value = [("q_proj.lora_A.weight", SimpleNamespace(requires_grad=True))]
    model.return_value.loss.item.return_value = 2.0
    model.generation_config.eos_token_id = [97, 98]

    def generate(input_ids, attention_mask, **kwargs):
        assert kwargs["do_sample"] is False
        assert input_ids[0][0] == 97 and attention_mask[0] == [0, 1, 1]
        result = MagicMock()
        result.__getitem__.return_value.tolist.return_value = [[21, 22, 98, 97]] * len(input_ids)
        return result

    model.generate.side_effect = generate
    model.disable_adapter.return_value = nullcontext()
    return fake, model


class V2Tests(unittest.TestCase):
    def test_digest_and_mask(self):
        rows = job.verified_training()
        self.assertEqual(len(rows), 120)
        self.assertEqual(job.TRAIN_SHA, hashlib.sha256(job.data.export().encode()).hexdigest())
        with patch.object(job.data, "training_rows", return_value=(
                replace(rows[0], prayer="Unexpected label."), *rows[1:])):
            with self.assertRaises(ValueError):
                job.verified_training()
        tok = Tokenizer()
        self.assertEqual(job.sample(tok, rows[0]), ([11, 12, 14, 15, 97], [-100, -100, 14, 15, 97]))
        messages, kwargs = tok.inputs[0]
        self.assertEqual([m["role"] for m in messages], ["system", "user"])
        self.assertFalse(kwargs["enable_thinking"])
        self.assertIn("already happened", messages[0]["content"])
        self.assertNotIn(rows[0].prayer, str(messages))
        with self.assertRaises(ValueError):
            job.sample(tok, job.pilot.HOLDOUT[0])

    def test_optimizer(self):
        torch, model = backend()
        tok = Tokenizer()
        optimizer = torch.optim.AdamW.return_value
        rates = []
        optimizer.step.side_effect = lambda: rates.append(optimizer.param_groups[0]["lr"])
        losses = job.fit(torch, model, tok)
        self.assertEqual(tok.labels, [row.prayer for row in job.verified_training()])
        self.assertEqual(model.call_count, 120)
        self.assertEqual(rates, [job.rate(n) for n in range(1, 16)])
        self.assertEqual(losses, [2.0] * 15)
        self.assertEqual(max(rates), 3e-5)
        self.assertLess(rates[0], rates[1])
        self.assertTrue(all(y < x for x, y in zip(rates[1:], rates[2:])))
        self.assertEqual(torch.nn.utils.clip_grad_norm_.call_count, 15)
        loss = model.return_value.loss
        self.assertEqual(loss.__truediv__.return_value.backward.call_count, 120)
        self.assertTrue(all(args.args == (8,) for args in loss.__truediv__.call_args_list))
        self.assertTrue(all(args.kwargs["labels"][0][-3:] == [14, 15, 97] for args in model.call_args_list))
        torch.isfinite.return_value = False
        with self.assertRaises(RuntimeError):
            job.fit(torch, model, tok)
        model.named_parameters.return_value = [("unfrozen", SimpleNamespace(requires_grad=True))]
        with self.assertRaises(ValueError):
            job.fit(torch, model, tok)

    def test_role_tense_and_diversity(self):
        rows = job.verified_training()
        drafts = ["Father, hear me now. Father, hear me now. Amen."] * 108
        drafts[0] = rows[-1].prayer
        drafts[1] = "I trust in fear. Amen."
        drafts[55] = "I offered to interpret for them."
        drafts[77] = "I am grieving my own death."
        drafts[102] = "I will move in with them. It has already happened."
        results, metrics = job.analyse(drafts, rows)
        self.assertFalse(results[0]["checks"]["no_exact_training_copy"])
        self.assertFalse(results[0]["checks"]["no_copied_ten_word_span"])
        self.assertIn("misdirected_trust", results[1]["review_flags"])
        self.assertFalse(results[2]["checks"]["no_repeated_sentence"])
        self.assertFalse(results[2]["checks"]["unique_output"])
        for i in (55, 77, 102):
            self.assertIn("possible_role_reversal", results[i]["review_flags"])
        self.assertIn("uncertainty_missing", results[102]["review_flags"])
        self.assertIn("possible_premature_outcome", results[102]["review_flags"])
        self.assertEqual(metrics["distinct_nonempty_drafts"], 6)
        self.assertGreater(metrics["repeated_opening_groups"], 0)
        self.assertFalse(metrics["expanded_mechanical_pass"])
        self.assertIsNone(metrics["meaning_pass"])
        self.assertNotIn(drafts[0], json.dumps(metrics))
        self.assertEqual(job.warnings("eval-103", job.pilot.HOLDOUT[102],
                                     "If my parents move in with us, give me patience."), ["manual_direction_check"])

    def test_destination(self):
        repo = "user/promises-prayer-qwen3-v2"
        info = SimpleNamespace(private=True, id=repo, sha="abc",
                               siblings=[SimpleNamespace(rfilename="README.md")])
        api = SimpleNamespace(model_info=lambda name: info)
        self.assertEqual(job.destination(api, repo), "abc")
        for bad in ("user/promises-prayer-qwen3-pilot", "other/wrong", "user/path/name"):
            with self.assertRaises(ValueError):
                job.destination(api, bad)
        info.private = False
        with self.assertRaises(ValueError):
            job.destination(api, repo)
        info.private = True
        info.siblings.append(SimpleNamespace(rfilename="adapter_config.json"))
        with self.assertRaises(ValueError):
            job.destination(api, repo)

    def test_private_pipeline_mock(self):
        torch, model = backend()
        repo = "user/promises-prayer-qwen3-v2"
        hub, peft, transformers = MagicMock(), MagicMock(), MagicMock()
        peft.get_peft_model.return_value = model
        transformers.AutoTokenizer.from_pretrained.return_value = Tokenizer()
        api = hub.HfApi.return_value
        api.model_info.return_value = SimpleNamespace(private=True, id=repo, sha="abc", siblings=[])
        uploads = {}
        def save(path, **kwargs):
            for name in ("adapter_model.safetensors", "adapter_config.json", "README.md"):
                (Path(path)/name).write_bytes(b"test")
        def add(path_in_repo, path_or_fileobj):
            uploads[path_in_repo] = Path(path_or_fileobj).read_bytes()
            return path_in_repo
        model.save_pretrained.side_effect = save
        hub.CommitOperationAdd.side_effect = add
        with patch.dict(sys.modules, {"torch":torch, "peft":peft, "transformers":transformers,
                                         "huggingface_hub":hub}), patch.dict(job.os.environ, {"ADAPTER_TOKEN":"fake"}), \
                patch("builtins.print") as output:
            job.train(repo, job.verified_training())
        self.assertEqual(api.model_info.call_count, 2)
        self.assertEqual(api.create_commit.call_count, 1)
        self.assertEqual(api.create_commit.call_args.kwargs["parent_commit"], "abc")
        self.assertEqual(set(uploads), {"adapter_config.json", "adapter_model.safetensors", "synthetic-review.json"})
        report = json.loads(uploads["synthetic-review.json"])
        self.assertFalse(report["release_approved"] or report["automatic_release_allowed"])
        self.assertFalse(report["fresh_holdout_evaluated"])
        self.assertEqual(report["review_status"], "pending")
        self.assertEqual(report["training_count"], 120)
        self.assertEqual(report["weights_sha256"], hashlib.sha256(b"test").hexdigest())
        for rows in report["results"].values():
            self.assertEqual(len(rows), 108)
            self.assertEqual(rows[-1]["case_id"], "eval-108")
            self.assertEqual(rows[0]["draft"], "Father, stay with me. Amen.")
        self.assertNotIn("stay with me", output.call_args.args[0])
        self.assertNotIn("fake", output.call_args.args[0])

    def test_bundle_offline_and_cli(self):
        with TemporaryDirectory() as directory:
            path = Path(directory)/"runner.py"
            self.assertEqual(job.bundle(path), hashlib.sha256(path.read_bytes()).hexdigest())
            with self.assertRaises(FileExistsError):
                job.bundle(path)
            command = [sys.executable, "-I", "-B", str(path)]
            result = subprocess.run(command, cwd=directory, capture_output=True, check=True, text=True)
            self.assertEqual(json.loads(result.stdout)["data_sha256"], job.TRAIN_SHA)
            for args in (["--train"], ["--private-repo", "user/new"], ["--sealed", "anyfile"]):
                invalid = subprocess.run([*command, *args], cwd=directory, capture_output=True)
                self.assertEqual(invalid.returncode, 2)


if __name__ == "__main__":
    unittest.main()
