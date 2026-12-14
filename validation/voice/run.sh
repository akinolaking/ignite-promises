#!/usr/bin/env bash
# Run from the repository root. Models, temporary Python packages and audio stay out of the source tree.
set -euo pipefail
AUT="$(cd "${1:-.}" && pwd)"
export AUT
test -f "$AUT/mobile/speech.js" && test -f "$AUT/modules/checkin/index.mjs" || { echo "Expected checkout path as an argument"; exit 1; }
scripts="$(cd "$(dirname "$0")" && pwd)"
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
cp "$scripts/test.mjs" "$scripts/asr.py" "$temp/"
cd "$temp"
export PYTHONPATH="$PWD/pylibs"
export OPENBLAS_NUM_THREADS=1
if ! python -c "import pywhispercpp.model as m; assert m.__version__ == '1.5.1'" 2>/dev/null; then
  python -m pip install --target "$PWD/pylibs" --upgrade pywhispercpp==1.5.1 numpy==2.3.5
fi
if ! test -f whisper.bin; then
  url="https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.en-q5_1.bin"
  curl --fail --location --silent --show-error "$url" -o whisper.bin
fi
echo "c77c5766f1cef09b6b7d47f21b546cbddd4157886b3b5d6d4f709e91e66c7c2b  whisper.bin" | sha256sum -c - >&2
node test.mjs
