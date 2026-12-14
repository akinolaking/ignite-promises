// Reader links only. Never relabel the in-app WEB passage as another edition.
const bibles = Object.freeze({KJV:1,NKJV:114,AMP:1588,TPT:1849,NIV:111});
export const translations = Object.freeze(Object.keys(bibles));
const tpt = new Set('PSA PRO SNG MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' '));
export function readerUrl(reading, edition) {
  const {chapter,ref} = reading ?? {};
  const verse = /:(\d{1,3})$/.exec(ref)?.[1];
  if (!translations.includes(edition) || !/^[A-Z0-9]{3}\.\d{1,3}$/.test(chapter) || !verse) return null;
  if (edition === 'TPT' && !tpt.has(chapter.split('.')[0])) return null;
  return 'https://www.bible.com/bible/'+bibles[edition]+'/'+chapter+'.'+verse+'.'+edition;
}
