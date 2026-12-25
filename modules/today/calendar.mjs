// A single publication clock, independent of device timezone or client clock.
export function londonDay(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const value=k=>parts.find(p=>p.type===k).value;
  return value('year')+'-'+value('month')+'-'+value('day');
}
export function validDay(value) {
  return typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value+'T12:00:00Z')) && new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;
}
export function shiftDay(day,offset) {
  if(!validDay(day)||!Number.isInteger(offset))throw Error('Invalid date');
  const date=new Date(day+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);
  return date.toISOString().slice(0,10);
}
export function friday(day) {
  const weekday=new Date(day+'T12:00:00Z').getUTCDay();
  return shiftDay(day,-((weekday+2)%7));
}
export function week(day) {
  const start=friday(day);
  return Array.from({length:7},(_,i)=>({day:shiftDay(start,i),locked:shiftDay(start,i)>day}));
}
export function chooseDaily(candidates,followed,hash) {
  if(!candidates.length)return null;
  const ordered=[...candidates].sort((a,b)=>Number(b.isDefault)-Number(a.isDefault)||a.id.localeCompare(b.id));
  const preferred=ordered.filter(c=>followed.has(c.contributorId));
  // Prefer followed contributors on 60% of eligible days; always preserve
  // the shared default if there is no eligible alternate.
  if (!preferred.length) return ordered[0];
  const discovery=ordered.filter(c=>!followed.has(c.contributorId));
  if(discovery.length && hash%10>=6)return discovery[0];
  return preferred[Math.floor(hash/10)%preferred.length];
}
