import { feelingNames, filterJourney, characterCount, journalLimit, recap, periods, recapPrompt, downloadJourney } from '../../modules/journey/index.mjs';

const dayLabel = day => new Date(day + 'T12:00:00').toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric'
});

export function journalUI({
  app, render, bar, icon, esc, button, api, notice, week, nav, match, iso,
  account, entries, setEntries, generateRecap
}) {
  let cursor, locked, period = 'week', summaryJob, search = '', year = '';
  const pro = () => account().adFree === true;
  const limit = () => journalLimit(pro());
  const reset = () => {
    cursor = locked = undefined;
    period = 'week';
    search = year = '';
    summaryJob?.abort();
    summaryJob = undefined;
  };
  const cleared = () => { reset(); cursor = null; locked = 0; };

  function settings() {
    return account().sync && !account().suspended
      ? button('journalExport', icon('download') + 'Export my full journey', 'line')
      : '';
  }

  async function exportJourney() {
    const owner = account(), el = app.querySelector('[data-act="journalExport"]');
    if (!el || !owner.sync || owner.suspended || !window.confirm(
      'Download your settings and all saved reflections, including older entries, as a JSON file on this device?'
    )) return;
    el.disabled = true;
    const current = () => account() === owner && el.isConnected;
    try {
      const payload = await downloadJourney(api, current);
      if (!current()) return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = 'Promises-' + iso() + '.json';
      try {
        document.body.append(link);
        link.click();
      } finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      if (current()) notice('Couldn’t download your journey. Please try again.');
    } finally {
      el.disabled = false;
    }
  }

  function validate(note) {
    const count = note.value.length > 32000 ? null : characterCount(note.value.trim());
    const invalid = count === null || count > limit();
    note.setAttribute('aria-invalid', String(invalid));
    app.querySelector('#journal-count').textContent = count === null ? 'Too long' : count.toLocaleString('en-GB') + ' / ' + limit().toLocaleString('en-GB');
    const warning = app.querySelector('#journal-warning');
    warning.textContent = invalid ? 'Shorten this reflection to save it.' : '';
    if (invalid) note.focus();
    return !invalid;
  }

  function reflect(media, saved) {
    const existing = saved?.reflection || '';
    const protectedNote = characterCount(existing) > limit();
    render('reflect', `${bar('Reflection', 'reading')}<h1>${protectedNote ? 'Your reflection.' : 'What stands out?'}</h1>
      <p>${esc(media.ref)} · ${esc(media.label)}</p>
      ${protectedNote
        ? `<p class="journal-text">${esc(existing)}</p><footer><p>Saved in full. You can edit longer reflections with Pro.</p>${button('reading', 'Back to your Promise')}</footer>`
        : `<div class="writing">
            <textarea id="reflection" aria-label="Reflection" aria-describedby="journal-count journal-warning"
              autocomplete="off" autocorrect="off" spellcheck="false" rows="7" placeholder="Today I noticed…"></textarea>
            <span id="journal-count"></span>
          </div>
          <p id="journal-warning" role="status"></p>
          <footer>${button('save', account().sync ? 'Save to Journey' : 'Keep for this session')}</footer>`}`);
    // Return through the existing reading action so the same passage and
    // draft state survive a cancelled back gesture.
    const back = app.querySelector('[data-act="reading"]');
    const note = app.querySelector('#reflection');
    if (!note) return;
    note.value = existing;
    const original = note.value;
    back.addEventListener('click', event => {
      if(note.readOnly)return;
      if (note.value !== original && !window.confirm('Leave without saving your changes?')) {
        event.stopPropagation();
      }
    });
    const update = () => {
      const valid = validate(note);
      app.querySelector('[data-act="save"]').disabled = !valid || !note.value.trim();
    };
    note.addEventListener('input', update);
    update();
  }

  const label = id => match(id)?.label;
  function entryRows(rows) {
    return rows.map(entry => {
      const mood = match(entry.moodId);
      if (!mood) return '';
      return button('read', `<span><b>${esc(feelingNames(entry, label))}</b><em>${esc(entry.ref)}${entry.reflection ? ' · Reflection' : ''}</em></span>
        <span>${esc(dayLabel(entry.day))}</span>${icon('next')}`, 'line entry', entry.day);
    }).join('');
  }

  function filterHistory() {
    const rows = filterJourney(entries(), search, year, label);
    const list = app.querySelector('[data-journal-list]');
    list.innerHTML = entryRows(rows) || '<p>No matching entries here.</p>'+button('journalClearFilter','Clear filters','secondary');
    app.querySelector('[data-journal-count]').textContent = rows.length + (rows.length === 1 ? ' entry' : ' entries');
  }

  function home() {
    summaryJob?.abort();
    const member = account();
    if (cursor === undefined) cursor = member.nextBefore || null;
    if (locked === undefined) locked = member.lockedCount || 0;
    if (!pro()) {
      search = year = '';
      const from = recap([], 'month', iso()).from;
      const current = entries().filter(row => row.day >= from);
      if (current.length < entries().length) {
        locked += entries().length - current.length;
        setEntries(current);
      }
    }
    const rows = entries();
    const years = [...new Set(rows.map(e => e.day.slice(0, 4)))];
    const older = !pro() && member.sync && locked > 0;
    render('journey', `${nav('journey')}<div class="browser-content"><header class="browser-heading"><h1>Your days.</h1></header>
      <div class="browser-journey"><section class="browser-panel" aria-label="Saved Promises">
      ${pro() && rows.length ? button('journalRecap', icon('journey') + 'Your reflection recap' + icon('next'), 'line journal-recap-link', period) : ''}
      ${rows.length
        ? `<h2>Saved Promises</h2>
          ${pro() ? `<div class="journal-search">
              <input id="journal-search" type="search" autocomplete="off" aria-label="Search reflections, feelings, prayers and passages" placeholder="Search your journey" value="${esc(search)}">
              <select id="journal-year" aria-label="Filter by year"><option value="">All years</option>
                ${years.map(y => `<option${year === y ? ' selected' : ''}>${esc(y)}</option>`).join('')}
              </select>
            </div>
            <div class="between journal-hint"><span data-journal-count role="status"></span>
              ${cursor ? button('journalAll', 'Search all years', 'inline') : ''}</div>`
          : member.sync ? '<p class="journal-hint">Last 30 days</p>' : ''}
          <div data-journal-list>${pro() ? '' : entryRows(rows)}</div>
          ${pro() && cursor ? button('journalMore', 'Load older entries', 'secondary') : ''}`
        : `<p>${older ? 'No entries in the last 30 days.' : 'Save a Promise to see it here.'}</p>${button('check', 'Check in')}`}
      ${older ? `<section class="journal-panel"><h2>${locked} older ${locked === 1 ? 'entry' : 'entries'} saved</h2>
        <p>Pro opens your full history. You can always export or delete it in You.</p>
        ${button('subscription', 'Explore Pro', 'secondary')}</section>` : ''}
      </section><aside class="browser-panel" aria-label="Weekly rhythm">${week()}</aside></div></div>`);
    if (pro() && rows.length) {
      app.querySelector('#journal-search').addEventListener('input', event => {
        search = event.target.value;
        filterHistory();
      });
      app.querySelector('#journal-year').addEventListener('change', event => {
        year = event.target.value;
        filterHistory();
      });
      filterHistory();
    }
  }

  // Keep pagination scoped to the current identity, screen and server plan.
  // A wider date range may need more than one page. Fetch that only on demand.
  async function extend(el, until) {
    const owner = account();
    const current = () => owner === account() && el.isConnected;
    if (!current() || !pro()) return false;
    if (!cursor || !owner.sync || (until && cursor <= until)) return true;
    el.disabled = true;
    el.setAttribute('aria-busy', 'true');
    try {
      const start = cursor;
      let before = cursor, added = [];
      do {
        const page = await api('/api/me?before=' + before);
        if (!current() || cursor !== start) return false;
        if (!page.sync || !Array.isArray(page.history) || page.adFree !== true) {
          throw new Error('Can’t confirm access');
        }
        added.push(...page.history);
        if (page.nextBefore && (!/^\d{4}-\d{2}-\d{2}$/.test(page.nextBefore) ||
            page.nextBefore >= before || page.nextBefore !== page.history.at(-1)?.day)) {
          throw new Error('Invalid cursor');
        }
        before = page.nextBefore;
      } while (until && before && before > until);
      if (!current() || cursor !== start) return false;
      cursor = before;
      setEntries([...entries(), ...added]);
      return true;
    } catch {
      if (current()) notice('Couldn’t load older entries. Please try again.');
      return false;
    } finally {
      el.disabled = false;
      el.removeAttribute('aria-busy');
    }
  }

  async function loadOlder(all) {
    const target = app.querySelector(all ? '[data-act="journalAll"]' : '[data-act="journalMore"]');
    const offset = app.querySelectorAll('[data-journal-list] button').length;
    if (!target || !(await extend(target, all ? '0001-01-01' : null))) return;
    home();
    const to = all ? null : app.querySelectorAll('[data-journal-list] button')[offset];
    (to || app.querySelector('#journal-search'))?.focus();
  }

  async function review(value) {
    if (!Object.hasOwn(periods, value) || !pro()) return;
    const trigger = app.querySelector('[data-act="journalRecap"][data-value="' + value + '"]');
    const today = iso(), { from } = recap([], value, today);
    const changingPeriod = app.dataset.screen === 'journal-review';
    if (!trigger || !(await extend(trigger, from)) || !pro() || !trigger.isConnected) return;
    summaryJob?.abort();
    period = value;
    const result = recap(entries(), period, today);
    const { count, feelings, reference, to } = result;
    render('journal-review', `${bar('Journey', 'journey')}<h1>Your time with God.</h1>
      <div class="seg journal-periods" role="group" aria-label="Recap period">
        ${Object.entries(periods).map(([key, title]) => button('journalRecap', title, 'plain', key, 'aria-pressed="' + (period === key) + '"')).join('')}
      </div>
      <p class="journal-hint">${esc(dayLabel(from))} – ${esc(dayLabel(to))}</p>
      ${count ? `<h2>${count === 1 ? 'One day of reflection' : count + ' days of reflection'}</h2>
        <ul class="journal-feelings">${feelings.map(({ moodId, count: amount }) =>
          `<li><span>${esc(match(moodId)?.label || 'Other')}</span><meter aria-hidden="true" value="${amount}" max="${count}"></meter><b>${amount}</b></li>`).join('')}</ul>
        <section class="journal-panel">
          <small>Pause and reflect</small><p>${esc(recapPrompt(result,label))}</p>${count>1&&reference?`<p class="journal-hint">Latest reading · ${esc(reference)}</p>`:''}
          ${generateRecap ? `<div data-recap-result role="status"></div>${button('journalSummary', 'Reflect with on-device AI', 'secondary')}` : ''}
        </section>`
        : '<p>No check-ins in this period yet.</p>'}
      ${button('journey', 'Back to Journey', 'link')}`);
    if (changingPeriod) app.querySelector('[aria-pressed="true"]')?.focus();
  }

  async function summarise() {
    const el = app.querySelector('[data-act="journalSummary"]'), owner = account();
    if (!pro() || !el || !generateRecap) return;
    const result = app.querySelector('[data-recap-result]');
    const job = summaryJob = new AbortController();
    const timer = setTimeout(() => job.abort(), 30000);
    el.disabled = true;
    result.textContent = 'Reflecting on your check-ins…';
    const { feelings } = recap(entries(), period, iso());
    const counts = Object.fromEntries(feelings.map(item => [item.moodId, item.count]));
    let text;
    try {
      text = await generateRecap({ counts, signal: job.signal });
    } catch { /* Keep the original totals available. */ }
    finally { clearTimeout(timer); }
    if (summaryJob !== job || owner !== account() || !el.isConnected || !pro()) return;
    if (text?.trim() && !job.signal.aborted) {
      result.textContent = text.trim();
      el.remove();
    } else {
      result.textContent = 'On-device AI is unavailable. Your check-in totals are still here.';
      el.disabled = false;
    }
  }

  return {
    home, reflect, validate, settings, reset, cleared,
    saved(){search=year='';},
    returnToReview(){
      home();
      if(pro())return review(period);
    },
    actions: {
      journalClearFilter:()=>{
        search=year='';
        const field=app.querySelector('#journal-search');
        field.value=app.querySelector('#journal-year').value='';
        filterHistory();field.focus();
      },
      journalMore: () => loadOlder(false), journalAll: () => loadOlder(true),
      journalRecap: review, journalExport: exportJourney, journalSummary: summarise
    }
  };
}
