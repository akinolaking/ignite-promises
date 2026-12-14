// Count user-perceived characters rather than UTF-16 code units. Keep the
// fallback for older native runtimes without Intl.Segmenter.
const segmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

export const journalLimit = pro => pro === true ? 2000 : 140;

export function characterCount(text = '') {
  let n = 0;
  if (segmenter) {
    for (const _ of segmenter.segment(text)) n++;
    return n;
  }
  let previous = '', flags = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const regional = cp >= 0x1f1e6 && cp <= 0x1f1ff;
    const modifier = cp >= 0x1f3fb && cp <= 0x1f3ff;
    if (!previous || !(ch === '\u200d' || previous === '\u200d' || modifier ||
        /[\u0300-\u036f\ufe00-\ufe0f\u20e3]/.test(ch) ||
        (regional && flags % 2 === 1) || (ch === '\n' && previous === '\r'))) n++;
    flags = regional ? flags + 1 : 0;
    previous = ch;
  }
  return n;
}

export function recap(entries, period, today) {
  const start = new Date(today + 'T00:00:00Z');
  if (period === 'week') start.setUTCDate(start.getUTCDate() - 6);
  else if (period === 'month') start.setUTCDate(start.getUTCDate() - 29);
  else if (period === 'year') start.setUTCMonth(0, 1);
  else throw new Error('Invalid reflection period');
  const from = start.toISOString().slice(0, 10);
  const grouped = new Map();
  let count = 0, recent;
  for (const entry of entries) {
    if (entry.day < from || entry.day > today) continue;
    for (const id of new Set(entry.context?.moodIds || [entry.moodId])) {
      grouped.set(id, (grouped.get(id) || 0) + 1);
    }
    if (!recent || entry.day > recent.day) recent = entry;
    count++;
  }
  const feelings = Array.from(grouped, ([moodId, count]) => ({ moodId, count }))
    .sort((a, b) => b.count - a.count);
  return { count, from, to: today, feelings, reference: recent?.ref || '' };
}
