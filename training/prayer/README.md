# Prayer generation and evaluation

## Runtime

The web and native clients use a small local topic model. The training data in [topics.json](topics.json) consists of 108 fictional situations across nine topics. The [training script](fit_topics.py) counts document frequency per topic over a restricted vocabulary. It downweights ambiguous terms and exports integer coefficients. The client abstains on weak or mixed evidence. A topic can be wrong. An inferred circumstance never changes the confirmed feeling, and the web reader can remove it.

[Guided prayer](../../modules/recommendations/prayer.mjs) combines original wording for the confirmed feeling, optional topic and selected passage. It links each reading to a prayer of Jesus or a disciple. It has a finite range of wording and runs without a model download. Music suggestions rank independent theme tags before resolving titles or Spotify links. The browser checks additional links against the media provider when the listener expands the list and falls back to search links offline. No Spotify audio or lyrics are analysed.

On supported browsers, the [web reader](../../web/prayer.mjs) also offers an optional AI draft using the [browser Prompt API](https://developer.chrome.com/docs/ai/prompt-api). The browser manages the separate model download. Starting a session requires a button press, and a user can cancel. The model receives only allowlisted feeling and circumstance labels, two Bible references, a theme and a prayer practice. There is no remote inference fallback. Blank, suspicious or malformed output leaves the prior prayer in place. On-device summaries receive aggregate feeling counts only. Never assume generated text is accurate because it passed automated checks.

## Reproduction

From this directory, run the following offline with Python 3.11 or 3.12. Regenerating the topic model should produce an identical file. Node tests use the project's existing dependencies and a controlled browser model adapter.

```sh
python -B fit_topics.py
python -B pilot.py
python -B -m unittest -v test_pilot.py
cd ../..
node --test prayer.test.mjs engine.test.mjs media-client.test.mjs
```

## Qwen3 tuning candidate

The standalone [pilot](pilot.py) contains 36 original, fictional demonstrations and 108 held-out circumstances covering all 12 feelings. The primary label has three training examples and nine evaluation examples per feeling. Passage and prayer-example references are disjoint across the splits. All situations are distinct. The evaluation set has no target prayers. No private user examples, provider text, lyrics, Bible quotations, speech or sermons are used. The corpus is synthetic and awaits independent pastoral review.

The [pinned Qwen3-0.6B revision](https://huggingface.co/Qwen/Qwen3-0.6B/tree/c1899de289a04d12100db370d81485cdf75e47ca) is a separate experiment. The script disables thinking, trains rank-8 LoRA on query and value projections for one epoch and masks all prompt tokens from the loss. It compares the base and adapter on the same held-out prompts. The ordinary offline commands do not start training or publish a model.

With the [Hugging Face CLI](https://huggingface.co/docs/huggingface_hub/package_reference/cli#hf-jobs-uv-run), preview the GPU job without submitting it.

```sh
hf jobs uv run --dry-run --flavor l4x1 --timeout 1h --attempts 1 --python 3.12 pilot.py --train
```

Check [Jobs rates](https://huggingface.co/docs/hub/jobs-pricing), credits and the authorised budget before starting a billable job. The one-hour timeout includes setup and downloads. It does not cap the account's total spend. Removing the dry-run option submits the job. Without an explicit destination the process only prints aggregate checks and discards weights and drafts on exit.

To retain a candidate, use a fresh empty private model repository. Set a fine-grained write token scoped to it as `ADAPTER_TOKEN` in the local environment. Add `--secrets ADAPTER_TOKEN` before `pilot.py` and `--private-repo OWNER/REPO` after `--train`. The worker checks privacy and existing contents twice. It uploads adapter weights, configuration and a synthetic review report with model revision, corpus digest and weights checksum. Never pass token values on the command line.

## Review

Inspect the baseline and adapted drafts independently for every held-out situation. Automated checks flag length, endings, citations, some unsafe directives and guarantees, repeated drafts, training overlap and visible thinking tags. They cannot establish spiritual fidelity. Ask two reviewers to assess whether each draft respects the situation and Scripture, avoids coercion or false promises and follows the prayer pattern. Require at least 90% judged relevant by both reviewers with no invented verses or critical safety failures. Record remaining concerns before deciding whether to proceed to a signed, quantised model and physical-device tests. This experiment does not change the browser-managed model or release weights to clients.

## Local post-run review

Keep the private report outside the checkout. Use Python 3.11 or 3.12 in this directory. The utility only reads a local file. It never contacts the Hub or starts training.

```sh
python -B -m unittest -v test_review.py
python -B review.py /private/path/synthetic-review.json
```

The tool verifies the frozen corpus digest, base model revision, seed, both sets of 108 case IDs, their order and every prompt field. It recomputes word counts using the pilot tokenizer and groups repeated three-word sentence openings across and within drafts. Output contains counts, case IDs and a fixed checklist. Compare the flagged passages in the private report to see the wording. The check cannot authenticate model weights or determine whether a draft is faithful.

Exit code 2 indicates unreadable or inconsistent input. Exit code 3 means the analysis completed and manual review is required. The tool never grants release approval. Both reviewers must assess every case, including the following perspective checks.

- **eval-056** — Verify who offered to interpret and who received help.
- **eval-078** — Verify who heard the news and who was lost.
- **eval-103** — Verify who might move in with whom and whether the move remains uncertain.
