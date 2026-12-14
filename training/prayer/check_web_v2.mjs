// Offline comparison only. No model calls, client approvals or draft output.
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { screenPrayer, prayerRejection } from '../../web/prayer.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
const validate = `
import json, sys
sys.path.insert(0, sys.argv[1])
import review_v2
def unique(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError("Duplicate key")
    return dict(pairs)
report = json.loads(sys.stdin.buffer.read().decode("utf-8"), object_pairs_hook=unique)
summary = review_v2.verify(report)
if summary["release_approved"] is not False or not summary["manual_review_required"]:
    raise ValueError("Unexpected review state")
`;

// First failed screen by the exact online validator. Keep values private.
function rejectionCounts(rows) {
  const counts={};
  for (const row of rows) {
    const key=prayerRejection(row.draft.trim().replace(/\s+/g,' '),'') || 'accepted';
    counts[key]=(counts[key]||0)+1;
  }
  return counts;
}
function compare(rows, metrics) {
  let web = 0, both = 0;
  for (const row of rows) {
    // Mirror localDraft's whitespace normalisation. No previously displayed prayer
    // is available in these synthetic examples, so only the catalogue can match.
    const draft = row.draft.trim().replace(/\s+/g, ' ');
    if (!screenPrayer(draft, '')) continue;
    web++;
    if (Object.values(row.checks).every(Boolean)) both++;
  }
  const expanded = metrics.expanded_mechanical_pass;
  return {
    cases: rows.length,
    original_mechanical_pass: metrics.v1_mechanical_pass,
    expanded_mechanical_pass: expanded,
    web_screen_pass: web,
    expanded_and_web: both,
    expanded_only: expanded - both,
    web_only: web - both,
    neither: rows.length - expanded - web + both
  };
}

function check(path) {
  const info = statSync(path);
  if (!info.isFile() || info.size > 4_000_000) throw new Error();
  const input = readFileSync(path);
  if (input.length > 4_000_000) throw new Error();
  // Verify exactly the bytes used below. Suppress all subprocess output.
  const result = spawnSync('python3', ['-I', '-B', '-c', validate, directory],
    { input, stdio: ['pipe', 'ignore', 'ignore'], timeout: 30000 });
  if (result.error || result.status !== 0) throw new Error();
  const { results, metrics } = JSON.parse(input.toString('utf8'));
  return {
    release_approved: false,
    manual_review_required: true,
    previous_prayer_available: false,
    first_failed_check: {
      baseline:rejectionCounts(results.baseline),
      adapter:rejectionCounts(results.adapter)
    },
    baseline: compare(results.baseline, metrics.baseline),
    adapter: compare(results.adapter, metrics.adapter)
  };
}

try {
  if (process.argv.length !== 3) throw new Error();
  console.log(JSON.stringify(check(process.argv[2]), null, 2));
  process.exitCode = 3;
} catch {
  console.error('Unable to verify a private v2 report. Expected one valid local report file.');
  process.exitCode = 2;
}
