"""Offline v2 report checks. Print aggregate metrics and IDs, never drafts or credentials."""
import argparse
from hashlib import file_digest
import json
import math
from pathlib import Path
import re
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pilot_v2 as job


def check(ok):
    if not ok:
        raise ValueError("Inconsistent v2 report")


def verify(report, artifacts=None):
    rows = job.verified_training()
    expected = dict(version=2, model=job.pilot.MODEL, revision=job.pilot.REVISION,
                    data_sha256=job.TRAIN_SHA, historical_corpus_sha256=job.pilot.corpus_digest(),
                    seed=job.SEED, training_count=120, regression_count=108,
                    role="historical regression only", review_status="pending")
    check(isinstance(report, dict) and all(report.get(k) == v for k, v in expected.items()))
    for flag in ("fresh_holdout_evaluated", "automatic_release_allowed", "release_approved"):
        check(report.get(flag) is False)
    recipe = report["recipe"]
    check(isinstance(recipe, dict) and recipe.get("lora") == job.LORA and recipe.get("epochs") == 1)
    check(recipe.get("gradient_accumulation") == job.ACCUMULATION and recipe.get("max_grad_norm") == 0.5)
    check(recipe.get("optimizer") == "AdamW" and recipe.get("weight_decay") == 0.01)
    schedule = recipe["lr"]
    check(isinstance(schedule, list) and len(schedule) == job.STEPS
          and all(math.isclose(rate, job.rate(i), rel_tol=1e-12) for i, rate in enumerate(schedule, 1)))
    loss = recipe["loss"]
    check(isinstance(loss, list) and len(loss) == job.STEPS
          and all(type(n) in (int, float) and math.isfinite(n) and n >= 0 for n in loss))
    for key, filename in (("config_sha256", "adapter_config.json"), ("weights_sha256", "adapter_model.safetensors")):
        check(re.fullmatch("[0-9a-f]{64}", report[key]))
        if artifacts is not None:
            with (artifacts/filename).open("rb") as source:
                check(file_digest(source, "sha256").hexdigest() == report[key])
    for key in ("results", "metrics"):
        check(isinstance(report[key], dict) and set(report[key]) == {"baseline", "adapter"})
    summary = dict(release_approved=False, manual_review_required=True, fresh_holdout_evaluated=False,
                   artifact_digests_verified=artifacts is not None, regression_count=108)
    for name in ("baseline", "adapter"):
        records = report["results"][name]
        check(isinstance(records, list) and len(records) == 108)
        verified, metrics = job.analyse([item["draft"] for item in records], rows)
        check(verified == records and metrics == report["metrics"][name])
        flags = {}
        for row in verified:
            for warning in row["review_flags"]:
                flags.setdefault(warning, []).append(row["case_id"])
        summary[name] = dict(metrics=metrics, flagged_cases=flags)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("--artifacts", type=Path, help="Optional local directory with adapter and configuration")
    args = parser.parse_args()
    try:
        with args.report.open("rb") as handle:
            raw = handle.read(4_000_001)
        check(len(raw) <= 4_000_000)
        summary = verify(json.loads(raw), args.artifacts)
    except (OSError, ValueError, KeyError, TypeError, RecursionError, OverflowError):
        print("Could not verify the private v2 report.", file=sys.stderr)
        return 2
    print(json.dumps(summary, indent=2))
    return 3  # verification requires human follow-up and cannot signal release readiness


if __name__ == "__main__":
    sys.exit(main())
