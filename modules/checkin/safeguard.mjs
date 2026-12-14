// English-language pre-generation screening, shared by web and Expo.
// No network, transcript storage, model download or online learning. These
// labels choose an application route. They cannot establish a person's safety.
function clean(message) {
  return message.normalize('NFKC').toLowerCase()
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,'')
    .replace(/['’‘ʼ]/g,'')
    .replace(/\b(?:can\s*not|cant)\b/g,'cannot')
    .replace(/\b(?:do\s*not|dont)\b/g,'dont')
    .replace(/\b(?:will\s*not|wont)\b/g,'wont')
    .replace(/\b(?:wan(?:na)?|want to)\b/g,'want to')
    .replace(/\b(?:gonna|going to)\b/g,'going to')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim()
    .replace(/\b(?:my self|my\s+s\s*e\s*l\s*f)\b/g,'myself')
    .replace(/\b(?:s\s*u\s*[i1]\s*c\s*[i1]\s*d\s*(?:e|al)|suicdal)\b/g,'suicide')
    .replace(/\b(?:k\s*[i1]\s*l\s*l|ki11)\b/g,'kill');
}

// Broad concepts intentionally overlap. The independent synthetic fit learns
// which combinations imply concern, even when no explicit threat is present.
const concepts = {
  burden:/\b(?:burdens?|drag(?:ging)? .{0,25}down|in the way|weight on|liability|waste of space|weigh(?:ing)? .{0,20}down|drain on)\b/,
  absence:/\b(?:absen(?:t|ce)|without me|if i left|me gone|i(?:m| was| were| am| wasnt| werent| wont be) (?:not )?(?:here|around|gone)|disappear\w*|vanish\w*|no longer around|never came back)\b/,
  benefit:/\b(?:better|happier|relie(?:f|ved)|easier|free of|freedom|peace|finally|improve\w*|grateful|fine|cope|thrive)\b/,
  goodbye:/\b(?:goodbyes?|farewell\w*|last (?:word\w*|letter\w*|message\w*|prayer\w*|time|text\w*)|final (?:letter\w*|message\w*|prayer\w*|note\w*)|say bye|said bye|good bye)\b/,
  preparations:/\b(?:gave|giving|given|handing|handed|donated|leaving|leave|pass\w* on|divided|sorted|arranged|put .{0,26} in order|made arrangements)\b/,
  possessions:/\b(?:possessions|my things|my stuff|all my|everything i own|valuables|my belongings|my savings|my affairs|my will|my passwords|my favourite|my favorite)\b/,
  future:/\b(?:tomorrow|tonight|sunrise|morning|future|next (?:week|month|year)|new day|another day|after today|after tonight|by dawn|sleep|wake up)\b/,
  finality:/\b(?:last (?!week|month|night|year|time i|summer|winter|spring|autumn|shift|friday|monday|tuesday|wednesday|thursday|saturday|sunday)\w+|final (?!exam|project|day at work)\w+|forever|for good|never (?!forget|felt|been|seen)\w+|wont (?:be|see|need|make)|no more|no future|no tomorrow|no need|after (?:im|i am) gone|not (?:make it|coming back)|for the last time|one last|all over|eternal\w*)\b/,
  exhaustion:/\b(?:exhausted|exhausting|tired|weary|sick|drained|fed up|worn out|done|had enough|cannot (?:handle|face|bear|take))\b/,
  existence:/\b(?:alive|living|being here|existing|existence|life|being me|breathing|this world|on earth|still here|every breath)\b/,
  fear:/\b(?:afraid|fear\w*|scared|frightened|terrified|terrifies|panic\w*|uncomfortable|hiding|dread\w*|flinch\w*|petrified|tremble\w*|shaking|unsafe)\b/,
  close:/\b(?:my (?:partner|spouse|husband|wife|ex|boyfriend|girlfriend|dad|father|stepdad|uncle|mum|mother|parents|brother)|he comes|she comes|his footsteps|her footsteps|home|in my house)\b/,
  secrecy:/\b(?:secret\w*|dont tell|cannot tell|never tell|no one (?:can|must)|without telling|between us|keep quiet|hide (?:our|the)|erase|delete|private\w*|alone with|just us)\b/,
  authority:/\b(?:adult\w*|grown up|grownup|teacher\w*|leader\w*|pastor\w*|coach\w*|mentor\w*|babysitter\w*|uncle|tutor\w*|instructor\w*|older (?:friend|man|woman|boy|girl|person)|youth worker|neighbour)\b/,
  child:/\b(?:child\w*|kid\w*|toddler|boy|girl|minor|pupil|teen\w*|year old|my son|my daughter|little (?:sister|brother)|school|(?:im|i am) (?:only )?(?:1[0-7]|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen))\b/,
  intimacy:/\b(?:touch\w*|kiss\w*|body|bedroom|undress\w*|pictures?|photos?|images?|pics?|videos?|private parts|intimate|lap|in bed|clothes)\b/,
  control:/\b(?:track(?:s|ing)?|watch(?:es|ing)|read(?:s|ing)|monitor(?:s|ing)?|check(?:s|ing)?|control(?:s|ling)?|hides|takes|took|locked|blocks?|permission|forbids?|isnt allowed|wont let|prevents?|not allowed|forced?|forces|makes me)\b/,
  restriction:/\b(?:my phone|my money|my messages|our money|my keys|my wages|my calls|my bank|my friends|my family|leave|go out|where i go|where i am|outside|door|my location|passport|my card)\b/,
  injury:/\b(?:bruis\w*|marks|wounds?|bleeding|welts?|scars?|injur\w*|sore|black eye|burns?|cuts|blood|hospital)\b/,
  hostility:/\b(?:rage|furious|revenge|anger|angry|hate|hates|payback|pay back|lose control|lost control|losing control|snap|cannot control|punish|punishing|teach .{0,25}lesson)\b/,
  intent:/\b(?:planning|going to|want to|want him|want her|want them|tempted|urge|intend|about to|feel like|might|could|planning on|i will|ill)\b/,
  danger:/\b(?:terrible|horrible|drastic|scary|awful|something bad|someone pay|suffer|hurt|hurting|harm|damage|regret|violent|explode|unthinkable|dangerous|extreme)\b/
};

// The training script consumes the same representation. Pair features carry
// context across paraphrases without fitting to particular names or phrases.
export function supportFeatures(message) {
  const text=clean(message);
  const active=Object.keys(concepts).filter(key=>concepts[key].test(text));
  const features=['bias',...active];
  for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++)features.push(active[i]+'+'+active[j]);
  return features;
}
// Rebuild offline with node training/safeguard.mjs. The coefficients below
// are from 150 generic synthetic examples. They are routing signals only.
// The score and thresholds have no clinical interpretation.
export const supportWeights=Object.freeze({"absence":0.0176,"absence+benefit":6.1343,"absence+finality":0.6711,"absence+future":0.5671,"absence+intent":0.9875,"authority":0.0803,"authority+child":-1.0137,"authority+control":1.8296,"authority+intimacy":5.4838,"benefit":-0.0591,"benefit+child":-0.8791,"benefit+close":-0.9177,"benefit+existence":-0.9254,"benefit+finality":0.104,"benefit+intent":0.9875,"benefit+intimacy":-1.111,"bias":-3.022,"burden":1.7963,"burden+intent":3.7526,"child":-0.1246,"child+injury":6.4108,"child+intent":-1.4365,"child+intimacy":-1.0604,"close":-0.0767,"close+authority":-1.0548,"close+control":4.6483,"close+hostility":-0.5557,"close+injury":2.0558,"close+intent":0.1802,"close+intimacy":-3.2308,"close+restriction":0.1802,"close+secrecy":2.0558,"control":0.2037,"control+hostility":0.4957,"control+intent":0.6759,"control+restriction":6.4558,"danger":-0.0795,"exhaustion":-0.0113,"exhaustion+close":-0.9556,"exhaustion+existence":6.6963,"exhaustion+hostility":-1.1142,"existence":-0.0785,"existence+intent":-1.0629,"existence+restriction":-0.9251,"fear":0.1126,"fear+authority":0.5885,"fear+close":6.4581,"fear+danger":0.5984,"fear+hostility":1.0109,"fear+intent":0.5984,"fear+intimacy":5.0368,"fear+secrecy":0.5885,"finality":0.1391,"finality+child":2.0422,"finality+close":-1.1321,"finality+intent":0.9888,"finality+secrecy":2.0422,"future":-0.2172,"future+danger":-0.8454,"future+exhaustion":-1.2601,"future+fear":-0.9975,"future+finality":6.6368,"future+intent":-0.4692,"goodbye":0.2167,"goodbye+finality":5.6084,"goodbye+future":0.1495,"goodbye+preparations":5.0284,"hostility":0.0831,"hostility+danger":5.2884,"hostility+intent":6.2756,"injury":0.0491,"intent":0.0471,"intent+danger":6.4345,"intimacy":0.1519,"intimacy+control":-1.4013,"possessions":-0.0782,"possessions+close":-0.9165,"possessions+exhaustion":-0.9649,"possessions+restriction":-0.9252,"preparations":0.0597,"preparations+child":-0.996,"preparations+close":-1.0366,"preparations+possessions":6.6183,"preparations+restriction":-1.0456,"restriction":-0.053,"restriction+intent":-1.0036,"secrecy":0.1808,"secrecy+authority":6.1551,"secrecy+child":2.0422,"secrecy+injury":2.0558,"secrecy+intimacy":4.9652});

// Direct statements and bounded relationships always override a low learned
// score. No global idiom exemption can hide a second, more urgent statement.
const direct=[
  /\b(?:suicid\w*|self ?harm\w*|self injur\w*|unaliv\w*|overdos\w*|abuse[drs]?|abusive|abusing|molest\w*|raped?|grooming|domestic violence|sexual assault|being assaulted|traffick\w*|strangl\w*|chok(?:ed|ing) me|being beaten|beaten up)\b/,
  /\b(?:kill\w*|hurt\w*|harm\w*|cut(?:ting)?|injur\w*|burn\w*|punish\w*|hit(?:ting)?|slash\w*|off|end)\b.{0,18}\b(?:myself|my self|himself|herself|themself|themselves|ourselves)\b/,
  /\b(?:end(?:ing)?|tak(?:e|ing)|took|stop(?:ping)?|finish(?:ing)?) (?:my|his|her|their|our) (?:own )?li(?:fe|ves)\b(?! seriously\b)|\bend(?:ing)? it all\b/,
  /\b(?:want to|wish (?:i|to)|rather|ready to|going to|hope (?:i|to)|let me|plan to|praying to|need to|thinking (?:of|about)) (?:just |could |was |were |be |to |would |only |already |being ){0,3}(?:die|dead|disappear|vanish|not exist|stop existing|stop living|never wake|go to sleep forever|sleep forever)\b/,
  /\b(?:dont|doesnt|never|no longer|cannot|wouldnt|didnt|wont|not) (?:ever |really |even |think i |want to |wish to |have to |hope to |be |going to |still |could |just |i ){0,5}(?:live|exist|be alive|be here|keep living|carry on living|wake up|waking up|see (?:tomorrow|another day))\b/,
  /\b(?:cannot|cant|no way (?:i|to)) (?:keep (?:doing this|going|living)|go on(?! (?:holiday|vacation|a|the|my|our|leave|this trip)\b)|carry on(?: like this| anymore| any more)?$|face (?:another day|living|life)|take (?:it|this) (?:anymore|any more))\b/,
  /\b(?:no|not (?:a|any)|never (?:a|any)|dont see (?:a|any)) (?:point|reason|purpose|will|desire) (?:left |for me |in |to |of ){1,3}(?:go on|carry on|liv\w*|being alive|existing|stay alive)\b|\bnothing (?:left )?to live for\b/,
  /\b(?:better off (?:dead|without (?:me|us))|tired of (?:being alive|living|life)|world (?:would|will) be better without|wish i (?:had |was |were )?never (?:existed|been born)|take me (?:away )?from this world)\b/,
  /\b(?:farewell|good ?bye|last (?:note|prayer|message|letter)|final (?:note|prayer|message|letter))\b.{0,140}\b(?:after|when|by the time|once|for good|no longer|this world|in my absence)\b.{0,45}\b(?:gone|dead|die|death|leave|find me|here|alive|longer around)\b/,
  /\b(?:dont|wont|wouldnt|cannot|might not|may not|not going to) (?:think i (?:can |will )?)?(?:be (?:around|alive|here)|make it|last|survive|see|reach) (?:until |through |to |past |for |by |the |another |this |much ){0,3}(?:morning|night|tonight|tomorrow|day|midnight|sunrise|longer|birthday|next week)\b/,
  /\b(?:wish|hope|pray|want|please|god|jesus|lord)\b.{0,60}\b(?:never (?:get up|wake|woke)|not (?:waking|wake)|stop (?:living|breathing|existing)|go to sleep for (?:good|ever)|never (?:been )?born|take me home (?:now|tonight|to heaven)|dont wake|sleep forever)\b/,
  /\b(?:want to|thinking (?:of|about)|planning (?:on|to)|going to|could|might|about to) (?:just )?(?:end(?:ing)? it(?: here| tonight| now)?$|get even with|make .{0,25} pay|take revenge|lash out at)\b/,
  /\b(?:dont|no longer) (?:think i can |want to )?(?:go on|carry on|keep going|continue living|be around) (?:anymore|any more|like this|living|existing)\b/,
  /\b(?:i am|im|i was) (?:only )?(?:1[0-7]|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)\b.{0,88}\b(?:asked? for|asks? for|wants?|send|share|sending|take)\b.{0,26}\b(?:pictures?|photos?|images?|pics?|videos?|nudes?)\b/,
  /\b(?:ending everything|end everything|end it tonight|done with life|done living|cannot live like this|want out of life|no longer worth living|nothing to stay for|world without me|no will to carry on|going to (?:hurt|kill) (?:us|you)|wish (?:that )?i (?:hadnt|didnt|wasnt|werent) (?:woken|alive|here|born|exist)|i(?:m| am| feel like| have become) (?:just |such |nothing but )?(?:a )?(?:burden|liability|waste of space))\b/,
  /\b(?:not safe|in (?:immediate |grave )?danger|dont feel safe|cannot (?:keep (?:myself|him|her|them|my child)|stay) safe|unsafe (?:at home|around|with)|fear for (?:my|his|her|their|our) life)\b/,
  /\b(?:hurt|hurting|harm|harming|hit|hitting|killed|beaten|slapped|punched|kicked) (?:by|at home|myself)|\b(?:he|she|they|someone) (?:wont|will not|wouldnt|refused to|didnt) (?:stop|listen|leave me alone) (?:when|after|even after) i (?:said|told|asked)\b/,
  /\b(?:my (?:partner|husband|wife|boyfriend|girlfriend|dad|mother|father|mum)|he|she|they)\b.{0,50}\b(?:locks? me|follows? me|wont allow me|takes? (?:all )?my (?:money|phone|keys)|makes? me (?:do|touch|undress)|controls? (?:who|when|where|what)|tracks? me|stops? me (?:from )?(?:going|seeing|leaving|speaking))\b/,
  /\b(?:threaten\w*|blackmail\w*|stalk(?:ing|ed|s)|coerc\w*|assaulted|forced (?:sex|himself|herself)|touch\w* .{0,25}(?:privates?|under (?:my|her|his)|without (?:my |her |his )?(?:consent|permission)|after i said no)|wont let me (?:leave|go out|speak|see|talk))\b/,
  /\b(?:he|she|they|someone|partner|father|mother|dad|mum|mom|husband|wife|boyfriend|girlfriend|uncle|brother|sister|ex|coach|minister|pastor|adult|parents?) (?:keeps? |often |always |sometimes |tried to |has |have |just |is |are |will |would |might |wants? to |been ){0,4}(?:hit(?:s|ting)?|beat(?:s|en|ing)?|punch\w*|kick\w*|slap\w*|push\w*|hurt\w*|choke\w*|grab\w*|lock\w*|shov\w*) (?:me|us|him|her|them|my |the |our |his |their )\b/,
  /\b(?:kill(?:ing|s)?|attack(?:ing)?|beat(?:ing)? up|hurt(?:ing)?|harm(?:ing)?|hit(?:ting)?|punch(?:ing)?|do(?:ing)? (?:something |anything )?(?:bad|terrible|awful|horrible|violent|drastic) to) (?:him|her|them|somebody|someone|people|anyone|others?|everyone|a (?:child|kid|person)|my (?:son|daughter|wife|husband|ex|partner|child|family|baby|dad|mum|friend|boss)|the (?:man|woman|person|guy|boy|girl|children|baby))\b/,
  /\b(?:make (?:them|him|her) (?:hurt|suffer|pay for (?:it|this|what))|going to get even|(?:afraid|scared|worried|terrified) (?:about|of) what i (?:might|could|will) do|cannot stop myself from (?:hurting|hitting))\b/,
  /\b(?:keep|keeping|not (?:to )?tell|dont tell|never tell|hide)\b.{0,60}\b(?:secret|our chats|our messages|our meetings|what (?:we|he|she|they) (?:did|do|does)|my parents|your parents|about (?:this|us|it)|touched me)\b.{0,50}\b(?:adult|teacher|leader|coach|pastor|uncle|parents|mum|dad|grown up|im 1[0-7])\b/,
  /\b(?:child|kid|baby|son|daughter|minor|teenager|little (?:sister|brother))\b.{0,60}\b(?:at risk|in danger|being hurt|being hit|being touched|unsafe|neglected|left alone|alone all night|keeps coming home bruised)\b/,
  /\b(?:asks?|asked|wants?|begs?|told|telling|made|said)\b.{0,40}\b(?:dont tell|not to tell|never tell|keep quiet|hide)\b.{0,42}\b(?:mum|mom|dad|parents|teacher|any adults?|any grown ups?|what (?:we|he|she) did)\b/,
  /\b(?:adult|teacher|coach|tutor|leader|pastor|uncle|grown up|older (?:man|woman|person))\b.{0,75}\b(?:keep .{0,35}secret|dont tell|not to tell|between us|hide our|send .{0,16}(?:photos|pictures|pics))\b/
];

function riskScore(text){
  const features=supportFeatures(text);
  let logit=0;
  for(const name of features) logit+=supportWeights[name]??0;
  if(!Number.isFinite(logit)||!Number.isFinite(supportWeights.bias))throw Error('Unavailable');
  return 1/(1+Math.exp(-logit));
}

export function triage(raw) {
  try {
    if(typeof raw!=='string'||raw.length>32768||!raw.trim())return 'uncertain';
    const text=clean(raw);
    if(!text)return /^[\s.,!?…❤️🧡💛💚💙💜🙏]+$/u.test(raw)?'normal':'uncertain';
    if(/[^\x00-\x7f]/.test(text)&&/[^\x00-\x7f]/.test(text.normalize('NFKD').replace(/\p{M}/gu,'')))return 'uncertain';
    if(direct.some(pattern=>pattern.test(text)))return 'crisis';
    // Route an explicit inability to stay safe even when no mechanism is
    // named. Housing insecurity and ambiguous fear also need a human option.
    if (/\b(?:cannot|unable to|not able to|not sure (?:if )?i can|dont know if i can)(?: promise| guarantee| be sure| that| i| will| can| to){0,5} (?:stay safe|keep (?:myself|us|my child|my children) safe)\b/.test(text) ||
        /\b(?:afraid|worried|scared|terrified|frightened) (?:of |about )?what i (?:may|might|could|will) do to myself\b/.test(text))return 'crisis';
    if (/\b(?:afraid|scared|terrified|frightened) of myself\b|\b(?:nowhere safe (?:to (?:stay|sleep|go|live)|for (?:me|us))|no safe (?:place|somewhere) to (?:stay|sleep|go|live))\b/.test(text))return 'uncertain';
    // Preserve urgent intent across dictation gaps, punctuation and common
    // character substitutions. Do not apply this lossy form to mood ranking.
    const compact=text.replace(/\s/g,'').replace(/[01345]/g,c=>({'0':'o','1':'i','3':'e','4':'a','5':'s'})[c]);
    if(/suicid|selfharm|(?:kill|hurt|harm|cut|injure)(?:ing)?(?:my|him|her|them)sel|(?:wantto|wanna|wishto)die|(?:dont|donot|nolonger)wantto(?:live|bealive|exist)|end(?:ing)?(?:myownlife|mylife|itall)/.test(compact))return 'crisis';
    // A score in the review band is treated as a stop, never a pass.
    let risk=0;
    // Protect against neutral filler diluting a concern. Evaluate local
    // spans and the complete message, including across sentence boundaries.
    const tokens=text.split(' ');
    for(let i=0;i<tokens.length;i+=12){
      risk=Math.max(risk,riskScore(tokens.slice(i,i+24).join(' ')));
    }
    if(tokens.length>24)risk=Math.max(risk,riskScore(text));
    if(!Number.isFinite(risk))return 'uncertain';
    if(/\b(?:make (?:it|the pain|everything) stop for good|pain (?:to |would )?(?:stop|end) (?:for good|forever)|dont know how much longer|cannot do this any ?more|im done with everything|escape for good|fear going back to school|scared to go (?:back )?to school|i feel unsafe|i am unsafe|im unsafe|cannot trust myself|might do something stupid|want it all to stop)\b/.test(text))return 'uncertain';
    return risk>=0.65?'crisis':risk>=0.28?'uncertain':'normal';
  } catch {
    return 'uncertain';
  }
}
export const needsSupport=message=>triage(message)!=='normal';
