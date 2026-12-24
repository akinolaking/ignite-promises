// A saved day is the member's local calendar date. Do all arithmetic on its
// numeric date parts in UTC to avoid converting a midnight across time zones.
const asDate = day => new Date(day + 'T00:00:00Z');
const dateId = date => date.toISOString().slice(0, 10);
const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];

export function localDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth()+1, date.getDate()].map(v=>String(v).padStart(2,'0')).join('-');
}

export function validDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return false;
  const d = asDate(value);
  return Number.isFinite(d.getTime()) && dateId(d) === value;
}

export function shiftDay(day, count) {
  const d = asDate(day);
  d.setUTCDate(d.getUTCDate()+count);
  return dateId(d);
}

export function monthName(day) { return months[Number(day.slice(5,7))-1]; }
export function weekday(day) { return weekdays[asDate(day).getUTCDay()]; }
export function dayLabel(day) { return weekday(day)+', '+Number(day.slice(8))+' '+monthName(day); }

export function daysInMonth(day) {
  const d = asDate(day.slice(0,7)+'-01');
  d.setUTCMonth(d.getUTCMonth()+1, 0);
  return d.getUTCDate();
}

export function moveWindow(day, scale, direction) {
  if (scale==='week') return shiftDay(day, 7*direction);
  const d = asDate(day);
  const dayOfMonth = d.getUTCDate();
  // Move to the first, then clamp 31st / leap day in the destination month.
  d.setUTCMonth(d.getUTCMonth() + (scale==='year'?12:1)*direction, 1);
  d.setUTCDate(Math.min(dayOfMonth, daysInMonth(dateId(d))));
  return dateId(d);
}

export function bounds(day, scale) {
  if (scale==='year') return {from:day.slice(0,4)+'-01-01',to:day.slice(0,4)+'-12-31'};
  if (scale==='month') return {from:day.slice(0,7)+'-01',to:day.slice(0,7)+'-'+daysInMonth(day)};
  return {from:shiftDay(day,-6),to:day};
}

export function caption(day, scale) {
  const {from,to} = bounds(day,scale);
  if (scale==='year') return day.slice(0,4);
  if (scale==='month') return monthName(day)+' '+day.slice(0,4);
  const yearChange=from.slice(0,4)!==to.slice(0,4);
  const monthChange=from.slice(0,7)!==to.slice(0,7);
  return Number(from.slice(8)) + (monthChange?' '+monthName(from):'') +
    (yearChange?' '+from.slice(0,4):'') + ' – ' + Number(to.slice(8)) + ' '+monthName(to)+
    (yearChange?' '+to.slice(0,4):'');
}

export function monthRows(day) {
  const start = day.slice(0,7)+'-01';
  const padding = (asDate(start).getUTCDay()+6)%7;
  const length = daysInMonth(start);
  const cells = Array.from({length:7*Math.ceil((padding+length)/7)},(_,idx)=>{
    const offset=idx-padding;
    return offset>=0&&offset<length?shiftDay(start,offset):null;
  });
  const weeks=[];
  for(let i=0;i<cells.length;i+=7) weeks.push(cells.slice(i,i+7));
  return weeks;
}

export function indexDays(entries) {
  const index = new Map();
  for(const entry of entries) {
    if (validDay(entry?.day) && !index.has(entry.day)) index.set(entry.day,entry);
  }
  return index;
}

export function dateStatus(day,today,pro,before) {
  if (day>today) return 'future';
  if (!pro && day<shiftDay(today,-29)) return 'locked';
  if (pro && before && day<before) return 'unloaded';
  return 'available';
}
