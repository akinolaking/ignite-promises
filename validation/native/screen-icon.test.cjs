const {loadScreen}=require('./harness.cjs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const React=require('react');
const {glyphs}=require('../../mobile/glyphs.mjs');
test('registration, Scripture, music and Live controls render sized vectors without an icon font',()=>{
  const Icon=loadScreen('ScreenIcon',{react:React,'react-native-svg':{SvgXml:'SvgXml'}}).default;
  const seen=new Set();
  for(const name of ['arrow-back','check-box','check-box-outline-blank','play-arrow','pause','skip-next','skip-previous','menu-book','search','share','headphones','volume-off','mic','sensors','queue-music','open-in-new','folder-open','keyboard-arrow-down','close','chevron-right']){
    const {type,props}=Icon({name,size:23,color:'#212253'});
    assert.equal(type,'SvgXml');
    assert.equal(props.width,23);
    assert.equal(props.height,23);
    assert.ok(props.xml.includes('#212253'));
    assert.ok(!props.xml.includes(glyphs.Info),name);
    assert.ok(!seen.has(props.xml),name);
    seen.add(props.xml);
  }
});
