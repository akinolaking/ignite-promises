/* ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
 */

const icons = {
  ArrowUpRight: <><path d="M7 7h10v10"/><path d="M7 17 17 7"/></>,
  ArrowDown: <><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></>,
  ArrowUp: <><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></>,
  ArrowRight: <><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></>,
  ChevronRight: <><path d="m9 18 6-6-6-6"/></>,
  ChevronDown: <><path d="m6 9 6 6 6-6"/></>,
  Pencil: <><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></>,
  UserRound: <><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 0 0-16 0"/></>,
  Headphones: <><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/></>,
  Play: <><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/></>,
  SkipForward: <><path d="M21 4v16"/><path d="M6.029 4.285A2 2 0 0 0 3 6v12a2 2 0 0 0 3.029 1.715l9.997-5.998a2 2 0 0 0 .003-3.432z"/></>,
  SkipBack: <><path d="M17.971 4.285A2 2 0 0 1 21 6v12a2 2 0 0 1-3.029 1.715l-9.997-5.998a2 2 0 0 1-.003-3.432z"/><path d="M3 20V4"/></>,
  Radio: <><path d="M16.247 7.761a6 6 0 0 1 0 8.478"/><path d="M19.075 4.933a10 10 0 0 1 0 14.134"/><path d="M4.925 19.067a10 10 0 0 1 0-14.134"/><path d="M7.753 16.239a6 6 0 0 1 0-8.478"/><circle cx="12" cy="12" r="2"/></>,
  BookOpen: <><path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/></>,
  BookHeart: <><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20"/><path d="M8.62 9.8A2.25 2.25 0 1 1 12 6.836a2.25 2.25 0 1 1 3.38 2.966l-2.626 2.856a.998.998 0 0 1-1.507 0z"/></>,
  NotebookPen: <><path d="M13.4 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7.4"/><path d="M2 6h4"/><path d="M2 10h4"/><path d="M2 14h4"/><path d="M2 18h4"/><path d="M21.378 5.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/></>,
  House: <><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></>,
  Heart: <><path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/></>,
  ListMusic: <><path d="M16 5H3"/><path d="M11 12H3"/><path d="M11 19H3"/><path d="M21 16V5"/><circle cx="18" cy="16" r="3"/></>,
  Bookmark: <><path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/></>,
  Plus: <><path d="M5 12h14"/><path d="M12 5v14"/></>,
  LockKeyhole: <><circle cx="12" cy="16" r="1"/><rect x="3" y="10" width="18" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3"/></>,
};

export type SymbolName = keyof typeof icons;

export function Mark({name}:{name: SymbolName}) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="1em" height="1em"
    fill={['Play','SkipForward','SkipBack'].includes(name)?'currentColor':'none'}
    stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
    {icons[name]}
  </svg>;
}

export const reflections = [
  {
    label: "Worried",
    verse: "God is our refuge and strength, a very present help in trouble.",
    ref: "Psalm 46:1",
    prayer: "Heavenly Father, you know what is weighing on my mind. Help me take this day one step at a time. Be my refuge today. Amen.",
    face: <svg aria-hidden="true" viewBox="-23 -23 46 46"><circle cx="0" cy="0" r="23" fill="#F0F1FF" stroke="none" strokeWidth="1.5"/><circle cx="0" cy="0" r="15.5" fill="none" stroke="#343DD2" strokeWidth="1.65"/><path d="M-9 -6l5 -2 M4 -8l5 2" fill="none" stroke="#343DD2" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/><circle cx="-6" cy="-2" r="1.45" fill="#343DD2" stroke="none" strokeWidth="1.5"/><circle cx="6" cy="-2" r="1.45" fill="#343DD2" stroke="none" strokeWidth="1.5"/><path d="M-5 7q5 -5 10 0" fill="none" stroke="#343DD2" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    label: "Sad",
    verse: "He heals the broken in heart, and binds up their wounds.",
    ref: "Psalm 147:3",
    prayer: "Jesus, stay with me in this sadness. I don’t have to hide it from you or rush to feel better. Amen.",
    face: <svg aria-hidden="true" viewBox="-23 -23 46 46"><circle cx="0" cy="0" r="23" fill="#F0F1FF" stroke="none" strokeWidth="1.5"/><circle cx="0" cy="0" r="15.5" fill="none" stroke="#343DD2" strokeWidth="1.65"/><path d="M-8 -5l4 -2 M4 -7l4 2" fill="none" stroke="#343DD2" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/><circle cx="-6" cy="-2" r="1.45" fill="#343DD2" stroke="none" strokeWidth="1.5"/><circle cx="6" cy="-2" r="1.45" fill="#343DD2" stroke="none" strokeWidth="1.5"/><path d="M-5 7q5 -7 10 0" fill="none" stroke="#343DD2" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    label: "Tired",
    verse: "Come to me, all you who labor and are heavily burdened, and I will give you rest.",
    ref: "Matthew 11:28",
    prayer: "I am tired, Lord. Help me put down what can wait and receive your rest. Amen.",
    face: <svg aria-hidden="true" viewBox="-23 -23 46 46"><circle cx="0" cy="0" r="23" fill="#F0F1FF" stroke="none" strokeWidth="1.5"/><circle cx="0" cy="0" r="15.5" fill="none" stroke="#343DD2" strokeWidth="1.65"/><path d="M-9 -2q3 3 6 0 M3 -2q3 3 6 0" fill="none" stroke="#343DD2" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><path d="M-4 6h8" fill="none" stroke="#343DD2" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    label: "Peaceful",
    verse: "You will keep whoever’s mind is steadfast in perfect peace, because he trusts in you.",
    ref: "Isaiah 26:3",
    prayer: "Jesus, thank you for this moment of stillness. Let your peace shape the way I speak and listen. Amen.",
    face: <svg aria-hidden="true" viewBox="-23 -23 46 46"><circle cx="0" cy="0" r="23" fill="#F0F1FF" stroke="none" strokeWidth="1.5"/><circle cx="0" cy="0" r="15.5" fill="none" stroke="#343DD2" strokeWidth="1.65"/><path d="M-9 -2q3 4 6 0 M3 -2q3 4 6 0" fill="none" stroke="#343DD2" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><path d="M-5 5q5 5 10 0" fill="none" stroke="#343DD2" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
  {
    label: "Grateful",
    verse: "Give thanks to Yahweh, for he is good, for his loving kindness endures forever.",
    ref: "Psalm 107:1",
    prayer: "Lord, thank you for the kindness I noticed today. Help me pass it on to someone else. Amen.",
    face: <svg aria-hidden="true" viewBox="-23 -23 46 46"><circle cx="0" cy="0" r="23" fill="#F0F1FF" stroke="none" strokeWidth="1.5"/><circle cx="0" cy="0" r="15.5" fill="none" stroke="#343DD2" strokeWidth="1.65"/><path d="M-9 -2q3 -5 6 0 M3 -2q3 -5 6 0" fill="none" stroke="#343DD2" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"/><path d="M-6 4q6 10 12 0" fill="none" stroke="#343DD2" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"/></svg>,
  },
];

export function PlayerArt(){
  return <svg aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 402 330" preserveAspectRatio="xMidYMid slice"><g transform="scale(1.1229050279329609 2.0625)"><defs><linearGradient id="air" x1="0" x2="0" y1="0" y2="1"><stop stopColor="#333C91"/><stop offset=".56" stopColor="#D998A8"/><stop offset=".76" stopColor="#FFD6AD"/><stop offset="1" stopColor="#9677A3"/></linearGradient><clipPath id="d"><rect width="358" height="160" rx="23"/></clipPath></defs><g clipPath="url(#d)"><rect width="358" height="160" fill="url(#air)"/><circle cx="264" cy="82" r="41" fill="#FFE5BE" opacity=".17"/><circle cx="264" cy="82" r="29" fill="#FFF3D1"/><path d="M0 71L67 94L140 79L207 99L244 96L265 108L319 88L358 68V115H0Z" fill="#866797"/><path d="M0 112L358 102V160H0Z" fill="#BA91B1"/><path d="M229 108L301 107L266 111L289 113L249 117L282 119L241 124L296 128L229 132L271 136L244 142L278 149L214 156L260 136L216 133L251 127L236 120L268 117L239 113Z" fill="#FFE0BE"/><path d="M0 24Q95 70 139 92L196 109H0ZM358 85L344 89L293 106L358 104Z" fill="#544880"/><path d="M0 59L112 99L83 103L139 122L205 130L144 133L232 160H0ZM358 107L322 117L315 125L284 134L302 135L259 160H358Z" fill="#202B57"/><path d="M0 95L41 103L53 121L86 146L158 160H0ZM358 75L352 103L356 102L348 113L352 113L337 130L347 129L300 160H358Z" fill="#101D43"/><path fill="#FFFFFF" d="M210 23L211 28L216 30L211 31L210 37L208 31L203 30L208 28ZM165 58L166 61L169 62L166 63L165 67L164 63L161 62L164 61Z"/><path d="M261 27l35-11M70 29h1M159 16h1M295 63h2" stroke="#FFF" opacity=".62"/></g></g></svg>
}
