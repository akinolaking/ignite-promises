# Synthetic speech smoke test

From the repository root, run `bash validation/voice/run.sh` with Node 24, Python 3.12 and pip, FFmpeg built with Flite, curl and sha256sum. This downloads the same pinned English Whisper model used by mobile, checks its SHA-256 digest and uses a temporary Python package directory. No account or user audio is needed.

Three synthetic voices read the same twelve short English sentences at 16, 44.1 and 48 kHz. The harness runs the mobile capture logic, resampling, silence rejection and local feeling ranker. It replaces native file, microphone, permission and JSI calls with test doubles and runs actual CPU inference through pywhispercpp. The final JSON line reports the results.

On 14 December 2026 the test produced 33 verbatim transcripts and 36 correct first cards from 36 readings. Silence was rejected. One transcription changed “unsure” to “sure”, so review and correction before choosing a card remain important. The simple synthetic prompts do not measure real speakers, regional accents, noise, device performance or native microphone permissions.
