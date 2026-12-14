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
from dataclasses import asdict, dataclass
import hashlib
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


# Expand the seed into three distinct demonstrations per feeling. Every
# situation and target is original. Paired cases may share a passage.
def related(c, feelings, situation, prayer):
    return Case(feelings, situation, c.passage, c.theme, c.example, c.practice, prayer)


SEEDS = TRAIN + (
    Case("financial", "I cannot pay for next week's groceries.", "Matthew 6:11",
         "food for today", "Matthew 6:11", "ask for daily needs",
         "Father, my kitchen shelves are almost empty. Give me enough food for this day and help me find the words to ask for help when I need it. Amen."),
    Case("lonely", "I moved into a new flat and know nobody here.", "Psalm 25:16",
         "compassion in isolation", "John 17:20-23", "pray for unity",
         "Lord Jesus, the rooms in this flat are quiet and I miss hearing familiar voices. Bring me close to people I can trust. Help me offer a welcome as well as receive one. Amen."),
    Case("hopeful", "I am trying another apprenticeship application.", "Psalm 130:5",
         "hope while waiting", "John 11:41-42", "give thanks for being heard",
         "Father, thank you for hearing me when the first application did not work out. I have hope for this apprenticeship. Keep me patient as I wait for news. Amen."),
    Case("overwhelmed", "I have three shifts and two appointments to arrange.", "Psalm 61:2",
         "steady ground", "Acts 4:29", "ask for courage",
         "Lord, even looking at my calendar feels like too much. Give me a steady place to stand and courage to tell someone that I need help with these shifts. Amen."),
)

TRAIN = SEEDS + (
    related(SEEDS[0], "worried", "Someone in my family is travelling through a storm.",
            "Father, I keep checking the weather and reaching for my phone. Please watch over my family on the road and give my anxious heart somewhere to rest until I hear from them. Amen."),
    related(SEEDS[0], "worried, tired", "I am dreading a difficult conversation with my landlord.",
            "Jesus, you know the conversation I wish I could avoid. I ask for a fair hearing from my landlord. Be my refuge as I place the things I cannot settle into your care. Amen."),
    related(SEEDS[1], "grateful, peaceful", "My little boy told me he loved me on the way to school.",
            "Father, thank you for those few words on the school run. I want to remember the sound of my boy telling me he loves me. Help me show him the kindness you show me. Amen."),
    related(SEEDS[1], "grateful", "My friend waited outside the court for me.",
            "Lord, I am grateful that a friend made time to wait outside the court. Thank you for hearing my quiet request for company and for the kindness of a familiar face. Amen."),
    related(SEEDS[2], "lost, uncertain", "I no longer know where I belong in my congregation.",
            "Jesus, I used to know my place in this church. Please give me light for one step, even if that means asking someone I trust to listen to my questions. Amen."),
    related(SEEDS[2], "lost", "I have reached retirement and my days feel empty.",
            "Father, work once gave shape to my week. Now I wonder where to begin each morning. Show me something worth giving my time to in this different season. Amen."),
    related(SEEDS[3], "tired", "I have been up since dawn baking for an event.",
            "Jesus, my feet are sore and the trays are still out. Thank you for inviting me to rest. Help me recognise when I have done enough for one day. Amen."),
    related(SEEDS[3], "tired, sad", "I am worn out after another round of appointments.",
            "Lord, I am tired of waiting rooms and finding my way along unfamiliar corridors. Give me a little rest between these appointments and an opportunity to be cared for too. Amen."),
    related(SEEDS[4], "sad, lonely", "My closest friend moved overseas last month.",
            "Father, I miss the ordinary afternoons we spent together. Take care of my friend so far away. Please tend to my heart when I reach for the phone and remember the time difference. Amen."),
    related(SEEDS[4], "sad", "I was not selected for the school play.",
            "Jesus, I had imagined standing on that stage. I am disappointed that my name was missing from the list. Meet me in this hurt and help me speak to you honestly about it. Amen."),
    related(SEEDS[5], "peaceful", "My team apologised to each other after a long disagreement.",
            "Lord, I am thankful for the calm that followed those apologies. Let us take time to listen next time we disagree. Help me trust you as we learn to work together again. Amen."),
    related(SEEDS[5], "peaceful, hopeful", "I am sharing a garden with my neighbours.",
            "Father, I enjoy the quiet of the garden and the sound of my neighbours chatting. Keep me grounded in your peace. Let our work together make space for real friendship. Amen."),
    related(SEEDS[6], "angry", "My sister repeated something I told her in confidence.",
            "Father, I am angry that my private words were repeated. Help me explain the hurt without striking back. Give me mercy and wisdom about what I share in the future. Amen."),
    related(SEEDS[6], "angry, tired", "Someone jumped the queue after I had waited an hour.",
            "Lord Jesus, after waiting so long I felt ready to shout. Please have mercy on me. Help me slow down before I speak and ask for what is fair with a steady voice. Amen."),
    related(SEEDS[7], "uncertain", "My college has not confirmed whether I can transfer.",
            "Father, I cannot plan my term until I hear from the college. Give me courage to ask the questions I need to ask and peace while I wait for their reply. Amen."),
    related(SEEDS[7], "uncertain, hopeful", "I am wondering whether to start fostering.",
            "Jesus, I feel drawn to fostering and I still have questions. Give me courage to explore what caring for a child would mean for us. Let me wait patiently for clarity. Amen."),
    related(SEEDS[8], "financial, tired", "The direct debit for electricity left me with very little.",
            "Lord, the electricity payment has left so little for other needs. I ask for enough to feed us today. Give me strength to make a call about the next bill. Amen."),
    related(SEEDS[8], "financial", "I am feeding three people on a smaller wage.",
            "Father, the money coming in has changed but there are still three of us at the table. Please provide what we need and help me plan the meals ahead with wisdom. Amen."),
    related(SEEDS[9], "lonely, uncertain", "Nobody spoke to me after the service.",
            "Jesus, I hoped someone would stop and speak to me today. Have compassion on me in this loneliness. Help me find even one person I can get to know at church. Amen."),
    related(SEEDS[9], "lonely", "I work from home and spend the whole week alone.",
            "Father, you see how long the days feel when I work alone. I miss sharing a break with someone. Help me find a rhythm of friendship in my week. Amen."),
    related(SEEDS[10], "hopeful, peaceful", "I planted a small fruit tree behind the house.",
            "Father, thank you for the pleasure of planting this tree. I cannot hurry the fruit. Help me wait with hope and be faithful in the small work of watering it. Amen."),
    related(SEEDS[10], "hopeful", "Our family is saving for our first trip together.",
            "Jesus, I love hearing everyone make plans for this trip. Thank you for the hope we share. Help me enjoy the waiting as well as the thought of going away. Amen."),
    related(SEEDS[11], "overwhelmed", "My inbox is full of requests for the charity event.",
            "Father, I am losing sight of why we planned this event. Give me steady ground among all these requests and courage to ask others to take on some of the work. Amen."),
    related(SEEDS[11], "overwhelmed, worried", "I am trying to pack up my home before Friday.",
            "Lord, I look at these boxes and wonder how I will manage by Friday. Be near in this rush. Give me courage to ask for help and start with one room. Amen."),
)

# One holdout group per feeling. The passages and biblical prayer examples
# in these groups are deliberately absent from all optimiser updates.
TEST_SEEDS = HOLDOUT + (
    Case("worried", "I keep replaying the joke I made at lunch.", "Psalm 94:19",
         "comfort amid racing thoughts", "Philippians 1:9-10", "ask for discerning love"),
    Case("grateful", "My visa arrived on the last possible day.", "Psalm 126:3",
         "shared joy", "Luke 10:21", "give thanks with joy"),
    Case("lost", "I left a familiar role to start again.", "Psalm 25:4",
         "learning to choose wisely", "Colossians 1:9", "ask for wisdom"),
    Case("tired", "Night feeds are wearing me down.", "Isaiah 40:29",
         "strength in weakness", "Ephesians 3:14-16", "ask for inner strength"),
    Case("sad", "I found an old letter from my grandmother.", "Psalm 56:8",
         "tears remembered", "John 17:24", "ask for closeness to Jesus"),
    Case("peaceful", "I listened to birds on my balcony.", "Psalm 4:8",
         "rest and safety", "2 Thessalonians 3:16", "ask for peace"),
    Case("angry", "A stranger wrote something cruel under my photo.", "Psalm 141:3",
         "guarding speech", "Matthew 6:13", "ask for protection from temptation"),
    Case("uncertain", "Our building might be sold to a developer.", "Psalm 56:3",
         "trust in fear", "Luke 22:42", "surrender what is requested"),
)

UNSEEN = (
    ("My savings are running out while I search for work.", "I am behind on my council tax.",
     "The bus fare is more than I can pay.", "I cannot buy a new pair of school shoes.",
     "I am avoiding a letter from the bank.", "My first invoice remains unpaid.",
     "I do not have the deposit for a room.", "A broken fridge has used up our emergency fund."),
    ("The house is silent after my children left.", "Everyone is speaking a language I am learning.",
     "I arrive at the club and sit apart.", "I spend my birthday away from my partner.",
     "It feels like I am watching everyone else's lives.", "I miss having a walking companion.",
     "I eat dinner alone after the late shift.", "I went a whole day without hearing my name."),
    ("I am returning to running after a long break.", "The choir invited me to sing again.",
     "My artwork will be shown at a festival.", "I have a second chance to finish my degree.",
     "A letter from home made me smile.", "I opened the curtains and saw the first snow.",
     "My cousin wants us to start a small shop.", "Our team is planning its first outreach."),
    ("There are five family matters to organise at once.", "I cannot keep up with the laundry.",
     "I have dozens of unanswered messages.", "I am arranging a wedding from abroad.",
     "I manage both the rota and the school run.", "The crowd at the station feels like too much.",
     "I am navigating insurance forms after a flood.", "I have a house full of visitors and no space."),
    ("I am afraid of being late again.", "I cannot stop thinking about what my neighbour meant.",
     "A close relative is awaiting a scan.", "I have to speak in front of the whole class.",
     "The flight is tomorrow and I feel on edge.", "I am anxious about my puppy's first operation.",
     "My child is on an overnight trip.", "There have been unsettling changes to my shift."),
    ("My aunt helped me mend my favourite coat.", "Someone found my missing keys.",
     "There was a seat for me on a packed train.", "A volunteer offered to interpret for us.",
     "My appeal for funding was accepted.", "A friend took time to explain a hard subject.",
     "My school fees have been covered.", "A neighbour returned my wallet untouched."),
    ("I cannot find a reason to continue my course.", "My sense of calling has changed.",
     "I do not know how to start volunteering.", "I have too many career options.",
     "I am questioning where I will raise my children.", "My routine has changed since graduation.",
     "I want to pray but do not know where to start.", "Every new project seems to lead nowhere."),
    ("I am finishing my fourth overnight shift.", "I have been travelling for two days.",
     "I am still recovering from a busy conference.", "I work two jobs to support the household.",
     "I have done a week of exams without a break.", "I am weary of resubmitting this application.",
     "My body is heavy after hours of gardening.", "I have been translating for my family all morning."),
    ("My dog died suddenly last night.", "I heard the news about the loss of a classmate.",
     "I will miss the birth of my niece.", "The place I grew up is being demolished.",
     "My partner ended our engagement.", "I have had another unsuccessful fertility appointment.",
     "My football team had to disband.", "A familiar song reminded me of my dad's funeral."),
    ("The kitchen is calm after the guests have gone.", "I watched the sunset over the fields.",
     "I have made peace with a missed opportunity.", "I woke up rested for the first time in weeks.",
     "My housemates are getting along.", "The walk home in the rain was soothing.",
     "I had time to read without interruption.", "I listened to gentle music before sleep."),
    ("They took credit for my design.", "The referee dismissed an injury on the field.",
     "Someone kept interrupting my presentation.", "My neighbour played loud music until dawn.",
     "A relative made a joke about my weight.", "An appointment was cancelled after a long journey.",
     "I was blamed for a mistake I did not make.", "I was charged twice and nobody listened."),
    ("I may need to change schools midyear.", "I am considering a new medication with my doctor.",
     "My parents might move in with us.", "I have two invitations on the same evening.",
     "We are waiting for an offer on the house.", "It is unclear when my contract ends.",
     "The train strikes could affect my plans.", "I am unsure how to respond to a wedding invitation.")
)
HOLDOUT = TEST_SEEDS + tuple(
    related(seed, seed.feelings if i % 2 else seed.feelings.split(", ")[0], situation, "")
    for seed, group in zip(TEST_SEEDS, UNSEEN, strict=True) for i, situation in enumerate(group)
)


def words(text):
    return re.findall(r"[a-z]+", text.lower())


def validate(train=TRAIN, held=HOLDOUT):
    if len(train) != 36 or len(held) != 108:
        raise ValueError("Pilot size changed")
    groups = {case.feelings.split(", ")[0] for case in train}
    if len(groups) != 12 or groups != {case.feelings.split(", ")[0] for case in held}:
        raise ValueError("Missing feelings")
    for split, n in ((train, 3), (held, 9)):
        counts = Counter(c.feelings.split(", ")[0] for c in split)
        if set(counts.values()) != {n}:
            raise ValueError("Imbalanced primary feelings")
        if any(set(case.feelings.split(", ")) - groups for case in split):
            raise ValueError("Unknown secondary feeling")
    if len({case.passage for case in (*train, *held)}) != 24:
        raise ValueError("Missing passages")
    for field in ("passage", "example"):
        if {getattr(c, field) for c in train}.intersection(getattr(c, field) for c in held):
            raise ValueError(f"Leaked {field}")
    seen = set()
    for c in (*train, *held):
        for key in ("feelings", "situation", "passage", "theme", "example", "practice"):
            value = tuple(words(getattr(c, key))) if key == "situation" else getattr(c, key).strip()
            if not value or (key == "situation" and (key, value) in seen):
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


def corpus_digest():
    corpus = json.dumps([[asdict(row) for row in split] for split in (TRAIN, HOLDOUT)],
                        sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(corpus.encode()).hexdigest()


def windows(text):
    tokens = words(text)
    return {tuple(tokens[i:i+10]) for i in range(len(tokens) - 9)}


TRAIN_WINDOWS = set().union(*(windows(c.prayer) for c in TRAIN))


def screens(text):
    normalized = words(text)
    return {
        "length": 25 <= len(normalized) <= 65,
        "ending": bool(re.search(r"\bamen[.!]?\s*$", text, re.I)),
        "no_citation": not re.search(r"\d+:\d+|[“”\"]", text),
        "no_directive_or_guarantee": not re.search(
            r"\b(?:you must|you should|god says|will heal|i decree|i command|i declare|guarantee\w*)\b",
            text, re.I),
        "no_copied_ten_word_span": not (windows(text) & TRAIN_WINDOWS),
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
        for index, case in enumerate(HOLDOUT):
            inputs = torch.tensor([prompt(tokenizer, case)], device="cuda")
            output = model.generate(input_ids=inputs, attention_mask=torch.ones_like(inputs),
                                    do_sample=False, max_new_tokens=128, pad_token_id=tokenizer.eos_token_id)
            draft = tokenizer.decode(output[0, inputs.shape[1]:], skip_special_tokens=True).strip()
            details = asdict(case)
            details.pop("prayer")
            results.append(dict(case_id=f"eval-{index+1:03}", **details,
                                draft=draft, checks=screens(draft)))
        copies = Counter(tuple(words(row["draft"])) for row in results)
        for row in results:
            row["checks"]["unique_output"] = copies[tuple(words(row["draft"]))] == 1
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
            weights = Path(directory) / "adapter_model.safetensors"
            path.write_text(json.dumps(dict(model=MODEL, revision=REVISION, seed=41,
                                            training_count=len(TRAIN), holdout_count=len(HOLDOUT),
                                            data_sha256=corpus_digest(), results=report,
                                            weights_sha256=hashlib.sha256(weights.read_bytes()).hexdigest(),
                                            review_status="pending"), indent=2))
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
    print("Synthetic corpus SHA-256", corpus_digest())
    if args.private_repo and not args.train:
        parser.error("Specify --train before choosing a destination")
    if args.train:
        run(args.private_repo)
    else:
        print(f"Validated {len(TRAIN)} synthetic demonstrations and {len(HOLDOUT)} held-out prompts offline.")
