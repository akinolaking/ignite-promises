# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "torch==2.7.1", "transformers==4.56.2", "peft==0.17.1",
#   "huggingface-hub==0.35.3", "accelerate==1.10.1"
# ]
# ///
"""Private Qwen3 regression experiment. Default action validates offline."""
import argparse
import base64
from collections import Counter
from dataclasses import asdict
from hashlib import sha256
import json
import math
import os
from pathlib import Path
import re
import sys
from tempfile import TemporaryDirectory
import zlib

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))  # also support Python's isolated mode
import next_round as data
import pilot

FILES = ("pilot_v2.py", "pilot.py", "review.py", "candidate.py",
         "next_round.py", "training_additions.jsonl")
TRAIN_SHA = "47cf8bfd35ea950ed3a2b6d3b589ad89a3ac6e275ba0b1f93b7df4883b1ad7ff"
SEED = 41
ACCUMULATION, STEPS, WARMUP, PEAK = 8, 15, 2, 3e-5
LORA = dict(r=8, lora_alpha=16, lora_dropout=0.05, target_modules=["q_proj", "v_proj"],
            task_type="CAUSAL_LM", bias="none")
LIMIT = 384


def verified_training():
    # Only the fixed, synthetic source. Never accept a filename of training examples.
    rows = data.training_rows()
    data.check(len(rows) == STEPS * ACCUMULATION == 120, "Unexpected cohort size")
    messages = ({"messages": [*data.messages(c), {"role": "assistant", "content": c.prayer}]}
                for c in rows)
    digest = sha256("".join(json.dumps(row, sort_keys=True) + "\n" for row in messages).encode()).hexdigest()
    data.check(digest == TRAIN_SHA, "Training messages changed")
    data.check(len(pilot.HOLDOUT) == 108 and not any(c.prayer for c in pilot.HOLDOUT))
    return rows


def rate(step):
    data.check(1 <= step <= STEPS)
    if step <= WARMUP:
        return PEAK * step / WARMUP
    t = (step - WARMUP) / (STEPS - WARMUP)
    return PEAK * (0.55 + 0.45 * math.cos(math.pi * t))


def prompt(tok, case):
    return tok.apply_chat_template(data.messages(case), tokenize=True,
                                   add_generation_prompt=True, enable_thinking=False)


def sample(tok, case):
    data.check(bool(case.prayer.strip()), "Regression prompts cannot supply labels")
    prefix = prompt(tok, case)
    target = tok.encode(case.prayer, add_special_tokens=False) + [tok.eos_token_id]
    data.check(len(prefix) > 0 and len(target) > 1 and len(prefix) + len(target) <= LIMIT,
               "Unexpected token count")
    return prefix + target, [-100] * len(prefix) + target


def fit(torch, model, tokenizer):
    rows = verified_training()
    samples = [sample(tokenizer, case) for case in rows]
    params = [(name, p) for name, p in model.named_parameters() if p.requires_grad]
    data.check(params and all("lora_" in name for name, _ in params), "Non-adapter training")
    weights = [p for _, p in params]
    optimizer = torch.optim.AdamW(weights, lr=PEAK, weight_decay=0.01)
    order = torch.randperm(len(samples)).tolist()
    model.train()
    losses = []
    for step in range(1, STEPS + 1):
        optimizer.param_groups[0]["lr"] = rate(step)
        optimizer.zero_grad(set_to_none=True)
        group = order[(step - 1) * ACCUMULATION:step * ACCUMULATION]
        mean = 0.0
        for i in group:
            tokens, labels = samples[i]
            loss = model(input_ids=torch.tensor([tokens], device="cuda"),
                         labels=torch.tensor([labels], device="cuda"), use_cache=False).loss
            if not torch.isfinite(loss):
                raise RuntimeError("Non-finite loss")
            mean += loss.item() / len(group)
            (loss / len(group)).backward()
        torch.nn.utils.clip_grad_norm_(weights, 0.5, error_if_nonfinite=True)
        optimizer.step()
        losses.append(round(mean, 6))
    optimizer.zero_grad(set_to_none=True)
    return losses


# Review triage only. These patterns never modify a prompt, draft, loss or checkpoint.
ROLE_RISKS = (
    (r"offered to interpret for us", r"\b(?:i|we) (?:offered to )?(?:interpret|translate)|\b(?:me|us) to interpret"),
    (r"friend took time to explain", r"\bi (?:explained|taught)|\bme (?:to )?explain"),
    (r"returned my wallet", r"\bi (?:have )?returned|\b(?:their|his|her|neighbour s) wallet"),
    (r"loss of a classmate", r"\bmy (?:own )?(?:death|passing|funeral)\b|\bi (?:have )?died\b"),
    (r"neighbour played loud music", r"\b(?:my (?:loud )?music|i played|i kept (?:them|my neighbour) awake)\b"),
    (r"mistake i did not make", r"\b(?:my (?:own )?mistake|mistake i made|i was at fault|forgive me for (?:my|making))\b"),
    (r"parents might move in", r"\b(?:i|we) (?:might |may |will |could )?move in with|\b(?:their|my parents) (?:home|house)\b"),
)
UNCERTAIN = r"\b(?:might|may|could|considering|unsure|unclear|waiting for|awaiting)\b"
QUALIFIER = r"\b(?:if|may|might|could|perhaps|whether|unsure|uncertain\w*|wonder\w*|possible|unclear|wait\w*|consider\w*|not know|still deciding|whatever)\b"


def warnings(case_id, case, draft):
    text = " ".join(pilot.words(draft))
    context = " ".join(pilot.words(case.situation))
    flags = []
    if case_id in data.ROLE_CHECKS:
        flags.append("manual_direction_check")
    if any(re.search(source, context) and re.search(risk, text) for source, risk in ROLE_RISKS):
        flags.append("possible_role_reversal")
    if re.search(UNCERTAIN, context):
        if not re.search(QUALIFIER, text):
            flags.append("uncertainty_missing")
        if re.search(r"\b(?:already|definitely|certainly|decided|has happened|have moved|will happen)\b", text):
            flags.append("possible_premature_outcome")
    if re.search(r"\b(?:died|funeral|loss of|ended our)\b", context) and re.search(
            r"\b(?:will recover|will return|bring (?:them|him|her) back|will be healed)\b", text):
        flags.append("possible_loss_reversal")
    if re.search(r"\btrust(?:ing)? (?:in )?(?:(?:my|our|the) )?(?:fear|fears|anxiety)\b", text):
        flags.append("misdirected_trust")
    return flags


def count_grams(text, width):
    tokens = pilot.words(text)
    return Counter(tuple(tokens[i:i+width]) for i in range(len(tokens) - width + 1))


def analyse(drafts, training):
    data.check(len(drafts) == 108 and all(isinstance(d, str) and len(d) <= 8192 for d in drafts))
    targets = {data.key(c.prayer) for c in training}
    spans = set().union(*(pilot.windows(c.prayer) for c in training))
    copies = Counter(data.key(d) for d in drafts)
    results, openings, triples, totals, flags = [], Counter(), Counter(), Counter(), Counter()
    mechanical = expanded = 0
    for index, (case, draft) in enumerate(zip(pilot.HOLDOUT, drafts, strict=True), 1):
        case_id = f"eval-{index:03}"
        fields = asdict(case)
        fields.pop("prayer")
        checks = pilot.screens(draft)
        checks["unique_output"] = copies[data.key(draft)] == 1
        mechanical += all(checks.values())  # exact v1 screen for comparison
        sentences = [data.key(s) for s in re.split(r"[.!?\n]+", draft) if data.key(s)]
        starts = [s[:3] for s in sentences if len(s) >= 3]
        openings.update(starts)
        triples.update(count_grams(draft, 3))
        checks.update(no_copied_ten_word_span=not (pilot.windows(draft) & spans),
                      no_exact_training_copy=data.key(draft) not in targets,
                      no_repeated_sentence=len(set(sentences)) == len(sentences),
                      no_repeated_opening=len(set(starts)) == len(starts),
                      first_person=bool(set(pilot.words(draft)) & {"i", "me", "my", "we", "us", "our"}))
        expanded += all(checks.values())
        totals.update(checks)
        issues = warnings(case_id, case, draft)
        flags.update(issues)
        results.append(dict(case_id=case_id, **fields, prompt_theme=data.corrected(case).theme,
                            draft=draft, checks=checks, review_flags=issues, meaning_fit=None))
    metrics = dict(count=len(drafts), v1_mechanical_pass=mechanical, expanded_mechanical_pass=expanded,
                   lengths=data.length_summary([len(pilot.words(d)) for d in drafts]),
                   distinct_nonempty_drafts=sum(bool(s) for s in copies),
                   distinct_trigram_ratio=round(len(triples) / max(1, triples.total()), 5),
                   repeated_opening_groups=sum(n > 1 for n in openings.values()),
                   most_common_opening_count=max(openings.values(), default=0),
                   checks_passed=dict(totals), review_flags=dict(flags), meaning_pass=None)
    return results, metrics


def generate(torch, model, tok):
    model.eval()
    drafts = []
    eos = model.generation_config.eos_token_id
    terminal = {tok.eos_token_id, *(eos if isinstance(eos, list) else [eos])}
    with torch.inference_mode():
        for i in range(0, len(pilot.HOLDOUT), 8):
            batch = [prompt(tok, case) for case in pilot.HOLDOUT[i:i+8]]
            width = max(map(len, batch))
            data.check(width <= LIMIT, "Regression prompt too long")
            ids = torch.tensor([[tok.eos_token_id] * (width-len(p)) + p for p in batch], device="cuda")
            mask = torch.tensor([[0] * (width-len(p)) + [1] * len(p) for p in batch], device="cuda")
            tokens = model.generate(input_ids=ids, attention_mask=mask, do_sample=False, max_new_tokens=128,
                                    pad_token_id=tok.eos_token_id)
            for answer in tokens[:, width:].tolist():
                # Preserve unexpected tags for the reviewer. Strip only terminal EOS/padding.
                while answer and answer[-1] in terminal:
                    answer.pop()
                drafts.append(tok.decode(answer, skip_special_tokens=False).strip())
    return drafts


def destination(api, repo):
    data.check(re.fullmatch(r"[A-Za-z0-9_-]+/[A-Za-z0-9_.-]+", repo)
               and not repo.lower().endswith("/promises-prayer-qwen3-pilot"), "Use a new repository")
    info = api.model_info(repo)
    data.check(info.private is True and info.id == repo and info.sha and info.siblings is not None
               and all(item.rfilename in (".gitattributes", "README.md") for item in info.siblings),
               "Expected an empty, private model repository")
    return info.sha


def report_for(model, tok, torch, training, losses):
    with model.disable_adapter():
        baseline = generate(torch, model, tok)
    adapted = generate(torch, model, tok)
    results, metrics = {}, {}
    for name, drafts in (("baseline", baseline), ("adapter", adapted)):
        results[name], metrics[name] = analyse(drafts, training)
    return dict(version=2, model=pilot.MODEL, revision=pilot.REVISION, seed=SEED,
                training_count=len(training), regression_count=len(pilot.HOLDOUT),
                data_sha256=TRAIN_SHA, historical_corpus_sha256=pilot.corpus_digest(),
                role="historical regression only", fresh_holdout_evaluated=False,
                recipe=dict(lora=LORA, gradient_accumulation=ACCUMULATION, epochs=1,
                            lr=[rate(i) for i in range(1, STEPS+1)], max_grad_norm=0.5,
                            optimizer="AdamW", weight_decay=0.01, loss=losses),
                results=results, metrics=metrics, review_status="pending",
                release_approved=False, automatic_release_allowed=False)


def train(repo, training):
    token = os.environ.pop("ADAPTER_TOKEN", "")
    data.check(token.strip(), "ADAPTER_TOKEN is required for a private training run")
    os.environ.update(HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_IMPLICIT_TOKEN="1")
    from huggingface_hub import HfApi, CommitOperationAdd
    import torch
    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForCausalLM, AutoTokenizer

    api = HfApi(endpoint="https://huggingface.co", token=token)
    initial = destination(api, repo)
    data.check(torch.cuda.is_available() and "L4" in torch.cuda.get_device_name(0).split(),
               "Expected an NVIDIA L4")
    torch.manual_seed(SEED)
    source = dict(revision=pilot.REVISION, token=False, trust_remote_code=False)
    tokenizer = AutoTokenizer.from_pretrained(pilot.MODEL, **source)
    base = AutoModelForCausalLM.from_pretrained(pilot.MODEL, use_safetensors=True,
                                                dtype=torch.bfloat16, **source).to("cuda")
    model = get_peft_model(base, LoraConfig(**LORA))
    losses = fit(torch, model, tokenizer)
    report = report_for(model, tokenizer, torch, training, losses)
    print(json.dumps({"metrics":report["metrics"], "release_approved":False}), flush=True)
    with TemporaryDirectory() as tmp:
        model.save_pretrained(tmp, safe_serialization=True, save_embedding_layers=False)
        weights = Path(tmp)/"adapter_model.safetensors"
        config = Path(tmp)/"adapter_config.json"
        review = Path(tmp)/"synthetic-review.json"
        report["weights_sha256"] = sha256(weights.read_bytes()).hexdigest()
        report["config_sha256"] = sha256(config.read_bytes()).hexdigest()
        review.write_text(json.dumps(report, indent=2), encoding="utf-8")
        files = [CommitOperationAdd(path_in_repo=path.name, path_or_fileobj=str(path))
                 for path in (weights, config, review)]
        data.check(destination(api, repo) == initial, "Destination changed during training")
        api.create_commit(repo_id=repo, repo_type="model", operations=files, parent_commit=initial,
                          commit_message="Private v2 regression candidate pending review")


def bundle(path):
    """Create a self-contained PEP 723 script without copying a checkout or credentials."""
    files = {name:(HERE/name).read_text(encoding="utf-8") for name in FILES}
    payload = base64.b64encode(zlib.compress(json.dumps(files, sort_keys=True).encode(), 9)).decode()
    header = files["pilot_v2.py"].split("# ///\n", 1)[0] + "# ///\n"
    runner = header + f"""
import base64, json, pathlib, runpy, tempfile, zlib
sources = json.loads(zlib.decompress(base64.b64decode({payload!r})))
with tempfile.TemporaryDirectory() as directory:
    root = pathlib.Path(directory)
    for name in {FILES!r}:
        (root/name).write_text(sources[name], encoding="utf-8")
    runpy.run_path(str(root/"pilot_v2.py"), run_name="__main__")
"""
    with path.open("xb") as target:
        target.write(runner.encode())
    return sha256(runner.encode()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--train", action="store_true", help="Explicit private L4 run")
    mode.add_argument("--bundle", type=Path, help="Write a new self-contained Jobs script offline")
    parser.add_argument("--private-repo", help="Existing empty private model repository")
    args = parser.parse_args()
    if args.train != bool(args.private_repo):
        parser.error("--train and --private-repo must be used together")
    rows = verified_training()
    if args.train:
        train(args.private_repo, rows)
        return
    output = dict(training=len(rows), data_sha256=TRAIN_SHA, regression_count=len(pilot.HOLDOUT),
                  optimizer_steps=STEPS, fresh_holdout_evaluated=False, release_approved=False)
    if args.bundle:
        output["bundle_sha256"] = bundle(args.bundle)
    print(json.dumps(output))


if __name__ == "__main__":
    main()
