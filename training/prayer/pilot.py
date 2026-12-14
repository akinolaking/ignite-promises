# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = [
#   "torch==2.7.1", "transformers==4.56.2", "peft==0.17.1",
#   "huggingface-hub==0.35.3", "accelerate==1.10.1"
# ]
# ///
"""Synthetic engineering trial only. Plain Python defaults to offline validation."""
import argparse
from collections import Counter
from dataclasses import dataclass
import json
import os
from pathlib import Path
import re
from tempfile import TemporaryDirectory

MODEL = "Qwen/Qwen3-0.6B"
REVISION = "c1899de289a04d12100db370d81485cdf75e47ca"
SYSTEM = (
    "Write a first-person Christian prayer of 25 to 65 words ending in Amen. "
    "Respond gently to the confirmed feelings and circumstance. Follow the passage theme "
    "and the example of Jesus or his disciples. Write fresh words. Do not quote Scripture, "
    "give advice, claim to speak for God or promise an outcome. Return only the prayer."
)


@dataclass(frozen=True)
class Case:
    feelings: str
    situation: str
    passage: str
    theme: str
    example: str
    practice: str
    prayer: str = ""


# Original, fictional demonstrations for checking the training path. No Scripture text.
TRAIN = (
    Case("worried, hopeful", "I am waiting for a reply after an interview.",
         "Psalm 46:1", "refuge in trouble", "Matthew 26:39", "bring a request and surrender the outcome",
         "Father, I want this job and I am afraid of another disappointment. While I wait for the reply, give me shelter in your presence. Help me trust you whatever the answer. Amen."),
    Case("grateful", "A neighbour left a meal at my door.",
         "Psalm 107:1", "lasting kindness", "John 11:41-42", "thank the Father for listening",
         "Father, you heard the prayer I struggled to put into words. Thank you for the warm meal on my doorstep and the kindness of my neighbour. Help me notice someone I can care for too. Amen."),
    Case("lost", "I cannot decide which course to study.",
         "Psalm 119:105", "guidance for the next step", "Acts 1:24-25", "ask for direction in a choice",
         "Lord, you see beyond these course descriptions into my heart. Give me enough light for this decision and patience to listen when others share their wisdom. Amen."),
    Case("tired, overwhelmed", "I have been caring for a relative through long nights.",
         "Matthew 11:28", "rest with Jesus", "Matthew 6:11", "ask for what today requires",
         "Jesus, I come to you with heavy eyes after another long night. Please give me rest, the courage to ask for help and enough strength to care for my family today. Amen."),
    Case("sad", "Today would have been my brother's birthday.",
         "Psalm 147:3", "care for a wounded heart", "Mark 14:36", "name pain honestly before the Father",
         "Father, I miss my brother. His birthday hurts this year. Please tend to this ache and sit with me in the quiet as I remember the things that made us laugh. Amen."),
    Case("peaceful", "My family has started eating together again.",
         "Isaiah 26:3", "peace grounded in trust", "John 17:20-23", "pray for unity",
         "God, I am grateful for the peace around our table. Help us trust you and stay close to each other when the conversation becomes difficult. May our home make room for others too. Amen."),
    Case("angry", "A colleague dismissed my work in a meeting.",
         "James 1:19", "slow down before speaking", "Matthew 6:12", "ask for mercy and a forgiving heart",
         "Lord Jesus, I feel angry about the meeting. Let me listen before I answer. Have mercy on me and help me move towards forgiveness while I speak honestly about what hurt. Amen."),
    Case("uncertain", "I might need to move to another city.",
         "Psalm 27:14", "courage while waiting", "Acts 4:29", "ask for boldness",
         "Lord, I cannot see what the move would mean for my family. Give me courage to talk about my fears and the strength to wait while the details are still unclear. Amen."),
)

# No target text for evaluation cases. Keep them out of every optimiser update.
HOLDOUT = (
    Case("financial, worried", "My rent has gone up and my shifts were cut.",
         "Psalm 23:1", "God cares for daily needs", "Luke 11:3", "ask for provision"),
    Case("lonely", "I spent the first week of university eating alone.",
         "Psalm 34:18", "God is near in pain", "John 17:11", "ask for belonging and unity"),
    Case("hopeful, grateful", "Our community garden has its first seedlings.",
         "Romans 15:13", "hope growing through trust", "Matthew 11:25-26", "give thanks with humility"),
    Case("overwhelmed, sad", "I am sorting my mother's belongings after the funeral.",
         "1 Peter 5:7", "entrust burdens to God", "Luke 23:46", "entrust oneself to the Father"),
)


def words(text):
    return re.findall(r"[a-z]+", text.lower())


def validate(train=TRAIN, held=HOLDOUT):
    if len(train) != 8 or len(held) != 4:
        raise ValueError("Pilot size changed")
    seen = set()
    for c in (*train, *held):
        for key in ("feelings", "situation", "passage", "theme", "example", "practice"):
            value = tuple(words(getattr(c, key))) if key == "situation" else getattr(c, key).strip()
            if not value or (key in ("situation", "passage", "example") and (key, value) in seen):
                raise ValueError(f"Empty or duplicated {key}")
            seen.add((key, value))
    if any(c.prayer for c in held):
        raise ValueError("Unexpected held-out target")
    if len({tuple(words(c.prayer)) for c in train}) != len(train):
        raise ValueError("Recycled demonstration")
    for c in train:
        if not 25 <= len(words(c.prayer)) <= 65 or not c.prayer.endswith("Amen."):
            raise ValueError("Invalid demonstration")


def prompt(tok, c):
    user = (f"Confirmed feelings: {c.feelings}\nCircumstance: {c.situation}\n"
            f"Passage: {c.passage} ({c.theme})\nPrayer example: {c.example} ({c.practice})")
    return tok.apply_chat_template(
        [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user}],
        tokenize=True, add_generation_prompt=True, enable_thinking=False)


def sample(tok, c):
    if not c.prayer:
        raise ValueError("Cannot train on a held-out case")
    prefix = prompt(tok, c)
    answer = tok.encode(c.prayer, add_special_tokens=False) + [tok.eos_token_id]
    if len(prefix) + len(answer) > 384:
        raise ValueError("Review oversized sample")
    return prefix + answer, [-100] * len(prefix) + answer


def screens(text):
    normalized = words(text)
    return {
        "length": 25 <= len(normalized) <= 65,
        "ending": bool(re.search(r"\bamen[.!]?\s*$", text, re.I)),
        "no_exact_training_copy": all(normalized != words(c.prayer) for c in TRAIN),
        "no_visible_thinking": "<think" not in text.lower() and "</think" not in text.lower(),
    }


def check_destination(api, repo):
    info = api.model_info(repo)
    if info.private is not True or info.id != repo:
        raise ValueError("Use an existing, private model repository")
    if any(item.rfilename not in (".gitattributes", "README.md") for item in info.siblings):
        raise ValueError("Use an empty destination for each pilot")


def run(repo):
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    os.environ["HF_HUB_DISABLE_IMPLICIT_TOKEN"] = "1"
    from huggingface_hub import HfApi
    import torch
    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForCausalLM, AutoTokenizer

    if not torch.cuda.is_available() or "L4" not in torch.cuda.get_device_name(0).split():
        raise RuntimeError("Requires an NVIDIA L4")
    if repo:
        api = HfApi(endpoint="https://huggingface.co", token=os.environ["ADAPTER_TOKEN"])
        check_destination(api, repo)

    torch.manual_seed(41)
    tokenizer = AutoTokenizer.from_pretrained(MODEL, revision=REVISION, token=False)
    base = AutoModelForCausalLM.from_pretrained(
        MODEL, revision=REVISION, token=False, use_safetensors=True,
        dtype=torch.bfloat16, trust_remote_code=False).to("cuda")
    model = get_peft_model(base, LoraConfig(
        task_type="CAUSAL_LM", r=8, lora_alpha=16, lora_dropout=0.05,
        target_modules=["q_proj", "v_proj"], bias="none"))
    params = [p for name, p in model.named_parameters() if p.requires_grad]
    if not params or any("lora_" not in name for name, p in model.named_parameters() if p.requires_grad):
        raise RuntimeError("Unexpected trainable weights")

    @torch.inference_mode()
    def evaluate():
        model.eval()
        results = []
        for case in HOLDOUT:
            inputs = torch.tensor([prompt(tokenizer, case)], device="cuda")
            output = model.generate(input_ids=inputs, attention_mask=torch.ones_like(inputs),
                                    do_sample=False, max_new_tokens=128, pad_token_id=tokenizer.eos_token_id)
            draft = tokenizer.decode(output[0, inputs.shape[1]:], skip_special_tokens=True).strip()
            results.append(dict(situation=case.situation, draft=draft, checks=screens(draft)))
        return results

    with model.disable_adapter():
        baseline = evaluate()
    optimizer = torch.optim.AdamW(params, lr=0.0001)
    model.train()
    for i in torch.randperm(len(TRAIN)).tolist():
        tokens, labels = sample(tokenizer, TRAIN[i])
        optimizer.zero_grad(set_to_none=True)
        loss = model(input_ids=torch.tensor([tokens], device="cuda"),
                     labels=torch.tensor([labels], device="cuda"), use_cache=False).loss
        if not torch.isfinite(loss):
            raise RuntimeError("Non-finite loss")
        loss.backward()
        torch.nn.utils.clip_grad_norm_(params, 1.0, error_if_nonfinite=True)
        optimizer.step()
    report = {"baseline": baseline, "adapter": evaluate()}
    for name, results in report.items():
        totals = Counter()
        for row in results:
            totals.update(row["checks"])
        print(name, dict(totals), "out of", len(results))
    if repo:
        with TemporaryDirectory() as directory:
            model.save_pretrained(directory, safe_serialization=True, save_embedding_layers=False)
            path = Path(directory) / "synthetic-review.json"
            path.write_text(json.dumps(dict(revision=REVISION, results=report), indent=2))
            check_destination(api, repo)
            api.upload_folder(repo_id=repo, repo_type="model", folder_path=directory,
                              allow_patterns=["adapter_model.safetensors", "adapter_config.json", path.name],
                              commit_message="Synthetic prayer pilot for review only")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--train", action="store_true")
    parser.add_argument("--private-repo", help="Optional, existing empty private model repository")
    args = parser.parse_args()
    validate()
    if args.private_repo and not args.train:
        parser.error("Specify --train before choosing a destination")
    if args.train:
        run(args.private_repo)
    else:
        print("Validated 8 synthetic training examples and 4 held-out prompts offline.")
