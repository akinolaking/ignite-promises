import { bad } from '../../shared/errors.mjs';

export function preferences(profile) {
  const valid = {
    name: v => typeof v === 'string' && v.length <= 80,
    scene: v => ['blue', 'night', 'green', 'purple'].includes(v),
    tradition: v => typeof v === 'string' && v.length <= 80,
    goal: v => Number.isInteger(v) && v >= 1 && v <= 7,
    showScore: v => typeof v === 'boolean'
  };
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) ||
      Object.entries(profile).some(([k, v]) => !Object.hasOwn(valid, k) || !valid[k](v))) bad('Invalid preferences');
  return profile;
}

export function confirmedEntry(body, moods) {
  const { moodId, day, ref, reflection = '' } = body;
  const choice = moods.find(m => m.id === moodId && m.ref === ref);
  if (!choice || choice.ref !== ref) bad('Choose a valid feeling and reference');
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
      !Number.isFinite(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day ||
      day.slice(0, 4) === '0000') bad('Invalid local date');
  if (typeof reflection !== 'string' || reflection.length > 2000) bad('Invalid reflection');
  return { moodId, day, ref, reflection: reflection.trim() };
}

export function journeyService({ store, hasDatabase, readings }) {
  return {
    async get({ userId, ...access }, accessOnly) {
      // Entitlement checks need neither a copy of the journal nor database access.
      if (accessOnly) return access;
      if (!hasDatabase()) return { ...access, sync: false, profile: {}, history: [] };
      const { profile, history } = await store.load(userId);
      return { ...access, sync: true, profile, history };
    },
    update(userId, profile) {
      return store.update(userId, preferences(profile));
    },
    save(userId, body) {
      return store.save(userId, confirmedEntry(body, readings));
    },
    async clear(userId) {
      await store.clear(userId);
      return { deleted: true };
    }
  };
}
