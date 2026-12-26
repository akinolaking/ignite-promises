import manifest from './packs/manifest.mjs';

export const bookCodes=Object.freeze('GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' '));
const CC='https://creativecommons.org/licenses/by-sa/4.0/';
export const editions=Object.freeze({
  BSB:Object.freeze({id:'BSB',name:manifest.BSB.name,kind:'Balanced',revision:manifest.BSB.revision,offline:true,attribution:'Berean Standard Bible · Public domain · BSB Publishing, LLC · https://berean.bible/terms.htm'}),
  WEB:Object.freeze({id:'WEB',name:'World English Bible Updated',kind:'Formal',revision:'Original Promises WEB Updated bundle',offline:true,attribution:'World English Bible Updated · Public domain · https://ebible.org/webu/'}),
  LSV:Object.freeze({id:'LSV',name:manifest.LSV.name,kind:'Literal',revision:manifest.LSV.revision,offline:true,attribution:'Literal Standard Version · © 2020 Covenant Press · CC BY-SA 4.0 · https://www.lsvbible.com/ · '+CC}),
  FBV:Object.freeze({id:'FBV',name:manifest.FBV.name,kind:'Meaning-focused',revision:manifest.FBV.revision,offline:true,attribution:'Free Bible Version · © 2018 Dr. Jonathan Gallagher · CC BY-SA 4.0 · https://www.freebibleversion.org/ · '+CC})
});
export const defaultEdition='BSB';

export const bibleLicenseRows=Object.freeze([
  {heading:'Offline Bible translations'},
  ...Object.values(editions).flatMap(e=>[{heading:e.name+' ('+e.id+')'},e.attribution,e.revision,...(manifest[e.id]?[manifest[e.id].rights]:[])]),
  'The LSV and FBV text is available under Creative Commons Attribution-ShareAlike 4.0. Presentation markup and footnotes were removed and whitespace normalised when preparing the offline files. The Scripture text itself has not been rewritten. The same licence applies to these translations as bundled here.',
  {heading:'Today devotionals'},
  'American Standard Version (ASV), 1901 · Public domain. Devotionals retain their published translation.',
  {heading:'Online Bible'},
  'New King James Version (NKJV) · Copyright © 1982 by Thomas Nelson. Only displayed when the app has verified publisher permission and online access through YouVersion. No NKJV text is included in the offline library. Required publisher attribution is shown with the online passage.'
]);
