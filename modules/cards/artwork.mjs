// All the scenery is vector artwork. No private text goes into the SVG or a URL.
const palettes = {
  blue:   ['#353FB5','#757EEC','#C1ABEF','#FCB5C1','#FFD59D','#CB8DC7','#8375C7','#5358AA','#2F4289','#192D69','#101F50','#091331','#FFD2AC'],
  night:  ['#070D31','#202871','#5155A1','#BA8FBD','#F2B7BE','#7F6FBA','#53579B','#363E79','#1C2D5C','#12234D','#09183A','#060C23','#C0D7FF'],
  green:  ['#0B5962','#359694','#97C9B4','#FFDBB5','#FFE399','#85B0A0','#56948A','#32746D','#1B5554','#0E3F42','#082F35','#051C25','#FFE5A3'],
  purple: ['#4E288E','#8955C7','#C090ED','#FFABC9','#FFCC9C','#C57DB7','#9362B0','#6D499D','#4C327F','#392568','#281950','#180F33','#FFD0CC']
};
let seq = 0;
function sceneSVG(scene, height = 300, pixels = null) {
  const key = Object.hasOwn(palettes, scene) ? scene : 'blue';
  const [top, iris, lilac, peach, horizon, far, haze, ridge, middle, near, deep, base, glint] = palettes[key];
  const id = 'pr-art-' + (++seq) + '-';
  const size = pixels ? `width="1080" height="${pixels}"` : 'width="100%" height="100%"';
  // Extend the sky for the taller social crops without stretching the sun.
  const rise = Math.round((height - 300) * 0.26);
  const bottom = height - rise;
  const paint = k => `url(#${id}${k})`;
  const gradient = (k, x, y, x2, y2, stops) =>
    `<linearGradient id="${id}${k}" x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse">` +
    stops.map(([p,c,a=1]) => `<stop offset="${p}" stop-color="${c}" stop-opacity="${a}"/>`).join('') +
    '</linearGradient>';
  const glow = (k, c, alpha) => `<radialGradient id="${id}${k}"><stop stop-color="${c}" stop-opacity="${alpha}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`;
  const hill = (d,k) => `<path d="${d}V${bottom+2}H-2Z" fill="${paint(k)}"/>`;
  const sparks = [[30,54,.72],[57,24,.55],[77,66,.5],[111,36,.85],[143,22,.6],[203,34,.46],[222,16,.65],[260,43,.7],[279,28,.45],[319,61,.58],[336,16,.7],[15,19,.4],[309,35,.42],[97,12,.52],[163,45,.35],[235,64,.4]];
  const stars = sparks.map(([x,y,r])=>`<circle cx="${x}" cy="${y-rise*.64}" r="${r}" opacity="${r+.09}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" ${size} viewBox="0 0 362 ${height}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
  <defs>
    ${gradient('sky',0,-rise,0,124,[[0,top],[.28,iris],[.58,lilac],[.825,peach],[1,horizon]])}
    ${gradient('far',0,92,0,153,[[0,far],[.84,peach]])}
    ${gradient('haze',0,94,0,153,[[0,haze],[1,far]])}
    ${gradient('ridge',26,112,300,155,[[0,ridge],[.55,haze],[1,ridge]])}
    ${gradient('middle',355,122,32,183,[[0,middle],[.55,ridge],[1,middle]])}
    ${gradient('near',0,135,0,207,[[0,middle],[1,near]])}
    ${gradient('deep',0,154,0,bottom,[[0,near],[.26,deep],[1,base]])}
    ${gradient('shade',0,127,0,209,[[0,base,0],[.5,base,.23],[1,base,.35]])}
    ${glow('afterglow',horizon,.92)}
    ${glow('halo','#FFF5D2',.9)}
    ${glow('edge',iris,.21)}
  </defs>
  <g transform="translate(0 ${rise})">
    <rect x="-1" y="${-rise-1}" width="364" height="${height+2}" fill="${paint('sky')}"/>
    <ellipse cx="181" cy="112" rx="168" ry="54" fill="${paint('afterglow')}"/>
    <circle cx="181" cy="86" r="51" fill="${paint('halo')}"/>
    <g fill="#FFF9EE">${stars}
      <path d="M84 39l.55 3.45L88 43l-3.45.55L84 47l-.55-3.45L80 43l3.45-.55Z" opacity=".91"/>
      <path d="M296 52l.45 2.55L299 55l-2.55.45L296 58l-.45-2.55L293 55l2.55-.45Z" opacity=".8"/>
    </g>
    <g fill="none" stroke="#FFF9E8" stroke-width=".5">
      <circle cx="181" cy="86" r="24" opacity=".52"/>
      <circle cx="181" cy="86" r="34" opacity=".28"/>
    </g>
    <circle cx="181" cy="86" r="16.5" fill="#FFFEF3"/>
    <g fill="#FFF4E8" opacity=".32">
      <path d="M-2 61Q35 66 74 80Q26 68 -2 69Z M-2 72Q23 73 47 80L-2 77Z"/>
      <path d="M364 67Q302 74 243 96Q302 79 364 77Z M364 83Q332 83 301 89L364 86Z"/>
      <path d="M124 104q24-2 57 1q-32 1-57-1M199 100q27-4 42-2Z"/>
    </g>
    ${hill('M-2 97Q18 85 49 93T98 109C124 108 136 114 150 118S182 117 196 115S214 107 234 108C248 108 274 95 288 99Q302 102 320 94T364 90','far')}
    ${hill('M-2 84C21 84 46 105 62 106C95 109 109 126 140 125C174 124 191 131 222 121C251 112 254 114 279 110C308 105 327 85 364 92','haze')}
    ${hill('M-2 109C21 104 47 112 71 120C100 130 113 126 144 133C188 145 211 129 245 126C265 125 293 115 314 107Q338 98 364 99','ridge')}
    ${hill('M-2 111C22 111 48 128 70 131C107 135 132 151 168 145C218 136 239 147 277 130C308 117 338 120 364 110','middle')}
    ${hill('M-2 122C33 138 56 135 91 144C120 153 136 159 176 155C200 153 223 146 249 148C288 152 326 125 364 130','near')}
    ${hill('M-2 147C31 143 62 158 98 164C141 171 166 163 202 160C254 155 284 166 319 152Q341 144 364 142','deep')}
    <rect x="-1" y="127" width="364" height="${bottom-126}" fill="${paint('shade')}"/>
    <ellipse cx="344" cy="${bottom+43}" rx="294" ry="${(bottom-115)*.65}" fill="${paint('edge')}"/>
  </g>
</svg>`;
}

export function landscape(scene='blue') {
  return sceneSVG(scene);
}

const prose = size => `400 ${size}px "Newsreader", Georgia, serif`;
const sans = size => `500 ${size}px "DM Sans", system-ui, sans-serif`;
const clean = s => typeof s === 'string' ? s.trim().replace(/\s+/g,' ') : '';

// Break on whole words and balance ragged lines. No ellipsis on Scripture.
function typeset(ctx, quote, width, height, max) {
  const words = quote.split(' ');
  for (let size=max; size>=20; size-=2) {
    ctx.font = prose(size);
    const step = Math.round(size*1.19);
    const best = Array(words.length+1);
    best[words.length] = {cost:0,lines:[]};
    for (let i=words.length-1; i>=0; i--) {
      let line = '';
      for (let j=i; j<words.length; j++) {
        line += (line ? ' ' : '') + words[j];
        const used = ctx.measureText(line).width;
        if (used > width) break;
        if (!best[j+1]) continue;
        const cost = (width-used)**2 + best[j+1].cost;
        if (!best[i] || cost < best[i].cost) best[i] = {cost, lines:[line,...best[j+1].lines]};
      }
    }
    if (best[0] && best[0].lines.length*step <= height) return {size, step, lines:best[0].lines};
  }
  throw new Error('This passage is too long to fit. Choose a shorter passage.');
}

function imageFromSVG(svg) {
  return new Promise((ok, fail) => {
    const image = new Image();
    const url = URL.createObjectURL(new Blob([svg], {type:'image/svg+xml;charset=utf-8'}));
    image.onload = () => { URL.revokeObjectURL(url); ok(image); };
    image.onerror = () => { URL.revokeObjectURL(url); fail(new Error('Could not render the landscape.')); };
    image.src = url;
  });
}

// The caller supplies only fields selected for sharing. No check-in, profile
// lookup, storage or external image sources are used to render the card.
export async function downloadCard({scene='blue',format='square',verse,ref,version,name}={}, current=()=>true) {
  const passage = clean(verse);
  if (!passage || !clean(ref)) throw new Error('Choose a verse before saving your card.');
  if (passage.length>1200) throw new Error('Choose a shorter passage for this card.');
  const story = format === 'story';
  const h = story ? 1920 : 1080;
  const colour = (Object.hasOwn(palettes,scene) ? palettes[scene] : palettes.blue).at(-1);
  const [image] = await Promise.all([
    imageFromSVG(sceneSVG(scene,362*h/1080,h)),
    document.fonts?.load(prose(64)).catch(()=>{}),
    document.fonts?.load(sans(32)).catch(()=>{})
  ]);
  if (!current()) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not create a card.');
  ctx.drawImage(image,0,0,1080,h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const byline = clean(name);
  const top = story ? 856 : 553;
  const end = story ? 1422 : 862;
  const quote = /^[“"]/.test(passage) ? passage : '“' + passage + '”';
  const {lines,size,step} = typeset(ctx,quote,900,end-top,story ? 86 : 72);
  const mid = (top+end)/2;
  ctx.fillStyle = '#FFFEFA';
  ctx.font = prose(size);
  lines.forEach((line,i)=>ctx.fillText(line,540,mid+(i-(lines.length-1)/2)*step));
  const sourceY = mid + lines.length*step/2 + (story ? 76 : 44);
  ctx.font = sans(story ? 35 : 31);
  ctx.fillStyle = colour;
  ctx.fillText([clean(ref),clean(version)].filter(Boolean).join('  ·  '),540,sourceY,910);

  const foot = story ? 1670 : 1000;
  if (story) {
    ctx.fillStyle = colour;
    ctx.save();
    ctx.translate(540,foot-100);
    ctx.rotate(Math.PI/4);
    ctx.fillRect(-5,-5,10,10);
    ctx.restore();
    ctx.globalAlpha = .5;
    ctx.fillRect(428,foot-101,86,1.5);
    ctx.fillRect(566,foot-101,86,1.5);
    ctx.globalAlpha = 1;
  }
  ctx.fillStyle = '#F2EFFA';
  ctx.font = sans(story ? 31 : 27);
  ctx.fillText(byline ? 'Promises   ·   ' + byline : 'Promises',540,foot,870);
  const png = await new Promise((ok, fail) => canvas.toBlob(blob =>
    blob ? ok(blob) : fail(new Error('Could not save this card. Try again.')), 'image/png'));
  if (!current()) return;
  const url = URL.createObjectURL(png);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Promises-' + (story ? 'story' : 'square') + '.png';
  document.body.appendChild(link);
  try { link.click(); }
  finally {
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url), 30000);
  }
  return png;
}
