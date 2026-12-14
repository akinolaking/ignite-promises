---
language:
- en
pipeline_tag: text-classification
base_model: Xenova/all-MiniLM-L6-v2
tags:
- on-device
- transformers.js
- scikit-learn
- text-classification
---

# Ignite Promises · Feeling suggestions

Ignite Promises offers up to four feeling cards after a person types or dictates a check-in. The person chooses what fits or opens all 12 cards. A separate catalogue uses that choice to offer a Bible passage, a prayer and music. The models predict card labels. They do not generate Scripture or prayers, play music, assess spiritual health or diagnose distress.

## Running the models

The release contains plain JavaScript modules for the Ignite app. From the repository root, the local path works with no downloads.

```js
import { fallback } from './modules/checkin/index.mjs';

const { source, options } = fallback('I feel worried and I am praying for peace.');
// Check source for 'support' before showing cards.
console.log(options.map(card => card.id));
```

Expo and the web fallback use a supervised lexical classifier in `modules/checkin/faith-head.mjs`. It uses 2,225 word and adjacent-word features, simple negation and 12-way logistic regression. The exported file is 162,451 bytes.

The web app can additionally run [MiniLM](https://huggingface.co/Xenova/all-MiniLM-L6-v2) in a worker. It uses the frozen q8 encoder at revision `751bff37182d3f1213fa05d7196b954e230abad9` with normalized mean pooling. Only the classifier above its 384-dimensional embeddings was trained, with 4,620 fitted parameters in `modules/checkin/semantic-head.mjs` (23,605 bytes). The web app needs to download the encoder and runtime on first use. If this fails or times out, it uses the same lexical classifier as Expo.

Both paths prioritize explicit feelings and exclude some negated, past and requested feelings. The web ranker adds 60% of each semantic classifier score and 40% of its example similarity to the local signals. Related cards can move up in positions two and three. For a single explicit feeling, a related fourth card may replace a weak match. Exclusions can leave fewer than four choices. Weak matches and filler words may put **Uncertain** first. These ranking values are uncalibrated. Choosing an alternative is always appropriate.

## Training data

The 720 original synthetic check-ins in `training/examples.json` cover 12 labels equally. Each has 60 training examples and five existing holdout examples. The update preserves all 336 earlier training examples and adds 384 covering grief, family, relationships, work, finances, waiting for an answer, prayer and mixed feelings. Some examples use British English and Nigerian Pidgin. There are no user entries, transcripts, licensed passages, track metadata or lyrics in either training split.

The labels are angry, financial, grateful, hopeful, lonely, lost, overwhelmed, peaceful, sad, tired, uncertain and worried. Some labels describe circumstances. One check-in can reasonably fit more than one card.

## Evaluation

Counts show how often the intended card came first or appeared among the four suggestions. The top-three columns preserve the historical comparison. The four-card update keeps the trained classifiers and the first three ranks unchanged. The two app paths were exercised in Node with the exported JavaScript modules. The combined path used real pinned q8 MiniLM embeddings computed locally on CPU. This measures ranking after transcription. It does not measure microphone accuracy, browser downloads, mobile performance, music relevance or how helpful the passages felt to people.

### Existing holdout · 60 check-ins

| App path | Earlier first | Current first | Earlier top three | Historical top three | Current top four |
| --- | ---: | ---: | ---: | ---: | ---: |
| Expo and web fallback | 52 | 54 | 55 | 58 | 58 |
| Web with MiniLM | 55 | 56 | 57 | 59 | 59 |

For the classifier heads alone, the lexical model retained 52 first-choice matches with one abstention, down from two. Its macro F1 fell from 0.882 to 0.871. MiniLM's fitted classifier improved from 50 to 53 first-choice matches and its macro F1 rose from 0.831 to 0.882. The app tables include the additional ranking logic. The existing holdout is a regression check used in previous versions.

### Independent holdout · 84 check-ins

A separate evaluator authored seven fresh synthetic cases per label without sharing them with the model developer. The candidate was frozen before scoring. The evaluation found no normalized exact matches or shared six-word sequences with the training set. No examples were removed.

| App path | Earlier first | Current first | Earlier top three | Historical top three | Current top four |
| --- | ---: | ---: | ---: | ---: | ---: |
| Expo and web fallback | 60 | 71 | 66 | 75 | 80 |
| Web with MiniLM | 72 | 78 | 78 | 81 | 82 |

The ranking gains on this second set support retaining the larger classifiers. Both sets are small, balanced and synthetic. They cannot establish real-world accuracy or performance for a particular dialect, church or community.

## Reproduction

Use an isolated Python 3.12 environment with Node 24. The first run requires network access for the public encoder files. Its ONNX SHA-256 checksum is verified in `training/embed.mjs`. To score the shipped modules without rebuilding, skip the two Python training commands. The earlier figures use the original 336-example release and its ranking code.

```sh
python -m pip install scikit-learn==1.8.0 numpy==2.3.5 scipy==1.17.0
npm install --prefix /tmp/promises-train @huggingface/transformers@3.8.1
export NODE_PATH=/tmp/promises-train/node_modules
export OPENBLAS_NUM_THREADS=1
python training/train.py
python training/semantic.py
node --test engine.test.mjs
node training/evaluate.mjs
node validation/evaluate.mjs
```

Both training scripts fit logistic regression with L2 regularization, C = 40, L-BFGS, 1,000 maximum iterations and tolerance 1e-7. They export integer coefficients scaled by 1,000, compare the JavaScript and Python scores, and only fit the training split. Both exported files reproduced byte for byte on a second run in the same environment. CPU and browser runtimes may produce slightly different embedding values.

## Limits and responsible use

- Keep the final choice with the person. Short messages, irony, dialect, complex negation and multiple simultaneous needs can still lead to poor matches. The model may misinterpret out-of-domain input. Pidgin examples are limited and have no separate accuracy estimate.
- A phrase check can route some urgent disclosures to human-support options before ranking. It can miss disclosures or trigger incorrectly. It cannot assess risk or replace emergency care, a clinician or pastoral help.
- The classifier runs locally. Web model asset requests still require a network connection on first use. Account storage, speech processing, Scripture and music requests are separate parts of the app.
- Before broader rollout, review the examples and content pairings with speakers and pastoral reviewers. Evaluate optional, consented feedback separately. Keep personal check-ins, Scripture and provider content out of the training set.
