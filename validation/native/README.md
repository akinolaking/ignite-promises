# Mobile journey and Ignite Live tests

Use Node 24 and npm. From the root of a clean branch checkout, run

```sh
cd validation/native
npm ci
npm test
```

This directory has its own lockfile. The tests run without installing the root or mobile packages. They require no Expo, Clerk or database credentials. Allow about 15 seconds for the full suite, including one real Live polling interval. React 19 prints a deprecation warning for the pinned test renderer.

For a shorter run, use `node --test journey.test.cjs` or `node --test live.test.cjs` from this directory.

## Coverage

- The journey tests mount the app’s JSX and run the shared classifier and reading catalogue. They check typed and manual check-ins, media fallback, voice gating, missing speech support, plan changes, suspension, recovery, host retries, and anonymous theme requests.
- The Live integration test connects four independent app trees to the actual Live handler. It applies the checked-in SQL schema to an in-memory PGlite database. A host opens a room with a verse, three guests join, and the server hides theme counts below three. A guest changes and withdraws a theme. The host ends the session, the test checks that responses were erased, and the guests learn of the closure through polling.

## Test boundaries

The harness substitutes platform controls, Expo Go detection, Clerk sessions, network transport, artwork, speech and device lifecycle events. It uses synthetic data. The Live test adapts Neon’s query interface to local PostgreSQL. It does not contact Neon or exercise a deployed endpoint.

Use installed builds for visual layout, accessibility, real Clerk callbacks, device permissions, Whisper transcription, card sharing, background behavior and connectivity checks. These tests produce no APK or iOS build.
