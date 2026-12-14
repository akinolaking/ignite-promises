# Independent check-in evaluation

The 84 synthetic English check-ins in [unseen.json](unseen.json) were fixed before scoring the revised classifiers. A separate evaluator wrote them around the app’s existing 12 choices. The training author did not receive the prompts or their scores during fitting. The file contains no personal journal entries, recordings, Bible text or song data.

There are seven prompts per feeling. The positions cover direct language, an indirect description, a faith context, a UK expression, a Nigerian expression, negation, and a mixed or changing feeling. Each case has one intended label. For mixed accounts, the label reflects the speaker’s current emphasis. Another interpretation can still be reasonable. Each position groups just twelve examples. These small diagnostic groups cannot establish language coverage, fairness or real-world accuracy.

The report counts how often the intended card appears first, among the first three for historical comparison, and among all four offered. Blank results count as misses. The evaluator rejects normalised duplicate cases and checks for exact normalised overlap with both training and the earlier holdout. It also counts prompts containing any sequence of six consecutive words seen in training. These checks cannot exclude paraphrases.

## Results on the 84 cases

| Ranker | Original first | Current first | Original top three | Historical top three | Current top four |
| --- | ---: | ---: | ---: | ---: | ---: |
| Mobile and web fallback | 60 | 71 | 66 | 75 | 80 |
| Web with MiniLM Q8 | 72 | 78 | 78 | 81 | 82 |

The fourth card included the intended feeling in five more local cases and one more MiniLM case. First-choice counts stayed the same. This change expands the choices shown to the person without retraining the classifiers.

Both runs returned suggestions for all 84 prompts. Neither training set contained an exact match or a shared six-word phrase. The revised local ranker placed the intended feeling first on 13 previously missed cases and lost two previous first-place matches. The revised web ranker gained seven first-place matches and lost one. Mixed or changing feelings remain hard to rank. The intended card came first in 6 of those 12 cases locally and 8 of 12 with MiniLM. Keep manual selection available.

## Reproduce

Run from the repository root with Node 24. The local score uses the same exported ranker as the mobile app and needs no network or npm installation.

```sh
node validation/evaluate.mjs --local-only
```

For both scores, use the same pinned Transformers.js runtime as training. On first use the embedding script fetches MiniLM weights and validates the model digest. The combined score runs the web ranker with actual quantised CPU embeddings. It does not test the browser’s download path, microphone, transcription, device speed or network reliability.

```sh
npm install --prefix /tmp/promises-train @huggingface/transformers@3.8.1
export NODE_PATH=/tmp/promises-train/node_modules
node validation/evaluate.mjs
```

To compare against the original code, pass an existing checkout of commit `4a42f189ae6c5d15cb7aed0245d10d8f1ad4bc42` as the first argument. Both runs use the same prompts and the ranker from their respective checkout.

```sh
node validation/evaluate.mjs /path/to/original-checkout
```

Freeze this set as a regression test. New tuning work should use a separate validation set, never these prompts or corrections based on individual cases. Assess real-world usefulness with consenting participants, allowing them to reject all suggestions.
