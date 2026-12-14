# Promises prayer generation pilot

This is a smoke test for a future prayer writer. It runs separately from the app and its feeling classifiers. No training job runs during app builds, deployment or normal testing.

The self-contained [script](pilot.py) contains eight fictional, original training examples and four held-out prompts. Each includes confirmed feelings, a circumstance, a passage reference and theme, and a prayer pattern from Jesus or his disciples. No user journals, speech, Bible quotations, provider responses, lyrics or sermons are included. Keep real user material and credentials out of the script and job arguments.

## Offline checks

From this directory, use Python 3.11 or 3.12 with no external packages.

```sh
python -B pilot.py
python -B -m unittest -v test_pilot.py
```

These checks use stand-ins for the tokenizer and Hub API. They verify separation of the fixtures, prompt masking, draft checks and destination restrictions. They do not execute GPU training or measure model quality.

## Optional one-hour experiment

Check the [Jobs rate](https://huggingface.co/docs/hub/jobs-pricing) and available credits immediately before spending. Budget for a single NVIDIA L4 for up to an hour. The timeout covers setup and downloads, and the eight training steps may finish sooner. No training time is guaranteed. A time limit is not an account spending limit.

With the [current Hugging Face CLI](https://huggingface.co/docs/huggingface_hub/package_reference/cli#hf-jobs-uv-run) and an authenticated account, preview the job without submitting it.

```sh
hf jobs uv run --dry-run --flavor l4x1 --timeout 1h --attempts 1 --python 3.12 pilot.py --train
```

Only after authorising a paid run, remove `--dry-run`. The default experiment uses a public [pinned Qwen3-0.6B revision](https://huggingface.co/Qwen/Qwen3-0.6B/tree/c1899de289a04d12100db370d81485cdf75e47ca), disables thinking, and fits rank-8 LoRA adapters on the query and value projections. Loss applies only to the prayer and its end token. The script prints aggregate checks for the baseline and adapted model. The default run discards weights and drafts when the worker stops.

To retain a candidate for manual review, prepare a fresh empty private model repository and a fine-grained write token restricted to it. Supply the token in the local environment as `ADAPTER_TOKEN`. Add `--secrets ADAPTER_TOKEN` before `pilot.py` and `--private-repo OWNER/REPO` after `--train`. The script checks privacy and destination contents before training and again before upload. It only uploads adapter weights, adapter configuration and a synthetic review report. Keep the destination private. Never pass tokens as literal command-line values.

## Review before further use

Compare both drafts on each held-out case. Check whether the prayer reflects the actual situation, represents the passage in context, follows the biblical prayer pattern, and avoids invented promises, blame or spiritual pressure. Reject recycled wording and unsupported claims. The automated counts check length, the ending, exact training copies and visible thinking tags. They cannot establish fidelity, safety or originality.

The sample is far too small for release. A larger independently authored and reviewed dataset, fresh evaluation cases, safety testing, quantisation and benchmarks on real phones are still required. No model is published to the app by this experiment.
