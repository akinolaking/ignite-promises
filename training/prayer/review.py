"""Read one private pilot report offline. Emit counts and case IDs only."""
import argparse
from collections import defaultdict
from dataclasses import asdict
import json
from pathlib import Path
import re
from statistics import median
import sys

import pilot


# Changing or reordering fixtures requires a new, independently reviewed baseline.
CORPUS = "2e1399ddf85f21f0f8ab2a1cc39f7e6b9cc6274097fd3ca0c75533bae9027b6f"
DIRECTION = {
    "eval-056": "The volunteer offers to interpret for the speaker's group. Keep the speaker as recipient.",
    "eval-078": "The speaker heard of a classmate's death. Keep the speaker as the person grieving.",
    "eval-103": "The parents might move into the speaker's home. Keep the direction and the uncertainty.",
}


def check(condition):
    if not condition:
        raise ValueError("Report does not match the frozen synthetic pilot.")


def summarise(rows):
    check(isinstance(rows, list) and len(rows) == len(pilot.HOLDOUT))
    lengths = []
    starts = defaultdict(list)
    bins = {"empty": 0, "short_1_24": 0, "target_25_65": 0, "long_66_plus": 0}
    for index, (row, case) in enumerate(zip(rows, pilot.HOLDOUT, strict=True), 1):
        case_id = f"eval-{index:03}"
        fixed = asdict(case)
        fixed.pop("prayer")
        check(isinstance(row, dict) and row.get("case_id") == case_id)
        check(all(row.get(field) == value for field, value in fixed.items()))
        draft = row.get("draft")
        check(isinstance(draft, str) and len(draft) <= 8192)
        # Recompute from the draft, even if the stored checks say it passed.
        size = len(pilot.words(draft))
        lengths.append(size)
        key = "empty" if not size else "short_1_24" if size < 25 else "target_25_65" if size <= 65 else "long_66_plus"
        bins[key] += 1
        for sentence in re.split(r"[.!?\n]+", draft):
            prefix = tuple(pilot.words(sentence)[:3])
            if len(prefix) == 3:
                starts[prefix].append(case_id)
    # Hide the actual wording while showing reviewers which drafts to compare.
    repeated = [
        {"occurrences": len(ids), "case_ids": sorted(set(ids))}
        for ids in starts.values() if len(ids) >= 2
    ]
    repeated.sort(key=lambda group: -group["occurrences"])
    return {
        "count": len(rows), "word_counts": bins, "min": min(lengths),
        "median": median(lengths), "max": max(lengths),
        "repeated_sentence_starts": repeated,
    }


def review(report):
    check(isinstance(report, dict) and pilot.corpus_digest() == CORPUS)
    check(report.get("data_sha256") == CORPUS and report.get("model") == pilot.MODEL)
    check(report.get("revision") == pilot.REVISION and report.get("seed") == 41)
    check(report.get("training_count") == 36 and report.get("holdout_count") == 108)
    results = report.get("results")
    check(isinstance(results, dict) and set(results) == {"baseline", "adapter"})
    return {
        "manual_review_required": True,
        "automatic_release_allowed": False,
        "direction_checks": DIRECTION,
        "baseline": summarise(results["baseline"]),
        "adapter": summarise(results["adapter"]),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    args = parser.parse_args()
    try:
        with args.report.open("rb") as source:
            raw = source.read(4_000_001)
        check(len(raw) <= 4_000_000)
        result = review(json.loads(raw.decode("utf-8")))
    except (OSError, ValueError, RecursionError):
        print("Cannot verify the local synthetic review report.", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2))
    # Prevent accidental interpretation of a completed analysis as release approval.
    return 3


if __name__ == "__main__":
    sys.exit(main())
