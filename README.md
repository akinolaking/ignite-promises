# Promises

Personal daily Scripture, prayer and worship music. This branch starts at the previous Promises web application (`314afbb`). The browser and Expo app use one [modular Node API](ARCHITECTURE.md) and shared feature modules. The web build copies approved assets into the public directory. It does not change the default branch or migrate the old browser’s guest records.

- [Figma file](https://www.figma.com/design/Y0Rl7TjRrcdGFsYFfmBYRB/Promises?node-id=8-6687)
- [Personal check-in](https://www.figma.com/proto/Y0Rl7TjRrcdGFsYFfmBYRB/Promises?node-id=8-83&starting-point-node-id=8%3A83&page-id=0%3A1&scaling=scale-down)
- [Voice check-in](https://www.figma.com/proto/Y0Rl7TjRrcdGFsYFfmBYRB/Promises?node-id=8-8692&starting-point-node-id=8%3A8692&page-id=0%3A1&scaling=scale-down)

- [Expo project](https://expo.dev/accounts/onenet-servers/projects/promises) and [mobile setup](mobile/README.md)

## Try it

Use current Node.js 24 for the tests. Run `npm ci`, `npm run build` and `npm test`. For guest mode, serve the output locally with `python3 -m http.server 8080 --bind 127.0.0.1 --directory public` and visit [Promises.html](http://127.0.0.1:8080/Promises.html). On this simple server, missing API routes return 404 and the app uses its guest and catalogue fallbacks. To exercise the full stack, follow the [Vercel, Clerk, Neon and provider setup](db/README.md) and run `npx vercel dev` or deploy a separate preview. Do not put credentials in the static directory.

1. Open Check in. Pick a feeling directly or type “I feel worried about tomorrow and I need a little peace today.” Choose Find my feeling.
2. Select a suggested card or pick a different feeling. Only confirmation triggers a media lookup. A first manual Worried check-in leads to Psalm 46:1 and Still. Replaying a conversation may instead lead to Psalm 94:19. Open the chapter, listen on Spotify, write a separate reflection or download a landscape card in square or story format.
3. Keep the Promise to see it in Journey. One saved day counts once toward the Monday-to-Sunday goal. Change the goal, score visibility, first name or default landscape under You. Guest records are in memory for this page session. Switching identities clears the previous session.
4. For voice, use HTTPS or localhost and a signed-in test user whose Clerk public metadata has the boolean `adFree` set to true. Tap Use voice, tap the microphone, speak in English and stop. Edit the transcript before asking for suggestions. Without access, typing and manual selection remain available. The optional [Clerk subscription](db/billing.md) also grants access when enabled.
5. In Today, open Ignite Live. Sign in to host a session or join with a code or link. Guests choose whether to contribute a theme. Hosts can display a passage and group counts. Each theme needs three responses to appear. Each personal check-in stays separate from the session.

## How matching works

[Whisper Tiny English](https://huggingface.co/onnx-community/whisper-tiny.en) and [MiniLM L6 v2](https://huggingface.co/Xenova/all-MiniLM-L6-v2) use quantized ONNX weights and Transformers.js in browser workers. Initial model downloads are approximately 41 MB and 23 MB respectively, plus runtime and tokenizer files. Models and code come from Hugging Face and jsDelivr. A cold start needs connectivity. Browsers may evict cached files. There is no cloud inference fallback.

The app combines explicit feeling words and negation handling, a supervised lexical classifier and a supervised classification layer over frozen MiniLM embeddings. If MiniLM fails or times out, the small fitted classifier still runs locally. A person can always override suggestions. A limited English phrase check directs some urgent disclosures toward human help. This cannot reliably screen for distress and should never be used for diagnosis.

Typed and spoken check-ins offer up to four feeling cards. “None of these fit” opens all 12 choices. The [model card](training/MODEL_CARD.md) covers 720 synthetic training examples and an unchanged 60-example English holdout. Rebuild the lexical model with Python, scikit-learn 1.8.0 and `python training/train.py`. On this holdout the standalone lexical model scored 52/60 first choices with one abstention. The mobile and offline ranker scored 54/60 first and 58/60 among four. The combined browser ranker scored 56/60 first and 59/60 among four with real q8 vectors. See [independent synthetic checks](validation/README.md) for 84 additional examples and the historical three-card comparison. Neither sample estimates real-world accuracy. Never train on personal entries, Spotify content or licensed Scripture.

The separate [prayer generation pilot](training/prayer/README.md) validates eight original training examples and four held-out prompts offline. It requires an explicit training command to fine-tune an adapter. The app still uses existing catalogue pairings.

The MiniLM weights stay frozen. A 4,620-parameter classification layer learns from the same train split. To retrain and compare the full ranker against the local fallback, run the following from the root with Python 3.12 and scikit-learn 1.8.0.

```sh
npm install --prefix /tmp/promises-train @huggingface/transformers@3.8.1
export NODE_PATH=/tmp/promises-train/node_modules
python training/semantic.py
node training/evaluate.mjs
```

## Data and release boundaries

- Microphone capture stops at one minute, cancellation or leaving the tab. The browser processes audio and the editable draft. Neither is included in the application API payload. Do not add replay analytics or third-party form capture.
- A confirmed theme ID goes to the media endpoint, which can appear in hosting logs. Configure log redaction and retention before release. Only an explicit save writes a day, theme, reference and optional separately written reflection to Neon. Deleting Journey clears all entries for that identity.
- The model ranks feelings. The [catalogue](modules/recommendations/catalogue.mjs) and [alternatives](modules/recommendations/alternatives.mjs) contain two public-domain WEB passages, prayers and songs per feeling. On the web, MiniLM compares each original check-in to authored situations. If neither fits clearly, the app varies the pairing based on saved history. YouVersion resolves the verse and Spotify searches the catalogue. Provider outages fall back to the local passage and a Spotify track or search link. A wider rotation and a pastoral review are still needed.
- Ignite Live uses a separate pair of Neon tables and requires a reachable backend. Clerk Billing is opt-in on web. Real payment processing, store purchases, ads, reminder delivery, guest-history migration and full Figma parity remain outside this branch.
- Prior to launch, validate the real sign-in and sign-out cycle, database access, Spotify access and Bible attribution. Test microphone permissions, cancellation, first-download latency, low-memory mobile devices, PNG downloads, offline fallback and diverse accents with consenting testers.

## Test evidence

[Open the build links, verification results and remaining device checks](validation/TESTING.md).
