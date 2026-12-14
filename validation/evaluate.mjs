// Run with Node 24. See README.md for the optional embedding runtime.
// Inputs are a fixed set of synthetic cases, never account or journal data.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalize } from '../modules/checkin/index.mjs';
import { moods } from '../modules/recommendations/index.mjs';

const options = process.argv.slice(2);
const paths = options.filter(v => !v.startsWith('--'));
assert.ok(paths.length <= 1 && options.every(v => !v.startsWith('--') || v === '--local-only'),
  'Usage: node validation/evaluate.mjs [path-to-checkout] [--local-only]');
const root = paths[0] ? pathToFileURL(resolve(paths[0]) + '/') : new URL('../', import.meta.url);
const localOnly = options.includes('--local-only');
const json = url => JSON.parse(readFileSync(url, 'utf8'));
const setURL = new URL('./unseen.json', import.meta.url);
const { slots, holdout } = json(setURL);
const dataset = json(new URL('training/examples.json', root));
// Historical checkouts expose the same engine entry point. Keep the label
// set and normalisation fixed here while scoring each checkout's own ranker.
const { suggest, fallback } = await import(new URL('engine.mjs', root));
const canonical = text => text.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/g, '');
const training = Object.values(dataset.train).flat();
const otherExamples = new Set([...training, ...Object.values(dataset.holdout).flat()].map(canonical));
function sixWords(text) {
  const tokens = text.toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
  return tokens.slice(5).map((_, i) => tokens.slice(i, i + 6).join(' '));
}
const phrases = new Set(training.flatMap(sixWords));
const labels = moods.map(m => m.id).sort();
assert.deepEqual(Object.keys(holdout).sort(), labels);
assert.equal(new Set(slots).size, 7);
const seen = new Set();
const cases = [];
for (const [label, examples] of Object.entries(holdout)) {
  assert.equal(examples.length, slots.length);
  examples.forEach((text, i) => {
    const key = canonical(text);
    assert.ok(key && !seen.has(key), 'A validation case was duplicated or empty.');
    assert.ok(!otherExamples.has(key), 'A validation case appeared in the training or prior holdout set.');
    seen.add(key);
    cases.push({ label, text, slot: slots[i] });
  });
}

// Use the target revision's own retrieval examples. The CPU run isolates
// model behaviour from download timings and mobile hardware differences.
let vectors, anchors;
function embeddings(i, [query, ...examples]) {
  assert.equal(query, normalize(cases[i].text));
  if (!vectors) {
    anchors = examples;
    const input = JSON.stringify([...anchors, ...cases.map(c => normalize(c.text))]);
    const script = fileURLToPath(new URL('training/embed.mjs', root));
    const raw = execFileSync(process.execPath, [script], {input, maxBuffer: 16 * 1024 * 1024});
    vectors = JSON.parse(raw).vectors;
    assert.equal(vectors.length, anchors.length + cases.length);
    assert.ok(vectors.every(v => v.length === 384 && v.every(Number.isFinite)));
  }
  assert.deepEqual(examples, anchors);
  return [vectors[anchors.length + i], ...vectors.slice(0, anchors.length)];
}

const newCounts = () => ({ cases: 0, first: 0, amongThree: 0, amongFour: 0, noOptions: 0 });
const tally = () => ({
  overall: newCounts(),
  context: Object.fromEntries(slots.map(slot => [slot, newCounts()])),
  feeling: Object.fromEntries(labels.map(label => [label, newCounts()])),
});
function add(result, {label, slot}, {options}) {
  const choices = options.map(x => x.id);
  assert.ok(choices.length <= 4 && new Set(choices).size === choices.length);
  assert.ok(choices.every(x => labels.includes(x)));
  for (const counts of [result.overall, result.context[slot], result.feeling[label]]) {
    counts.cases++;
    if (choices[0] === label) counts.first++;
    if (choices.slice(0, 3).includes(label)) counts.amongThree++;
    if (choices.includes(label)) counts.amongFour++;
    if (!choices.length) counts.noOptions++;
  }
}

const report = {
  setSHA256: createHash('sha256').update(readFileSync(setURL)).digest('hex'),
  trainingOverlap: {
    exactNormalised: cases.filter(c => otherExamples.has(canonical(c.text))).length,
    sixWordMatchCases: cases.filter(c => sixWords(c.text).some(s => phrases.has(s))).length,
  },
  local: tally(), combined: localOnly ? undefined : tally(),
};
for (const [i, item] of cases.entries()) {
  add(report.local, item, fallback(item.text));
  if (!localOnly) {
    const response = await suggest(item.text, { embed: batch => embeddings(i, batch) });
    assert.ok(['model', 'support'].includes(response.source),
      'Embedding failed or silently used the fallback. Check the training dependencies and model files.');
    add(report.combined, item, response);
  }
}
console.log(JSON.stringify(report, null, 2));
