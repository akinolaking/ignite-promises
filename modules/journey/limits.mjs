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

// Day strings are calendar dates. UTC arithmetic keeps the member's date
// stable across daylight-saving changes without converting it to an instant.
export const periods = Object.freeze({
  week:'7 days', month:'30 days', year:'This year',
  previousWeek:'Last week', previousMonth:'Prior 30 days', previousYear:'Last year'
});
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value+'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === value;
}
export function recap(entries, period, today) {
  if (!Object.hasOwn(periods,period) || !validDate(today)) throw new Error('Invalid reflection period');
  const end = new Date(today + 'T00:00:00Z');
  if (period === 'previousWeek') end.setUTCDate(end.getUTCDate() - (end.getUTCDay() || 7));
  if (period === 'previousMonth') end.setUTCDate(end.getUTCDate() - 30);
  if (period === 'previousYear') end.setUTCMonth(0,0);
  const start = new Date(end);
  if (period === 'week' || period === 'previousWeek') start.setUTCDate(start.getUTCDate()-6);
  else if (period === 'month' || period === 'previousMonth') start.setUTCDate(start.getUTCDate()-29);
  else start.setUTCMonth(0,1);
  const from = start.toISOString().slice(0,10), to = end.toISOString().slice(0,10);
  const grouped = new Map(), days = new Set();
  let recent;
  for (const entry of entries) {
    if (!entry || entry.day < from || entry.day > to || !validDate(entry.day) || days.has(entry.day)) continue;
    days.add(entry.day);
    const selected = Array.isArray(entry.context?.moodIds) ? entry.context.moodIds : [];
    for (const id of new Set([entry.moodId,...selected])) {
      if (typeof id === 'string' && id) grouped.set(id,(grouped.get(id) || 0)+1);
    }
    if (!recent || entry.day > recent.day) recent = entry;
  }
  const feelings = Array.from(grouped, ([moodId, count]) => ({ moodId, count }))
    .sort((a,b)=>b.count-a.count);
  return {count:days.size, from, to, feelings, reference:recent?.ref || ''};
}

// Useful offline on both platforms. Only use confirmed labels and counts.
// This intentionally makes no prediction about wellbeing or causes.
export function recapPrompt({feelings,count,reference},label) {
  if (!count) return 'No check-ins in this period.';
  if (count===1 || !feelings.length) return 'As you return to '+reference+', what would you like to bring to God?';
  const [first,second] = feelings;
  const name = id => (label(id) || 'another feeling').toLowerCase();
  const noted = 'You recorded feeling '+name(first.moodId)+' on '+first.count+(first.count===1?' day.':' days.');
  return noted+' '+(second
    ? 'What stands out about the moments you felt '+name(first.moodId)+' or '+name(second.moodId)+'?'
    : 'What would you like to carry into prayer as you look back?');
}
