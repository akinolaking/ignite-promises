import React from 'react';
import {SvgXml} from 'react-native-svg';
import {glyphs} from './glyphs.mjs';

// Use the same paths as Today so controls also work before any font has loaded.
const names={
  'arrow-back':'ArrowLeft','arrow-left':'ArrowLeft','chevron-right':'ChevronRight',
  'chevron-left':'ChevronLeft','chevron-down':'ChevronDown','chevron-up':'ChevronUp',
  'expand-less':'ChevronUp','expand-more':'ChevronDown','keyboard-arrow-down':'ChevronDown',
  'keyboard-arrow-up':'ChevronUp','open-in-new':'ArrowUpRight','external-link':'ArrowUpRight',
  'north-east':'ArrowUpRight',close:'X',x:'X',cancel:'X',check:'Check',done:'Check',
  'check-circle':'CircleCheck','radio-button-checked':'CircleCheck',plus:'Plus',
  'help-circle':'CircleHelp',error:'Info',report:'Info','more-horizontal':'Ellipsis',
  'book-open':'BookOpen',book:'BookOpenText','menu-book':'BookOpen',play:'Play',
  'play-arrow':'Play','play-circle':'CirclePlay',pause:'Pause','skip-previous':'SkipBack',
  'skip-next':'SkipForward',mic:'Mic','mic-none':'Mic',music:'Music','music-note':'Music',
  'queue-music':'ListMusic','graphic-eq':'AudioLines',activity:'AudioLines',headphones:'Headphones',
  radio:'Radio',sensors:'Radio','bar-chart-2':'ChartNoAxesColumn',schedule:'Clock3',pending:'Clock3',
  edit:'Pencil',create:'Pencil','edit-3':'PenLine',heart:'Heart','favorite-border':'Heart',
  list:'List',queue:'List',person:'UserRound',user:'UserRound','person-outline':'UserRound',
  'account-circle':'CircleUserRound',mail:'Mail',email:'Mail','mail-outline':'Mail','contact-mail':'Mail',
  lock:'LockKeyhole','lock-outline':'LockKeyhole','vpn-key':'KeyRound',shield:'ShieldCheck',
  share:'Share2','ios-share':'Share2',history:'RotateCcw',refresh:'RotateCcw','refresh-cw':'RotateCcw',
  settings:'Settings',tool:'Settings',sun:'Sun',light:'Lightbulb',today:'Calendar',
  'qr-code-scanner':'QrCode',download:'ArrowDown',login:'ArrowRight',receipt:'NotebookPen',
};
const paths={
  circle:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  square:'M4 4h16v16H4z',checked:'M4 4h16v16H4z M8 12l3 3 5-6',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6',
  flag:'M5 22V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0',
  'folder-open':'M3 19V5h7l2 2h8v3 M3 19l3-9h16l-3 9H3z',
  link:'M9 15l6-6 M10 7l2-2a5 5 0 1 1 7 7l-2 2 M14 17l-2 2a5 5 0 1 1-7-7l2-2',
  cable:'M4 3v4m4-4v4M2 7h8v3a4 4 0 0 1-8 0zM6 14v2a4 4 0 0 0 8 0v-5a3 3 0 0 1 6 0v8',
  'volume-off':'M4 10v5h4l5 4v-6M13 9V5l-2 2M3 3l18 18m-4-14q3 3 2 8',
  image:'M3 4h18v16H3z M3 17l5-5 4 4 4-6 5 6M9 8a1 1 0 1 1-2 0 1 1 0 0 1 2 0',
  keyboard:'M2 5h20v14H2z M6 9h.2M10 9h.2M14 9h.2M18 9h.2M8 12h.2M12 12h.2M16 12h.2M8 15h8',
  users:'M14 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20a8 7 0 0 1 16 0M17 4q6 4 0 8m2 2q3 2 3 6',
  'user-check':'M12 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20a6 6 0 0 1 12 0m0-10 3 3 5-6',
  'credit-card':'M2 5h20v14H2zM2 10h20 M6 15h3',
  'hard-drive':'M2 13l3-8h14l3 8v6H2zM2 13h20M6 16h.1M10 16h.1',
  cloud:'M6 18a4 4 0 0 1-1-8 7 7 0 0 1 14 0 4 4 0 0 1-1 8z',
  'cloud-off':'M3 3l18 18M5 10a4 4 0 0 0 1 8h9M10 5q7-3 9 5a4 4 0 0 1 2 7',
  layers:'M2 8l10-5 10 5-10 5z M2 12l10 5 10-5M2 16l10 5 10-5',
  compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 17l3-7 7-3-3 7z',
  zap:'M14 2L4 14h7l-1 8 10-12h-7z',
  sunrise:'M2 17h20M5 21h14M6 17a6 6 0 0 1 12 0M12 3v4M4 8l2 2M20 8l-2 2',
  type:'M4 8V4h16v4M12 4v16M8 20h8',moon:'M18 18A9 9 0 1 1 9 3q-3 13 11 13z',
  droplet:'M12 2Q5 11 5 14a7 7 0 0 0 14 0Q19 11 12 2z',
  wind:'M3 8h8a3 3 0 1 0-3-3M3 12h15a3 3 0 1 0-3-3M3 16h11a3 3 0 1 1-3 3',
  inbox:'M3 12l3-8h12l3 8v7H3z M3 12h6v3h6v-3h6',
};
const variants={
  'radio-button-unchecked':'circle','check-box':'checked','check-square':'checked',
  'check-box-outline-blank':'square',stop:'square','outlined-flag':'flag',explore:'compass',
  collections:'image',wallpaper:'image',
};

export default function ScreenIcon({name,size=22,color='#11162B',style}){
  const path=paths[variants[name]||name];
  const mark=path?'<path d="'+path+'"/>':glyphs[names[name]]||glyphs.Info;
  const xml='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="'+color+
    '" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+mark+'</svg>';
  return <SvgXml width={size} height={size} style={style} accessible={false} xml={xml}/>;
}
