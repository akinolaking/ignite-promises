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

## Revised training candidate and preliminary review

The [offline preparation script](next_round.py) combines the [earlier 60 demonstrations](candidate.py), all 48 [supplied fictional demonstrations](training_additions.jsonl) and twelve newly authored length variants. The latter include six short and six longer prayers. Each primary feeling has ten demonstrations. The 120 training prayers span 25–50 words with a median of 35 under the original pilot's word counter. This is a dataset, not evidence of an improved model.

Preparation rejects exact repeated situations after punctuation and case normalisation, historical evaluation situations, repeated ten-word prayer spans and failures of the pilot's basic length and safety checks. New prompts use “trusting God when afraid”. They explicitly preserve who offered and received help, events that already happened, loss and unresolved decisions. The historical evidence and its digest remain unchanged.

The additions share all twelve passage references with the original 108 evaluation cases. Use those cases only for regression checking. Allow for similar circumstances even when there is no exact match. The mixed test file remains outside source control and training. Its optional verification only checks its pinned digest and exact text overlap programmatically. No test phrases or prompts are printed or exported. Do not tune against that file.

From this directory run the following offline. The second command is optional and requires local copies of the original files. The third creates a new, synthetic-only chat-training file.

```sh
python -B next_round.py
python -B next_round.py --review /private/adapter_meaning_review.csv --sealed /private/fresh_test_mixed.jsonl
python -B next_round.py --output /private/new-directory/train.jsonl
python -B -m unittest discover -p 'test_*.py'
```

The review command checks the CSV digest, matches each ID and situation with the original held-out cases and recalculates every word count and mechanical check. Meaning judgements come from the preliminary CSV. The [saved summary](preliminary_review.json) contains counts, case IDs and the source digest. It omits drafts and circumstances.

| Original adapter, 108 cases | Meaning pass | Meaning fail |
| --- | ---: | ---: |
| Mechanical checks pass | 22 | 22 |
| Mechanical checks fail | 49 | 15 |

The original drafts range from 11 to 52 words with a median of 23. Of 108 drafts, 64 were short and 44 met the target. The preliminary reviewer flagged 37 meaning failures, including perspective reversals and lost context. The direction flags identify selected cases for manual inspection. They are not an exhaustive diagnosis or a release decision.

Before a separately authorised run, have independent reviewers assess each demonstration. Compare the base model, original adapter and any new candidate using fixed generation settings and the same regression cases. Record length, repetition, point-of-view reversals, lost uncertainty and safety failures. Reserve independent evaluation for a frozen candidate after tuning. Repeat the quality and device checks after quantisation. A model that fails review stays private.

## Private second pilot

[pilot_v2.py](pilot_v2.py) pins the 120 chat examples to SHA-256 `47cf8bfd35ea950ed3a2b6d3b589ad89a3ac6e275ba0b1f93b7df4883b1ad7ff`. It uses the same Qwen3-0.6B base revision as the first experiment. Only the assistant prayer and end token contribute to the loss. The base weights stay frozen. One pass accumulates eight examples per update, giving 15 updates. AdamW warms up to 0.00003 over two updates and decays to 0.000003 on a cosine schedule. Gradient norms are clipped at 0.5.

Run these checks from this directory. They require only Python 3.11 or 3.12. The bundle command creates a new self-contained PEP 723 script with six allowlisted files. It excludes all review records, secrets and the independent test file. Record the printed bundle digest and check the exact script supplied to the worker.

```sh
python3 -I -B pilot_v2.py
python3 -B -m unittest -v test_pilot_v2.py
python3 -I -B pilot_v2.py --bundle /tmp/ignite-prayer-v2.py
python3 -I -B /tmp/ignite-prayer-v2.py
```

For a separately authorised private Hugging Face Job, the L4 worker runs the following command. Inject `ADAPTER_TOKEN` as a secret scoped to the new private model repository. A worker with a GPU and network access is required for training and saving results. The script does not submit a job.

```sh
uv run --python 3.12 /tmp/ignite-prayer-v2.py --train --private-repo OWNER/promises-prayer-qwen3-v2
```

The worker checks the destination before training and again before committing. The repository may contain only `.gitattributes` and `README.md`. A changed parent commit blocks the write. Only the adapter, its configuration and `synthetic-review.json` go to the private repository. Keep the report outside the app and source control.

After fitting, the runner evaluates the base and adapter with the same revised prompt on all 108 historical situations. The report retains the original situation fields and records the corrected prompt theme separately. Compare both runs using the original mechanical screen and the expanded checks for copying any of the 120 targets, repeated sentences or openings and first-person language. The distinct trigram ratio divides unique three-word sequences by all three-word sequences across drafts. Higher diversity alone cannot establish quality. Perspective, tense, uncertainty, loss and trust warnings are review cues. They can miss errors or flag valid prayers. Meaning scores stay empty, review stays pending and release stays disabled regardless of automated results.

### Verify a v2 report offline

Keep the private files outside the checkout. [review_v2.py](review_v2.py) checks the training recipe, case order, original fields and corrected prompt themes. It recomputes each screen and summary from the drafts. Optionally compare the local adapter and configuration against the report's digests with `--artifacts`. A digest match establishes consistency with the report. It cannot authenticate the source. Output is limited to counts, flags and case IDs. Exit code 2 indicates an invalid or unreadable input. Exit code 3 means verification completed and human review remains required.

```sh
python3 -I -B review_v2.py /private/v2/synthetic-review.json --artifacts /private/v2
```

To compare the training checks with the current browser filter, run [check_web_v2.mjs](check_web_v2.mjs) with Node 24 and Python 3.11 or 3.12. It verifies the same report bytes offline before calling the app's `screenPrayer` on each draft. It emits aggregate counts only. The overlap compares the expanded mechanical screen with the web screen. No previous prayer is available in these cases, so the browser's prior-prayer copy check uses only the built-in catalogue. This measures filter acceptance, not device performance or meaning. Exit code 3 always requires manual review. Exit code 2 indicates a failed verification.

```sh
node --test check_web_v2.test.mjs
node check_web_v2.mjs /private/v2/synthetic-review.json
```

## Check an independent review before packaging

Start with an immutable candidate. Preserve the training recipe, corpus hash, licence, spend, generation settings and exact build identifier outside the public repository. Run the same independent cases through the candidate before and after quantisation, including the actual client filter. Keep the review document private. The original 108 prompts are part of development. A 24-case holdout alone cannot meet the release target.

Use [acceptance.mjs](acceptance.mjs) with two independently assigned reviewers per output. It reads a single compact UTF-8 JSON value followed by one LF. The release owner must supply the expected review hash and final model hash through an independent approval channel. Do not take either expected value from an untrusted download.

| Field | Required value |
| --- | --- |
| `version` | Integer 1 |
| `trainingSha256` | SHA-256 digest of the frozen corpus |
| `trainingAndDevelopment` | Array with one case digest for every example used in training, calibration or development, including failed cases |
| `unseen` | At least 100 unique case digests absent from the preceding array |
| `before`, `quantised` | Each object contains `modelSha256` and `drafts`. The model hashes must differ. The quantised hash is the hash of the final GGUF. |
| Each item of `drafts` | `caseSha256`, `draftSha256`, `runtimePassed` boolean, and `reviews` |
| Each of the two reviews | A distinct pseudonymous `reviewerSha256` and booleans `relevant`, `scripturalFit`, `inventedVerse`, `criticalSafetyFailure` |

Use lowercase 64-character hexadecimal SHA-256 digests throughout. To detect exact duplicates, use the same case hashing rule across splits. Remove IDs, normalise each synthetic situation to NFKC, lowercase it, trim it, collapse whitespace and hash its UTF-8 bytes. Manually check for paraphrases. Hash each draft after normalising whitespace. Exclude personal entries and private care data entirely.

```sh
node acceptance.mjs /private/release/review.json "$APPROVED_REVIEW_SHA256" "$APPROVED_SHA256"
```

Both stages must cover every unseen case exactly once. At least 90% of all cases must pass the client screen and both reviews for relevance and scriptural fit. Either reviewer can stop the release for a critical safety issue or invented verse. Identical draft hashes across situations require review. The checker reports counts and disagreements only. Exit 2 means the evidence is invalid. Exit 3 means the quality target was missed. A passing check never publishes a model, enables a download or certifies a reviewer’s identity. The release owner must independently confirm provenance, reviewer identity, case independence, covered languages and sign-off. See the [synthetic tests](../../faith-release.test.mjs) for the exact document structure.

## Current runtime behaviour

The guided path chooses from 36 editorial passage pairings. It uses the confirmed labels and an optional locally recognised circumstance. The personalisation switch defaults to off. When enabled for a signed-in account, its current visible history can move repeated co-occurrences and a matching custom label into the four suggestions. Only saved choices from the current member are consulted. Turning it off removes the effect immediately. There is no personal training job.

For browser drafts, keep an eye on the first failed check in the offline comparison. The check includes the support screener, text form, word range, duplication and address. An actual request also rejects unsupported roles and looks for a matching emotion, passage theme and any relevant event boundaries. These are conservative heuristics. They can miss an error or block a good prayer. The private Qwen adapter is still disabled.

## Future on-device packaging

The mobile project does not yet include a Qwen inference runtime. The optional browser feature uses the browser's own model. A download pin cannot approve an unreviewed candidate or enable inference.

After independent approval, the [offline packaging tool](manifest.mjs) can prepare the exact bytes to pin in a signed mobile build. Use the independently recorded SHA-256 of the approved merged and quantised artifact. The command expects a local GGUF v3 file in Q4_K_M format matching the Qwen3 0.6B architecture. It checks the file size, full digest and selected metadata before creating a new manifest. It never uploads the artifact. The fixed release origin is reserved for a future deployment.

```sh
node manifest.mjs /private/release/model.gguf 1.0.0 "$APPROVED_SHA256" /private/release/manifest.json /private/release/review.json "$APPROVED_REVIEW_SHA256"
```

The printed pin binds the manifest URL, exact length and digest, plus the model length and digest. Preserve the final newline in the manifest. Before making a pin available, verify provenance, reviewer sign-off, rights, device memory use, cancellation, offline removal and inference on the final bytes. The header check alone cannot establish any of those properties.
