import { requireOptionalNativeModule } from 'expo';

const bridge = requireOptionalNativeModule?.('PromisesWidgets');
function publish(key, value) {
  try {
    bridge?.update(key, JSON.stringify(value));
  } catch {
    // A launcher failure must never block sign-out or audio controls.
  }
}

const clock = value => typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : '';
export function updateReminderWidget({ enabled, time, prayerTime } = {}) {
  publish('reminders', { daily: enabled ? clock(time) : '', prayer: clock(prayerTime) });
}
export function updateMusicWidget(track) {
  const title = typeof track?.title === 'string' ? track.title.replace(/\s+/g,' ').trim() : '';
  const privateFile = /[\\/]|^(?:file|content|https?):|\.(?:mp3|wav|aac|m4a|flac|ogg|opus)$/i.test(title);
  const safeTitle = privateFile ? '' : Array.from(title).slice(0,80).join('');
  publish('music', track ? { title: safeTitle || 'Worship music', playing: track.playing === true } : {});
}
export function clearHomeWidgets() {
  publish('clear', {});
}
export function widgetDestination(url) {
  return typeof url === 'string' ? /^ignitepromises:\/\/widget\/(player|reminders|prayer|check)$/.exec(url)?.[1] ?? null : null;
}
