# Prayer generation and evaluation

## Runtime

The web and native clients use a small local topic model. The training data in [topics.json](topics.json) consists of 144 fictional situations across nine topics. The [training script](fit_topics.py) counts document frequency per topic over a restricted vocabulary. It downweights ambiguous terms and exports integer coefficients. The client abstains on weak or mixed evidence. A topic can be wrong. An inferred circumstance never changes the confirmed feeling, and the web reader can remove it.

[Guided prayer](../../modules/recommendations/prayer.mjs) combines original wording for the confirmed feeling, optional topic and selected passage. It links each reading to a prayer of Jesus or a disciple. It has a finite range of wording and runs without a model download. Music suggestions rank independent theme tags before resolving titles or Spotify links. The browser checks additional links against the media provider when the listener expands the list and falls back to search links offline. No Spotify audio or lyrics are analysed.

On supported browsers, the [web reader](../../web/prayer.mjs) also offers an optional AI draft using the [browser Prompt API](https://developer.chrome.com/docs/ai/prompt-api). The browser manages the separate model download. Starting a session requires a button press, and a user can cancel. A hosted session checks the generation switch before drafting. The model receives only approved feeling and circumstance labels, two Bible references, a theme, a prayer practice and an original summary of that practice. There is no remote inference fallback. Blank, suspicious or malformed output leaves the prior prayer in place. On-device summaries receive aggregate feeling counts only. Never assume generated text is accurate because it passed automated checks.

## Reproduction

From this directory, run the following offline with Python 3.11 or 3.12. Regenerating the topic model should produce an identical file. Node tests use the project's existing dependencies and a controlled browser model adapter.

```sh
python -B fit_topics.py
python -B pilot.py
python -B -m unittest -v test_pilot.py test_review.py test_candidate.py
cd ../..
node --test prayer.test.mjs engine.test.mjs media-client.test.mjs faith-context.test.mjs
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

## Reading and music context

The app keeps three passages for each of twelve feelings. A saved reference always wins. Current circumstances or a second confirmed feeling can surface the third passage. Without those signals the original two options continue to rotate. The local chapter reader uses the public domain [World English Bible](https://ebible.org/eng-web/copyright.htm), with text from the [2006 edition](https://github.com/sgeorge83/english-bible-data/tree/e91232befdec2dcbc3d55f2f28569c9b03162e92/chapters). The 33 chapters cover all 36 references. A signed-in Pro member can open a complete chapter in that edition. The separate translation picker opens a licensed reader on Bible.com. Edition wording can differ.

Every additional song must share an authored theme with the passage. A local rule set gives weight to confirmed feelings, the circumstance label, prayer practice and words in the current prayer, including edits. The result includes the main track and four suggestions. The web client can resolve the public catalogue IDs through the media route. Private wording stays out of those requests. This describes editorial matching. There is no analysis of Spotify lyrics, audio or personal listening histories.

## Next training experiment

The [next candidate](candidate.py) prepares 60 original fictional demonstrations. It adds 24 examples focused on who gives and receives help, how a person experiences loss, and what is still undecided. It leaves the original 36-example pilot, the 108 held-out circumstances and their review digest unchanged. The example file is an input for a future experiment. It has no trained language-model weights. The local topic classifier has been fitted separately.

1. Run the offline checks above. Run `python -B candidate.py` to verify the new split and print its digest. To inspect a JSONL copy, use `python -B candidate.py --output /private/new-directory/train.jsonl`. The destination must be new. This command performs no training or network operations.
2. Have independent reviewers check each demonstration for the biblical example, the person's role and appropriate language. Record any changes in a fresh version with a new digest.
3. For a separately authorised private run, use the same pinned base revision, seed and adapter settings as the first pilot. A new runner must feed only the candidate demonstrations to the masked loss. The existing pilot command still trains the original split. Keep the baseline and earlier adapter for comparison.
4. Keep the original 108 cases for regression checks, then add a new blind evaluation set written independently of both training splits. Include mixed feelings, roles, uncertainty, abstentions, coercion, unsupported details and intentionally ambiguous circumstances. Test the same limited context that a member's device will actually receive.
5. Report the proportion in the 25–65 word target, repeated phrases, point-of-view reversals, unsafe claims and the independent reviewer agreement described above. Repeat after quantisation and on physical devices. A model that fails review stays private.

## Future on-device packaging

The mobile project does not yet include a Qwen inference runtime. The optional browser feature uses the browser's own model. A download pin cannot approve an unreviewed candidate or enable inference.

After independent approval, the [offline packaging tool](manifest.mjs) can prepare the exact bytes to pin in a signed mobile build. Use the independently recorded SHA-256 of the approved merged and quantised artifact. The command expects a local GGUF v3 file in Q4_K_M format matching the Qwen3 0.6B architecture. It checks the file size, full digest and selected metadata before creating a new manifest. It never uploads the artifact. The fixed release origin is reserved for a future deployment.

```sh
node manifest.mjs /private/release/model.gguf 1.0.0 "$APPROVED_SHA256" /private/release/manifest.json
```

The printed pin binds the manifest URL, exact length and digest, plus the model length and digest. Preserve the final newline in the manifest. Before making a pin available, verify provenance, reviewer sign-off, rights, device memory use, cancellation, offline removal and inference on the final bytes. The header check alone cannot establish any of those properties.
