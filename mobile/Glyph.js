import React from 'react';
import {SvgXml} from 'react-native-svg';
import {glyphs} from './glyphs.mjs';

// Icons are decorative. Interactive parents provide the accessible label.
export function Glyph({name,size=20,color='#343DD2',strokeWidth=1.75,filled=false}) {
  if (!Object.hasOwn(glyphs,name)) return null;
  const xml='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="'+(filled?color:'none')+
    '" stroke="'+color+'" stroke-width="'+strokeWidth+'" stroke-linecap="round" stroke-linejoin="round">'+
    glyphs[name]+'</svg>';
  return <SvgXml width={size} height={size} accessible={false} xml={xml}/>;
}
