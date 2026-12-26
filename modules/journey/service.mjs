import {validCountry} from './countries.mjs';
import { characterCount, journalLimit } from './limits.mjs';

// A guest's history lives in the caller. The authenticated API is passed in
// for a single operation and owns cancellation when that account changes.
const entriesPath = '/api/entries';
const profilePath = '/api/me';

// Missing fields belong to older profiles. Never infer a gender or a birth date.
export const profileGenders = Object.freeze({
  male: 'Male', female: 'Female', undisclosed: 'Prefer not to disclose'
});
export const validAge = age => Number.isInteger(age) && age >= 16 && age <= 120;
export const validGender = value => typeof value === 'string' && Object.hasOwn(profileGenders, value);
const validName = value => typeof value === 'string' && value.length <= 80 &&
  !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value);

export function memberDetails({name, age, gender, country}) {
  if (!validName(name) || !name.trim()) {
    return {field: 'name', error: 'Enter your first name using up to 80 characters.'};
  }
  const years = typeof age === 'string' && /^[1-9]\d{0,2}$/.test(age.trim()) ? Number(age) : age;
  if (!validAge(years)) return {field: 'age', error: 'Enter your age in whole years, from 16 to 120.'};
  if (!validGender(gender)) {
    return {field: 'gender', error: 'Choose an option, including “Prefer not to disclose”.'};
  }
  if (country!==undefined && !validCountry(country))
    return {field:'country',error:'Select a country or leave it blank.'};
  return {profile: {name: name.trim(), age: years, gender,...(country!==undefined?{country}:{})}};
}

export function mergeEntry(entries, entry) {
  const previous = entries.find(row => row.day === entry.day);
  const next = { ...entry, reflection: entry.reflection || previous?.reflection || '' };
  return [next, ...entries.filter(row => row.day !== next.day)]
    .sort((a, b) => b.day.localeCompare(a.day));
}

// The newest selection becomes the anchor for the reading. The earlier
// feelings still guide the prayer and count once each in a recap.
export function toggleFeeling(ids, id) {
  if (ids.includes(id)) return ids.filter(value => value !== id);
  return ids.length >= 4 ? ids : [id, ...ids];
}

export function feelingNames(entry, label) {
  const names = (entry.context?.moodIds || [entry.moodId]).map(label);
  return [...new Set([entry.context?.ownFeeling, ...names].filter(Boolean))].join(' · ');
}

export function filterJourney(entries, search, year, label) {
  const q = search.trim().toLocaleLowerCase();
  return entries.filter(e => (!year || e.day.slice(0, 4) === year) &&
    (!q || [e.ref, e.reflection, feelingNames(e,label), e.day, e.context?.prayer, e.context?.translation]
      .some(t => t?.toLocaleLowerCase().includes(q))));
}

export function snapshot(media, translation) {
  return {
    moodIds: media.moodIds || [media.id], ownFeeling: media.ownFeeling || '',
    translation, prayer: media.prayer.trim(), source: media.prayerSource,
    ...(media.scriptureEdition&&media.scriptureRevision?{scriptureEdition:media.scriptureEdition,scriptureRevision:media.scriptureRevision}:media.reopened&&media.savedScriptureEdition&&media.savedScriptureRevision?{scriptureEdition:media.savedScriptureEdition,scriptureRevision:media.savedScriptureRevision}:{})
  };
}

export async function saveEntry(entries, { moodId, day, ref, reflection, context }, api, revisions = false) {
  const data = { moodId, day, ref };
  if (api && revisions) {
    const old=entries.find(row=>row.day===day);
    if (old && !/^[a-f0-9]{64}$/.test(old.revision)) throw new Error('Missing entry revision');
    data.expectedRevision=old?.revision || 'new';
  }
  if (context) {
    const {moodIds, ownFeeling = '', translation, prayer, source, scriptureEdition, scriptureRevision} = context;
    data.context = {moodIds, ownFeeling:ownFeeling.trim(), translation, prayer:prayer.trim(), source,
      ...(scriptureEdition&&scriptureRevision?{scriptureEdition,scriptureRevision}:{})};
  }
  if (reflection?.trim()) {
    data.reflection = reflection.trim();
    if (data.reflection.length > 32000 || characterCount(data.reflection) > journalLimit(Boolean(api))) {
      throw new Error('This reflection is too long.');
    }
  }
  const entry = api ? await api(entriesPath, 'POST', data) : data;
  if ((api && revisions && !/^[a-f0-9]{64}$/.test(entry?.revision)) ||
      entry?.day !== day || entry.moodId !== moodId || entry.ref !== ref ||
      (data.reflection && entry.reflection !== data.reflection) ||
      (data.context && Object.entries(data.context).some(([key,value]) =>
        JSON.stringify(entry.context?.[key]) !== JSON.stringify(value)))) {
    throw new Error('Could not verify the saved entry.');
  }
  return mergeEntry(entries, entry);
}

export async function savePreferences(data, api) {
  const profile = {};
  for (const key of ['name', 'age', 'gender', 'goal', 'showScore', 'scene', 'tradition', 'translation', 'scriptureEdition', 'personalise', 'country']) {
    if (Object.hasOwn(data, key)) profile[key] = data[key];
  }
  if (api) {
    const response = await api(profilePath, 'PUT', { profile });
    if (!response?.profile || Object.keys(profile).some(key => response.profile[key] !== profile[key])) {
      throw new Error('Could not verify the saved settings.');
    }
  }
  return profile;
}

// The server merges a patch into the authenticated owner's profile. Re-read it
// before acknowledging to catch a stale response, a legacy server or a lost write.
export async function saveMemberProfile(details, api, current = () => true) {
  const {profile, error} = memberDetails(details);
  if (error) throw new Error(error);
  if (!api || !current()) throw new Error('Sign in to save your profile.');
  await savePreferences(profile, api);
  if (!current()) throw new Error('Your session changed.');
  const result = await api(profilePath, 'GET');
  if (!current() || result?.sync !== true ||
      Object.keys(profile).some(key => result.profile?.[key] !== profile[key])) {
    throw new Error('Could not verify the saved profile.');
  }
  return result.profile;
}

export async function clearEntries(api) {
  if (api && (await api(entriesPath, 'DELETE'))?.deleted !== true) {
    throw new Error('Could not verify the deletion.');
  }
  return [];
}

// Downloads are an explicit owner action. Never merge exported records into
// the active view, as it may be limited to the last 30 days.
export async function downloadJourney(api, stillCurrent = () => true, {includingTodayVotes=false}={}) {
  const history = [];
  let profile, before;
  do {
    if (!stillCurrent()) throw new Error('Your session changed');
    const page = await api('/api/me?export=1' + (before ? '&before=' + before : ''));
    if (!stillCurrent() || !page?.sync || !Array.isArray(page.history)) {
      throw new Error('Could not complete the export.');
    }
    profile ??= page.profile;
    for (const entry of page.history) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(entry?.day) ||
          (history.length && history.at(-1).day<=entry.day)) throw new Error('Invalid export page');
      const {revision,...row}=entry;
      history.push(row);
    }
    if (page.nextBefore && (!/^\d{4}-\d{2}-\d{2}$/.test(page.nextBefore) ||
        page.nextBefore !== page.history.at(-1)?.day || (before && page.nextBefore >= before))) {
      throw new Error('Invalid export page');
    }
    before = page.nextBefore;
  } while (before);
  if(!includingTodayVotes)return {profile,history};
  const todayVotes=[];let after=null;
  do {
    if(!stillCurrent())throw Error('Your session changed');
    const response=await api('/api/today?scope=votes'+(after?'&after='+after:''));
    if(!stillCurrent()||!Array.isArray(response?.votes))throw Error('Could not complete the export.');
    for(const v of response.votes){
      if(!v||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v.id)||!['up','down'].includes(v.direction)||(todayVotes.length&&todayVotes.at(-1).id>=v.id))throw Error('Invalid feedback export page');
      todayVotes.push({id:v.id,direction:v.direction});
    }
    if(response.next!==null&&(!response.next||response.next!==response.votes.at(-1)?.id||(after&&after>=response.next)))throw Error('Invalid feedback export page');
    after=response.next;
  }while(after);
  return {profile,history,todayVotes};
}
