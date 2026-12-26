import {Artwork,artworkSource} from './artworkAssets';
import {sansFamily} from './typography';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Image, PixelRatio, Platform, Pressable, ScrollView, StyleSheet, Switch, Text,
  useWindowDimensions, View,
} from 'react-native';
import Svg, { Path, SvgXml } from 'react-native-svg';
import { captureRef, releaseCapture } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { landscape } from '../modules/cards/index.mjs';

const scenes = {
  blue:   { label: 'Blue hour',   base: '#091331', accent: '#FFD2AC' },
  night:  { label: 'Midnight',    base: '#060C23', accent: '#C0D7FF' },
  green:  { label: 'Still water', base: '#051C25', accent: '#FFE5A3' },
  purple: { label: 'Lilac dusk',  base: '#180F33', accent: '#FFD0CC' },
};
const accent = '#414FE7';
const ink = '#121A34';
const mist = '#F3F6FC';
const sceneKey = value => Object.prototype.hasOwnProperty.call(scenes,value) ? value : 'blue';

export const Landscape = memo(function Landscape({ scene='blue' }) {
  const xml = useMemo(() => landscape(sceneKey(scene)), [scene]);
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} accessible={false} importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width="100%" height="100%" />
    </View>
  );
});

function Icon({share=false}) {
  return <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
    <Path d={share ? 'M12 15V3m-5 5 5-5 5 5M4 13v6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6' : 'M20 12H4m7-7-7 7 7 7'}
      stroke={share ? '#FFF' : ink} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>;
}

// The captured view contains exactly the visible card. No other profile fields,
// journalling, prompts, controls or audio transcripts are part of this hierarchy.
function VerseCard({cardRef, width, story, scene, verse, source, byline, rights, artwork, onArtLoad, onArtError}) {
  const height = width*(story ? 16/9 : 1);
  const palette = scenes[scene];
  // Reserve a fixed space for attribution, then bound the initial size by
  // the available area. Native text fitting handles actual glyph widths.
  const count=Math.max(1,Array.from(verse).length);
  const type=width*Math.min(story ? .092 : .067, Math.sqrt((story ? .81 : .28)/count));
  return <View style={s.preview}>
    <View ref={cardRef} collapsable={false} accessible
      accessibilityLabel={[verse,source,rights,byline].filter(Boolean).join('. ')}
      style={{width,height,backgroundColor:palette.base,overflow:'hidden'}}>
      <View style={{height:width*300/362}}>
        <Landscape scene={scene}/>
        {!!artwork&&<Image key={scene} source={artwork} resizeMode="cover" fadeDuration={0} style={StyleSheet.absoluteFill} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" onLoad={()=>onArtLoad(scene)} onError={()=>onArtError(scene)}/>}
        <View pointerEvents="none" style={[s.cardShade,{top:story?'61%':'48%'}]}/>
      </View>
      <View style={[s.copy,{top:rights?(story?'30%':'40%'):(story?'32%':'46%'),bottom:story?'17%':'13%'}]}>
        <Text allowFontScaling={false} adjustsFontSizeToFit minimumFontScale={.48}
          style={[s.passage,{fontSize:type,lineHeight:type*1.16}]}>
          {verse}
        </Text>
        <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit
          style={[s.source,{marginTop:width*.04,fontSize:width*(story ? .052 : .037),color:palette.accent}]}>
          {source}
        </Text>
        {!!rights&&<Text allowFontScaling={false} style={[s.source,{fontSize:width*.025,lineHeight:width*.033,color:palette.accent,marginTop:width*.01}]}>{rights}</Text>}
      </View>
      <Text allowFontScaling={false} numberOfLines={1} adjustsFontSizeToFit
        style={[s.signature,{fontSize:width*Math.min(story ? .046 : .034,1.35/(12+Array.from(byline).length)),bottom:story?'9%':'5%'}]}>
        {byline ? 'Promises   ·   ' + byline : 'Promises'}
      </Text>
    </View>
  </View>;
}

export function CardStudio({media, name='', scene='blue', onBack, backRef}) {
  const { width, height, fontScale } = useWindowDimensions();
  const narrow=width/fontScale<320;
  const [art, setArt] = useState(()=>sceneKey(scene));
  const [readyArt,setReadyArt]=useState(null),[failedArt,setFailedArt]=useState(null);
  const artEpoch=useRef(0),epoch=artEpoch.current;
  const artwork=artworkSource('card-landscape-'+art);
  const artReady=!artwork||readyArt===art||failedArt===art;
  const chooseArt=id=>{if(id!==art){artEpoch.current++;setReadyArt(null);setFailedArt(null);setArt(id);}};
  const [story,setStory] = useState(true);
  const [signed,setSigned] = useState(false);
  const [busy,setBusy] = useState(false);
  const card = useRef(null);
  const sharing = useRef(false);
  const byline = String(name || '').trim().replace(/\s+/g,' ');
  const verse = media?.verse?.trim().replace(/\s+/g,' ') || '';
  const source = [media?.ref,media?.version].filter(Boolean).join('  ·  ');
  const rights=media?.scriptureEdition==='LSV'?'© 2020 Covenant Press · lsvbible.com\nCC BY-SA 4.0 · creativecommons.org/licenses/by-sa/4.0/':media?.scriptureEdition==='FBV'?'© 2018 Dr. Jonathan Gallagher · freebibleversion.org\nCC BY-SA 4.0 · creativecommons.org/licenses/by-sa/4.0/':'';
  const size = Math.floor(Math.min(width-56, story ? Math.min(264,Math.max(188,height*.25)) : 332));
  const dismiss = useCallback(() => {
    if (!sharing.current) onBack?.();
  },[onBack]);
  useEffect(() => {
    if (!backRef) return;
    backRef.current = dismiss;
    return () => {
      if (backRef.current === dismiss) backRef.current = null;
    };
  },[backRef,dismiss]);

  async function shareCard() {
    if (sharing.current || !card.current || !verse || !media?.ref || !artReady) return;
    sharing.current = true;
    setBusy(true);
    try {
      if (!await Sharing.isAvailableAsync()) {
        Alert.alert('Sharing unavailable','This device cannot share a picture right now.');
        return;
      }
      if (!card.current) return;
      // View Shot 6.1 uses points on iOS and integer pixels on Android.
      const scale = Platform.OS === 'ios' ? PixelRatio.get() : 1;
      const uri = await captureRef(card.current,{
        result:'tmpfile', format:'png', quality:1,
        width:1080/scale, height:(story ? 1920 : 1080)/scale,
      });
      // An unmount during capture revokes this handoff.
      if (!card.current) { releaseCapture(uri); return; }
      await Sharing.shareAsync(uri,{
        mimeType:'image/png', UTI:'public.png', dialogTitle:'Share your Promise',
      });
    } catch {
      if (card.current) Alert.alert('Unable to share','Your card is still here. Please try again.');
    } finally {
      sharing.current = false;
      if (card.current) setBusy(false);
    }
  }

  return <View style={s.page}>
    <View style={s.bar}>
      <Pressable onPress={dismiss} disabled={busy} accessibilityRole="button" accessibilityLabel="Back" accessibilityState={{disabled:busy}}
        style={({pressed})=>[s.back,pressed && s.pressed]}><Icon/></Pressable>
      <Text style={s.title} accessibilityRole="header">Card studio</Text>
      <View style={{width:44}}/>
    </View>
    <ScrollView removeClippedSubviews={false} contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
      <VerseCard cardRef={card} width={size} story={story} scene={art} verse={verse}
        source={source} rights={rights} byline={signed ? byline : ''} artwork={failedArt===art?null:artwork}
        onArtLoad={id=>{if(epoch===artEpoch.current)setReadyArt(id);}} onArtError={id=>{if(epoch===artEpoch.current)setFailedArt(id);}}/>
      {failedArt===art&&!!artwork&&<Text accessibilityRole="alert" style={[s.caption,{marginTop:8}]}>The original background is shown because this artwork could not open.</Text>}
      <View style={s.options}>
        <Text accessibilityRole="header" style={s.heading}>Make it yours.</Text>
        <View style={[s.seg,narrow&&{flexDirection:'column'}]} accessibilityRole="radiogroup" accessibilityLabel="Card format">
          {[true,false].map(isStory=>{
            const active = isStory===story;
            return <Pressable key={String(isStory)} accessibilityRole="radio" accessibilityState={{checked:active}}
              disabled={busy} style={[s.segment,narrow&&{flex:0},active && s.active]} onPress={()=>setStory(isStory)}>
              <View style={[s.ratio,{width:isStory?11:15,height:isStory?18:15,borderColor:active?accent:'#56637E'}]}/>
              <Text style={[s.segmentText,active && s.selected]}>{isStory?'Story':'Square'}</Text>
            </Pressable>;
          })}
        </View>
        <View style={s.palette} accessibilityRole="radiogroup" accessibilityLabel="Background">
          {Object.entries(scenes).map(([id,option])=>
            <Pressable key={id} accessibilityRole="radio" accessibilityState={{checked:art===id}}
              disabled={busy} onPress={()=>chooseArt(id)} style={[s.swatch,narrow&&{flex:0,width:'47%'}]}>
              <View style={[s.ring,art===id&&{borderColor:accent}]}>
                <View style={s.thumb}><Artwork id={"card-landscape-"+id} style={{width:"100%",height:"100%"}} resizeMode="cover" fallback={<Landscape scene={id}/>}/></View>
              </View>
              <Text style={[s.caption,art===id&&s.selected]}>{option.label}</Text>
            </Pressable>
          )}
        </View>
        {byline ? <View style={s.row}>
          <Text style={s.nameLabel}>Include my name</Text>
          <Switch value={signed} onValueChange={setSigned} disabled={busy}
            trackColor={{true:accent,false:'#DFE4F1'}} accessibilityLabel="Include my name"/>
        </View> : null}
      </View>
    </ScrollView>
    <View style={s.footer}>
      <Pressable accessibilityRole="button" accessibilityState={{busy,disabled:busy||!verse||!media?.ref||!artReady}}
        disabled={busy||!verse||!media?.ref||!artReady} onPress={shareCard}
        style={({pressed})=>[s.primary,(busy||!verse||!media?.ref||!artReady||pressed)&&s.pressed]}>
        <Icon share/><Text style={s.buttonText}>{busy?'Preparing card…':'Share card'}</Text>
      </Pressable>
    </View>
  </View>;
}

const s=StyleSheet.create({
  page:{flex:1,backgroundColor:'#FFF'},
  bar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:20,paddingVertical:8},
  title:{fontFamily:sansFamily,fontSize:17,lineHeight:23,flexShrink:1,textAlign:'center',color:ink},
  back:{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',backgroundColor:mist},
  body:{alignItems:'center',paddingHorizontal:20,paddingTop:10,paddingBottom:16},
  preview:{overflow:'hidden',borderRadius:18},
  cardShade:{...StyleSheet.absoluteFill,backgroundColor:'#071333C2'},
  copy:{position:'absolute',left:'7%',right:'7%',justifyContent:'center',alignItems:'center'},
  passage:{fontFamily:'Newsreader',color:'#FFFFFF',textAlign:'center',flexShrink:1,includeFontPadding:false},
  source:{fontFamily:sansFamily,textAlign:'center'},
  signature:{position:'absolute',left:'8%',right:'8%',color:'#F2EFFA',fontFamily:sansFamily,textAlign:'center',letterSpacing:.5},
  options:{width:'100%',maxWidth:450,marginTop:24},
  heading:{fontSize:22,lineHeight:29,color:ink,fontFamily:'Newsreader',letterSpacing:-.35,marginBottom:14},
  seg:{backgroundColor:mist,borderRadius:30,padding:4,flexDirection:'row'},
  segment:{minHeight:44,borderRadius:24,flexDirection:'row',flex:1,alignItems:'center',justifyContent:'center',gap:9},
  ratio:{borderWidth:1.5,borderRadius:3},
  segmentText:{fontFamily:sansFamily,fontSize:15,flexShrink:1,color:'#56637E'},
  active:{backgroundColor:'#FFF',elevation:1,shadowOpacity:.07,shadowColor:ink,shadowRadius:4,shadowOffset:{height:1,width:0}},
  palette:{flexDirection:'row',gap:6,flexWrap:'wrap',marginTop:16},
  swatch:{flex:1,alignItems:'center',gap:5},
  ring:{padding:3,borderColor:'transparent',borderWidth:2,borderRadius:18,width:'100%'},
  thumb:{overflow:'hidden',borderRadius:12,aspectRatio:1.24,backgroundColor:ink,width:'100%'},
  caption:{fontSize:13,lineHeight:19,color:'#56637E',textAlign:'center',fontFamily:sansFamily},
  selected:{color:accent,fontFamily:sansFamily},
  row:{marginTop:14,flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:50,gap:12},
  nameLabel:{fontFamily:sansFamily,fontSize:16,flexShrink:1,color:ink},
  footer:{paddingVertical:12,paddingHorizontal:20,width:'100%',maxWidth:490,alignSelf:'center'},
  primary:{backgroundColor:accent,minHeight:56,padding:12,alignItems:'center',justifyContent:'center',flexDirection:'row',gap:9,borderRadius:32},
  buttonText:{fontFamily:sansFamily,fontSize:16,flexShrink:1,textAlign:'center',color:'#FFF'},
  pressed:{opacity:.65},
});
