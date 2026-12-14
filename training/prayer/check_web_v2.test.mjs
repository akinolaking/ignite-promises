import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('.', import.meta.url));
const fixture = spawnSync('python3', ['-I', '-B', '-c', `
import json, sys
sys.path.insert(0, sys.argv[1])
from test_review_v2 import fixture
import pilot_v2 as job
report = fixture()
drafts = ["Short private sample."] * 108
drafts[:3] = [
    "Lord, thank you for the gently turning wheel outside my window. Help me rest for a while and keep my hands open to your love. Amen.",
    "I see the gently turning wheel outside my window. Please give me time to rest for a while and keep my hands open to your care. Amen.",
    "Jesus, the apples are growing in our garden. Help me make room for our neighbours at the table. Help me make time to listen to their stories. Amen."
]
records, metrics = job.analyse(drafts, job.verified_training())
report["results"]["adapter"] = records
report["metrics"]["adapter"] = metrics
print(json.dumps(report))
`, directory], { encoding: 'utf8' });
assert.equal(fixture.status, 0);

function run(content) {
  const dir = mkdtempSync(join(tmpdir(), 'web-check-'));
  try {
    const path = join(dir, 'private-example.json');
    writeFileSync(path, content);
    const result = spawnSync(process.execPath, [join(directory, 'check_web_v2.mjs'), path],
      { cwd: dir, encoding: 'utf8' });
    assert.doesNotMatch(result.stdout + result.stderr, /eval-|private-example|turning wheel|private sample/i);
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('synthetic cases exercise both filters independently without releasing anything', () => {
  const result = run(fixture.stdout);
  assert.equal(result.status, 3);
  const report = JSON.parse(result.stdout);
  assert.equal(report.release_approved, false);
  assert.equal(report.manual_review_required, true);
  assert.equal(report.baseline.web_screen_pass, 0);
  assert.deepEqual(report.adapter, {
    cases: 108, original_mechanical_pass: 3, expanded_mechanical_pass: 2, web_screen_pass: 2,
    expanded_and_web: 1, expanded_only: 1, web_only: 1, neither: 105
  });
});

test('rejects tampered counts, approval claims, duplicate keys and malformed input', () => {
  const forged = JSON.parse(fixture.stdout);
  forged.metrics.adapter.expanded_mechanical_pass = 108;
  for (const input of [
    JSON.stringify(forged),
    JSON.stringify({ ...JSON.parse(fixture.stdout), release_approved: true }),
    '{"version":2,' + fixture.stdout.slice(1),
    'private sample'
  ]) {
    const result = run(input);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
  }
});
