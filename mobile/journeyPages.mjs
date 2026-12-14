import { recap } from '../modules/journey/index.mjs';

const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

export function journeyRequest(path, method, data) {
  if (path === '/api/me') return method === 'GET' || method === 'PUT';
  if (path === '/api/entries') return method === 'POST' || method === 'DELETE';
  if (method !== 'GET' || data !== undefined) return false;
  return /^\/api\/me\?(?:access=1|export=1(?:&before=\d{4}-\d{2}-\d{2})?|before=\d{4}-\d{2}-\d{2})$/.test(path);
}

export function visibleHistory(rows, pro, today) {
  const from = pro ? '' : recap([], 'month', today).from;
  return rows.filter(row => validDay(row.day) && row.day <= today && row.day >= from);
}

// Only follow the cursor issued by the API. A single extra page suffices for
// ordinary scrolling. Recaps may need more than one page to cover this year.
export async function journeyPages(rows, before, api, from = '', current = () => true) {
  const items = rows.slice();
  // Search all years follows a strictly decreasing server cursor. The
  // fourteen-page bound applies to recaps, whose maximum span is a year.
  const allYears = from === '0001-01-01';
  let count = 0;
  while (before && (!from || before > from)) {
    if (!current() || !validDay(before) || (!allYears && ++count > 14)) throw Error('Invalid history cursor');
    const page = await api('/api/me?before=' + before);
    if (!current() || !page?.sync || !page.adFree || !Array.isArray(page.history)) {
      throw Error('Cannot access older entries');
    }
    let previous = before;
    for (const row of page.history) {
      if (!validDay(row?.day) || row.day >= previous) throw Error('Invalid history day');
      items.push(row);
      previous = row.day;
    }
    if (page.nextBefore && (!page.history.length || page.nextBefore !== previous)) {
      throw Error('Invalid history cursor');
    }
    before = page.nextBefore || null;
    if (!from) break;
  }
  return { rows: items, nextBefore: before };
}
