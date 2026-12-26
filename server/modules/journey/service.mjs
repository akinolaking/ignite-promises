import { bad, Problem } from '../../shared/errors.mjs';

export function preferences(profile,validCountry=value=>value===null) {
  const shortText = v => typeof v === 'string' && v.length <= 80 &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v);
  const valid = {
    // Older settings clients can still clear a display name. Saving new
    // identity details alongside a name requires a nonblank first name.
    name: v => shortText(v) && !/[\u0080-\u009f]/.test(v) &&
      (v.trim().length > 0 || !('age' in profile || 'gender' in profile)),
    age: v => Number.isInteger(v) && v >= 16 && v <= 120,
    gender: v => ['male', 'female', 'undisclosed'].includes(v),
    country:validCountry,
    scene: v => ['blue', 'night', 'green', 'purple'].includes(v),
    tradition: shortText,
    scriptureEdition: v => ['BSB','WEB','LSV','FBV'].includes(v),
    translation: v => ['KJV', 'NKJV', 'AMP', 'TPT', 'NIV'].includes(v),
    goal: v => Number.isInteger(v) && v >= 1 && v <= 7,
    personalise: v => typeof v === 'boolean',
    showScore: v => typeof v === 'boolean'
  };
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
      Object.entries(profile).some(([k, v]) => !Object.hasOwn(valid, k) || !valid[k](v))) bad('Invalid preferences');
  return profile;
}

const validDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  day.slice(0, 4) !== '0000' && Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;

// The user may choose their local time zone, but never the current date.
export function historyWindow(timeZone = 'UTC', now = new Date()) {
  if (typeof timeZone !== 'string' || timeZone.length > 80 || !/^[A-Za-z][A-Za-z0-9_+/-]*$/.test(timeZone)) {
    bad('Invalid time zone');
  }
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(now);
  } catch { bad('Invalid time zone'); }
  const today = ['year', 'month', 'day'].map(k => parts.find(p => p.type === k).value).join('-');
  const first = new Date(today + 'T00:00:00Z');
  first.setUTCDate(first.getUTCDate() - 29);
  return { today, first: first.toISOString().slice(0, 10) };
}

// Save the confirmed snapshot only. No transcript, raw check-in or prompts.
function confirmedContext(value, moodId, moods) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(k => !['moodIds','ownFeeling','translation','prayer','source','scriptureEdition','scriptureRevision'].includes(k))) bad('Invalid reading details');
  const { moodIds, ownFeeling = '', translation, prayer, source, scriptureEdition, scriptureRevision } = value;
  if (!Array.isArray(moodIds) || moodIds.length < 1 || moodIds.length > 4 ||
      moodIds[0] !== moodId || new Set(moodIds).size !== moodIds.length ||
      moodIds.some(id => !moods.some(m => m.id === id))) bad('Choose up to four feelings');
  if (typeof ownFeeling !== 'string' || ownFeeling.length > 60 ||
      /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(ownFeeling)) bad('Invalid feeling');
  if (!['KJV','NKJV','AMP','TPT','NIV'].includes(translation) ||
      !['Guided prayer','On-device AI draft','Your own words'].includes(source) ||
      typeof prayer !== 'string' || !prayer.trim() || prayer.length > 700 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(prayer)) bad('Invalid reading details');
  if((scriptureEdition!==undefined||scriptureRevision!==undefined)&&(!['BSB','WEB','LSV','FBV'].includes(scriptureEdition)||scriptureRevision!==(scriptureEdition==='WEB'?'Original Promises WEB Updated bundle':'eBible source dated 2026-12-25')))bad('Invalid Scripture edition revision');
  return { moodIds, ownFeeling: ownFeeling.trim(), translation, prayer: prayer.trim(), source,
    ...(scriptureEdition?{scriptureEdition,scriptureRevision}:{}) };
}

export function confirmedEntry(body, moods, limit = 2000, count = text => text.length) {
  const { moodId, day, ref, reflection = '' } = body;
  const choice = moods.find(m => m.id === moodId && m.ref === ref);
  if (!choice || choice.ref !== ref) bad('Choose a valid feeling and reference');
  if (!validDay(day)) bad('Invalid local date');
  // Bound pathological combining sequences independently of visible length.
  if (typeof reflection !== 'string' || reflection.length > 32000 ||
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(reflection)) {
    bad('Invalid reflection');
  }
  const clean = reflection.trim();
  if (count(clean) > limit) bad('Reflections can have up to ' + limit + ' characters.');
  const entry = { moodId, day, ref, reflection: clean };
  if (Object.hasOwn(body, 'expectedRevision')) {
    if(typeof body.expectedRevision!=='string'||!/^(?:new|[a-f0-9]{64})$/.test(body.expectedRevision))bad('Invalid entry revision');
    entry.expectedRevision=body.expectedRevision;
  }
  if (Object.hasOwn(body, 'context')) entry.context = confirmedContext(body.context, moodId, moods);
  return entry;
}

export function journeyService({ store, hasDatabase, readings, journalLimit, characterCount, validCountry, profileCountry=false }) {
  return {
    async get({ userId, ...access }, { accessOnly, exporting, before, timeZone }) {
      if (accessOnly) return access;
      if (before !== null && !validDay(before)) bad('Invalid history cursor');
      const { first, today } = historyWindow(timeZone);
      const view = { ...access, journalLimit: journalLimit(access.adFree),...(profileCountry?{profileCountry:true}:{}) };
      if (!hasDatabase()) return { ...view, sync: false, profile: {}, history: [], nextBefore: null, lockedCount: 0 };
      const limited = !exporting && access.adFree !== true;
      const data = await store.load(userId, {
        first: limited ? first : '0001-01-01', last: exporting ? '9999-12-31' : today,
        before, limited
      });
      return { ...view, sync: true, entryRevisions: true, ...data };
    },
    identityProfile:userId=>store.identityProfile(userId),
    update(userId, profile) {
      return store.update(userId, preferences(profile,validCountry));
    },
    async save({ userId, adFree }, body, timeZone) {
      const entry = confirmedEntry(body, readings, journalLimit(adFree), characterCount);
      const { first, today } = historyWindow(timeZone);
      if (entry.day > today) bad('Choose a date no later than today.');
      if (adFree !== true && entry.day < first) {
        throw new Problem(403, 'This reflection is outside the last 30 days.', 'history_locked');
      }
      const saved = await store.save(userId, entry, adFree === true, characterCount);
      if (saved?.conflict) throw new Problem(409, 'This day changed on another device.', 'entry_changed');
      if (!saved) throw new Problem(409, 'This reflection is protected. Reload your journey.', 'reflection_locked');
      return saved;
    },
    async clear(userId) {
      await store.clear(userId);
      return { deleted: true };
    }
  };
}
