import { recap } from '../modules/journey/index.mjs';
import { localDay, shiftDay, indexDays, weekday } from './historyCalendar.mjs';

// Do not treat older, locked or paginated history as a brand new account.
export function firstJourneyEligible(entries, today = localDay(), lockedCount = 0, before = null) {
  return !before && !lockedCount && entries.every(entry => entry.day === today);
}

export function weekEnding(today) {
  return Array.from({ length: 7 }, (_, i) => {
    const day = shiftDay(today, i - 6);
    return { day, weekday: weekday(day) };
  });
}

// The dashboard and full Journey agree on calendar days, including multiple
// saved feelings on one day. Only the leading feeling represents a day icon.
export function dashboardSummary(entries, period, today) {
  const summary = recap(entries, period, today);
  const index = indexDays(entries);
  const days = weekEnding(today).map(day => ({
    ...day, moodId: index.get(day.day)?.moodId,
  }));
  return { count: summary.count, feelings: summary.feelings.slice(0, 3), days };
}

export function entryTime(createdAt) {
  if (!createdAt) return '';
  const stamp = new Date(createdAt);
  if (!Number.isFinite(stamp.getTime())) return '';
  const hour = stamp.getHours();
  return (hour % 12 || 12) + ':' + String(stamp.getMinutes()).padStart(2, '0') + (hour < 12 ? ' am' : ' pm');
}
