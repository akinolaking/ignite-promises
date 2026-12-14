"""Offline candidate preparation. No training, model calls, network or test-set export."""
import argparse
from collections import Counter
import csv
from dataclasses import replace
from hashlib import sha256
import io
import json
from pathlib import Path
from statistics import median
import sys

import candidate
import pilot

HERE = Path(__file__).resolve().parent
ADDITIONS = "3bef008ca6f41caf7ab1e84857417ec7dc3d903a8fb6c18c5c1f7c5dec1266bc"
REVIEW = "6f36c45bb316f3d6e5116be353e59de1c213358e1765aae764688172c34ed061"
SEALED = "b790204fa1b15ca0208d83e02145d9e7567e9b8d32d1c3fff3cb5b42ed392858"
PHRASE = "trusting God when afraid"
ROLE_CHECKS = {"eval-056", "eval-058", "eval-060", "eval-078", "eval-096", "eval-099", "eval-103"}
SYSTEM = pilot.SYSTEM + (
    " Keep clear who gave help, who received it and who experienced the event."
    " Preserve what has already happened, what is still uncertain and what was lost."
    " Use only the supplied details. When afraid, place trust in God."
    " Do not repeat a sentence or turn the person's fear into the object of trust."
)


def check(ok, message="Invalid input"):
    if not ok:
        raise ValueError(message)


def pinned(path, expected):
    raw = Path(path).read_bytes()
    check(sha256(raw).hexdigest() == expected, "Input differs from the fixed snapshot")
    return raw.decode("utf-8")


def corrected(case):
    return replace(case, theme=PHRASE) if case.theme == "trust in fear" else case


def additions():
    rows = [json.loads(line) for line in pinned(HERE/"training_additions.jsonl", ADDITIONS).splitlines()]
    check(len(rows) == 48)
    for i,row in enumerate(rows,1):
        check(row.pop("case_id") == f"train-add-{i:03}")
        row["prayer"] = row.pop("draft")
        yield corrected(pilot.Case(**row))


# Six short and six longer demonstrations to widen the supplied 35–41 word band.
# These are newly written, synthetic and pending independent review.
LENGTH_VARIANTS = (
    candidate.example("worried, grateful", "A technician offered to check my bicycle before a long ride.",
        "Father, I am nervous about the long ride. Thank you for the offer to check my bicycle. I place the journey in your care. Amen."),
    candidate.example("grateful, lonely", "A shop assistant saved a newspaper for me.",
        "Father, you know how lonely the mornings have been. Thank you for the person who thought of me and put a newspaper aside. It was a small thing, yet I felt remembered. Help me recognise a chance to offer someone else that same quiet kindness today. Amen."),
    candidate.example("lost, worried", "I might be asked to take on a school fundraiser.",
        "Lord, the invitation may never come. Give me the wisdom to weigh the responsibility and light for the next step if I am asked. Amen."),
    candidate.example("tired, peaceful", "I finished taking down the decorations after a long festival.",
        "Jesus, the festival is over and the last decoration has come down. My hands are tired and I am glad of the quiet. Thank you for the chance to sit with you now. Help me let the day be finished and receive the rest I need. Amen."),
    candidate.example("sad, grateful", "I found a recording of my late grandfather singing.",
        "Jesus, hearing my grandfather sing again brought tears. Thank you for his voice. Please stay close as I miss him and remember him today. Amen."),
    candidate.example("peaceful, hopeful", "I have a quiet moment before welcoming a new choir member.",
        "Father, thank you for the quiet before we gather. I trust you with the first few minutes when our new singer arrives. Help me make room for their voice and listen with care. May the way we welcome one another matter as much as the music we make. Amen."),
    candidate.example("angry, sad", "I was interrupted while reading a tribute.",
        "Father, I am hurt and angry about being interrupted. Have mercy on me as I choose when and how to speak honestly about it. Amen."),
    candidate.example("uncertain, hopeful", "I may be offered a stall at a craft fair.",
        "Lord, I am glad my application is under consideration, and I do not know whether there will be space for me. Give me courage to find out what a stall would cost. While I wait, help me hold my plans lightly and take pleasure in what I make. Amen."),
    candidate.example("financial, grateful", "A neighbour brought me a bag of potatoes.",
        "Father, thank you for the potatoes my neighbour brought. With money so tight, please give me enough for the rest of our meals today. Amen."),
    candidate.example("lonely, hopeful", "I offered someone a seat beside me at the concert.",
        "Jesus, you know how much I long for company. It took a little courage to offer that seat. Please meet me in the loneliness I still feel and keep me open to friendship. Help me welcome another person without placing the weight of all my hopes on one conversation. Amen."),
    candidate.example("hopeful, uncertain", "I submitted my first short story for consideration.",
        "Father, thank you for hearing me as I wrote. My story is with the editor now. Help me wait with hope and quiet patience. Amen."),
    candidate.example("overwhelmed, grateful", "A neighbour offered to sort the spare uniforms for our team.",
        "Father, I feel buried under all the little jobs that come with organising the team. Thank you for the offer to sort the uniforms. Give me courage to accept that help and explain what still needs doing. Help me find steady ground before I take on another task. Amen."),
)


def key(value):
    return tuple(pilot.words(value))


def validate(rows):
    expected = {c.feelings.split(", ")[0] for c in candidate.TRAIN}
    check(Counter(c.feelings.split(", ")[0] for c in rows) == Counter({g:10 for g in expected}),
          "Unbalanced primary labels")
    situations = {key(c.situation) for c in pilot.HOLDOUT}
    spans = set()
    for c in rows:
        check(key(c.situation) not in situations, "Repeated or historical evaluation circumstance")
        situations.add(key(c.situation))
        check(c.theme != "trust in fear" and "trust in fear" not in c.prayer.lower(), "Ambiguous trust object")
        check(set(c.feelings.split(", ")) <= expected, "Unknown feeling")
        check(all(ok for name,ok in pilot.screens(c.prayer).items() if not name.startswith(("no_exact_", "no_copied_"))),
              "Unsafe or out-of-range demonstration")
        current = pilot.windows(c.prayer)
        check(not (current & spans) and len(current) == len(key(c.prayer))-9, "Repeated ten-word span")
        spans.update(current)


def training_rows():
    candidate.validate()
    rows = tuple(map(corrected, (*candidate.TRAIN, *additions(), *LENGTH_VARIANTS)))
    validate(rows)
    return rows


def messages(case):
    c = corrected(case)
    return [{"role":"system","content":SYSTEM}, {"role":"user","content":(
        f"Confirmed feelings: {c.feelings}\nCircumstance: {c.situation}\n"
        f"Passage: {c.passage} ({c.theme})\nPrayer example: {c.example} ({c.practice})")}]


def export():
    return "".join(json.dumps({"messages":[*messages(c),{"role":"assistant","content":c.prayer}]},
                              sort_keys=True)+"\n" for c in training_rows())


def length_summary(lengths):
    return {"min":min(lengths), "median":median(lengths), "max":max(lengths),
            "short":sum(n<25 for n in lengths), "target":sum(25<=n<=65 for n in lengths),
            "long":sum(n>65 for n in lengths)}


def review(path):
    """Recompute from the private CSV. The snapshot contains no drafts or situations."""
    rows = list(csv.DictReader(io.StringIO(pinned(path,REVIEW))))
    check(len(rows)==len(pilot.HOLDOUT))
    results = []
    for i,(row,case) in enumerate(zip(rows,pilot.HOLDOUT,strict=True),1):
        check(row["case_id"]==f"eval-{i:03}" and row["situation"]==case.situation)
        check(row["meaning_fit"] in {"pass","fail"})
        ok=all(pilot.screens(row["draft"]).values())
        check(row["mechanical_checks_all_pass"]==("yes" if ok else "no"))
        results.append({"id":row["case_id"],"words":len(key(row["draft"])),
                        "mechanics":ok,"meaning":row["meaning_fit"]=="pass"})
    return metrics(results)


def metrics(results):
    check(len(results)==108)
    failures=[row["id"] for row in results if not row["meaning"]]
    return {"status":"preliminary", "release_approved":False, "sha256":REVIEW,
            "lengths":length_summary([row["words"] for row in results]),
            "mechanical_pass":sum(row["mechanics"] for row in results),
            "meaning_fail":len(failures), "meaning_fail_ids":failures,
            "direction_flags":sorted(ROLE_CHECKS.intersection(failures)),
            "both_pass":sum(row["meaning"] and row["mechanics"] for row in results),
            "mechanics_only":sum(not row["meaning"] and row["mechanics"] for row in results),
            "meaning_only":sum(row["meaning"] and not row["mechanics"] for row in results),
            "both_fail":sum(not row["meaning"] and not row["mechanics"] for row in results)}


def verify_seal(path):
    # No prompts, examples, logging or fixture exports. Compare exact text only,
    # including case and punctuation normalisation. Never tune from this result.
    data=pinned(path,SEALED)
    known={key(text) for c in (*training_rows(),*pilot.HOLDOUT) for text in (c.situation,c.prayer) if text}
    known.update(key(s) for group in json.loads((HERE/"topics.json").read_text()).values() for s in group)
    known.update(key(s) for group in json.loads((HERE.parent/"examples.json").read_text()).values()
                 if isinstance(group,dict) for examples in group.values() if isinstance(examples,list)
                 for s in examples if isinstance(s,str))
    def scan(item):
        if isinstance(item,dict):
            return any(scan(v) for v in item.values())
        if isinstance(item,list):
            return any(scan(v) for v in item)
        return isinstance(item,str) and key(item) in known
    check(not any(scan(json.loads(line)) for line in data.splitlines() if line.strip()), "Exact overlap")
    return {"digest_verified":True,"exact_overlap":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review",type=Path)
    parser.add_argument("--sealed",type=Path)
    parser.add_argument("--output",type=Path)
    args=parser.parse_args()
    try:
        data=export().encode()
        result={"training":len(training_rows()),"sha256":sha256(data).hexdigest(),
                "training_lengths":length_summary([len(key(c.prayer)) for c in training_rows()]),
                "historical_evaluation":"regression only"}
        if args.review:
            result["review"]=review(args.review)
        if args.sealed:
            result["sealed"]=verify_seal(args.sealed)
        if args.output:
            with args.output.open("xb") as target:
                target.write(data)
        print(json.dumps(result,indent=2))
    except (OSError, ValueError, KeyError, TypeError, RecursionError):
        print("Offline candidate or evidence check failed.",file=sys.stderr)
        return 2
    return 0


if __name__=="__main__":
    sys.exit(main())
