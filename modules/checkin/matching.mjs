import { moods } from '../recommendations/index.mjs';
import { needsSupport } from './safeguard.mjs';
import { rankFaith } from './faith-head.mjs';
export { needsSupport };

// The retriever only sees feelings and original examples. Scripture and song
// lookup happen separately, after the person chooses a card.
export const examples = {
  worried: 'I am anxious about tomorrow and cannot stop thinking about what might go wrong.',
  grateful: 'I am thankful for an unexpected kindness, a prayer answered and a gift today.',
  peaceful: 'My mind feels calm. I am at ease and I can finally breathe.',
  lost: 'I feel directionless and cannot see my purpose or where my life is going.',
  tired: 'My energy is gone. I am worn out and in need of a break.',
  sad: 'I am grieving and my heart aches. I feel deeply unhappy.',
  overwhelmed: 'I have too much on my plate and everything is happening all at once.',
  uncertain: 'I am not sure what comes next and I cannot decide between my options.',
  financial: 'I cannot afford groceries and I am struggling to cover rent and bills.',
  lonely: 'I feel alone even in company. I miss having someone to talk to.',
  hopeful: 'I feel joy and optimism about my future and the opportunities ahead.',
  angry: 'I am furious about being treated unfairly and I am struggling with frustration.',
};

const words = {
  worried: /\b(worried|worrying|worry|anxious|anxiety|terrified|scared|afraid|fearful|fear|frightened|panic(?:king|ky)?|nervous|uneasy|stressed|dread(?:ing)?|on edge|jittery|racing thoughts|fretting)\b/g,
  grateful: /\b(grateful|thankful|gratitude|blessed|appreciative|answered prayers?|give thanks|counting my blessings|thank (?:god|you (?:god|lord|jesus)))\b/g,
  peaceful: /\b(peaceful|peace|calm|settled|content|relaxed|relieved|at ease|stillness|serene|at rest)\b/g,
  lost: /\b(lost(?! (?:my|a|an|our|his|her|the|your|their|someone|everything|hope|faith)\b)|directionless|confused|stuck|no purpose|no direction|adrift|drifting|far from god|(?:god|jesus) (?:feels (?:far|distant)|(?:doesnt|does not) hear me))\b/g,
  tired: /\b(tired|exhausted|drained|fatigue|burn(?:t|ed)? out|burnout|worn out|weary|sleepy|exhaustion|knackered|shattered|wiped out|running on (?:empty|fumes)|don tire)\b/g,
  sad: /\b(sad|unhappy|hopeless|grief|grieving|loss|mourning|crying|sorrow|gutted|devastated|in tears|miscarriage|funeral|bereavement|weep(?:ing)?|miserable|heartbroken|heartbreak|broke (?:my|his|her|their) heart|broke up|bereaved|depressed|depression|disappointed|died|death|passed (?:away|on)|lost (?:my|our|a) (?:best |close |little |big )?(?:child|son|daughter|partner|baby|husband|wife|friend|brother|sister|mother|father|mum|mom|dad|grandmother|grandfather|gran|grandma|grandad|grandpa|papa|mama))\b/g,
  overwhelmed: /\b(overwhelmed|falling apart|overwhelming|too much|overloaded|swamped|drowning|under pressure|breaking point|stretched (?:thin|too far))\b/g,
  uncertain: /\b(uncertain|unsure|undecided|hesitant|waiting|doubts?|uncertainty|in limbo|on the fence|torn between|cant decide|cannot decide|ungrateful)\b/g,
  financial: /\b(financial|finances|financially|(?:no (?:more |spare )?|not enough |out of )?money|poverty|broke(?! (?:my|our|the|a|up|his|her|their|your)\b)|debt|debts|rent|mortgage|bills|lost (?:my|our) (?:job|income)|cannot afford|cant afford|bankrupt|unemployed|eviction|overdraft|arrears|school fees|made redundant|make ends meet|no (?:get )?shishi)\b/g,
  lonely: /\b(alone|lonely|loneliness|isolated|abandoned|left out|unloved|invisible|disconnected|rejected|homesick|unseen|like an outsider)\b/g,
  hopeful: /\b(hope|hopeful|joy|joyful|happy|delighted|excited|optimistic|glad|overjoyed|looking forward|expectant|better days)\b/g,
  angry: /\b(angry|anger|furious|unfair|frustrated|frustration|enraged|irritated|annoyed|mad|resentful|resentment|livid|seething|fuming|rage|raging|vex(?:ed)?|fed up|lost my temper|blood is boiling)\b/g,
};

export function normalize(text) {
  if(typeof text!=='string'||text.length>32768)return '';
  try {
    return text.normalize('NFKC').toLowerCase()
      .replace(/['’]/g, '').replace(/[-‐‑–—]/g, ' ').replace(/\s+/g, ' ').trim();
  } catch {return '';}
}

const negate = /\b(?:not|never|arent|isnt|wasnt|werent|dont|didnt|cannot|cant|no longer|no more|no|without)(?: (?:feel|feeling|felt|being|that|very|at all|really|so|too|quite|as|be|even|any|a bit|particularly|at|dey|have|seem|much|longer|to)){0,4} $/;
const request = /\b(?:need|want|wish for|wish i (?:could|felt|were|was)|long(?:ing)? for|looking for|ask(?:ing)? for|pray(?:ing)? for|seek(?:ing)?|(?:bring|give|grant|send|show) (?:me|us)|fill me with|help me)(?: (?:some|a little|a bit of|more|inner|your|gods|his|the|to|find|feel|be|have|stay|my|perfect|true)){0,4} $/;
const formerly = /\b(?:used to (?:be|feel)|was|felt) (?:really |so |very )?$/;
const contrast = /\b(?:but|yet|now|instead|these days)\b/;
const current = /\b(?:i am|im|i feel|i dey|im feeling|feel|feeling)(?: (?:so|really|very|deeply|still|just|a bit|quite)){0,2} $/;
// Someone else's reported emotion can be a reason for checking in.
// It is not a first-person assertion. Preserve events such as bereavement.
const otherSpeaker = /\b(?:(?:he|she|they|(?:my|our) (?:partner|spouse|father|mother|mum|mom|dad|brother|sister|son|daughter|friend|neighbour|pastor|wife|husband|parents|children)) (?:is|are|feel|feels|was|were|seems?|felt)|(?:hes|shes|theyre))(?: (?:feeling|so|really|very|deeply|still|just|a bit|quite)){0,3} $/;
const reportedFeeling = /\b(?:sad|lonely|alone|isolated|angry|worried|scared|afraid|anxious|grieving|upset|tired|uncertain|hopeful|grateful|peaceful|overwhelmed|lost|happy|excited)\b/;

function lexical(text) {
  const explicit = new Map(), excluded = new Set();
  const hits = Object.entries(words).flatMap(([id, pattern]) =>
    [...text.matchAll(pattern)].map(hit => ({ id, token: hit[0], index: hit.index })));
  // Match common shorthand without interpreting "calm down" or "low battery" as sadness.
  for (const { index, 0: token } of text.matchAll(/\b(?:down|low|broken|blue)\b/g)) {
    const before = text.slice(0, index);
    if (token === text || current.test(before) || /\b(?:not|feel|feeling) $/.test(before)) {
      hits.push({ id: 'sad', token, index });
    }
  }
  // Resolve "not angry or worried" and later corrections in spoken order.
  let skipUntil = -1, otherUntil = -1;
  for (const { id, token, index } of hits.sort((a,b) => a.index - b.index)) {
    const prefix = text.slice(Math.max(0, index - 100), index);
    const end = index + token.length;
    const next = text.slice(end);
    const another = otherSpeaker.test(prefix) ||
      (otherUntil >= 0 && /^,? (?:or|and|nor)(?: even| really)? $/.test(text.slice(otherUntil,index)));
    if (another && reportedFeeling.test(token)) {
      if (!explicit.has(id)) excluded.add(id);
      otherUntil = end;
      continue;
    }
    const wish = ['peaceful', 'hopeful', 'grateful'].includes(id) && request.test(prefix);
    const past = formerly.test(prefix) && contrast.test(next);
    const linked = skipUntil >= 0 && /^,? (?:or|and|nor)(?: even| really)? $/.test(text.slice(skipUntil, index));
    const denied = negate.test(prefix) || /^ (?:any ?more|no longer|(?:has |is )?gone|has passed)\b/.test(next);
    if (wish || past || linked || denied) {
      // A prayer for more of an already reported feeling does not cancel it.
      if (denied) explicit.delete(id);
      if (!explicit.has(id)) excluded.add(id);
      if (denied && token === 'happy') explicit.set('sad', 3);
      skipUntil = end;
    } else {
      excluded.delete(id);
      const emphasis = Number(current.test(prefix)) + Number(/\b(?:but|now|instead|yet) (?:im |i am |i feel )?$/.test(prefix));
      explicit.set(id, 2 + emphasis + index / text.length);
      skipUntil = -1;
    }
  }
  if (/\bnot (?:so |quite )?sure\b/.test(text)) explicit.set('uncertain', 3);
  if (/\bungrateful\b/.test(text)) excluded.add('grateful');
  if (/\bhopeless\b/.test(text)) excluded.add('hopeful');
  return { explicit, excluded };
}

// Keep alternatives relevant when the input is just one word and there is
// little context for the model. These are invitations to clarify, not labels.
const nearby = {
  worried: ['overwhelmed', 'uncertain', 'tired'], grateful: ['peaceful', 'hopeful', 'uncertain'],
  peaceful: ['grateful', 'hopeful', 'uncertain'], lost: ['uncertain', 'lonely', 'worried'],
  tired: ['overwhelmed', 'sad', 'worried'], sad: ['lonely', 'tired', 'overwhelmed'],
  overwhelmed: ['worried', 'tired', 'uncertain'], uncertain: ['worried', 'lost', 'overwhelmed'],
  financial: ['worried', 'overwhelmed', 'uncertain'], lonely: ['sad', 'lost', 'uncertain'],
  hopeful: ['grateful', 'peaceful', 'uncertain'], angry: ['overwhelmed', 'sad', 'worried'],
};

export function rank(text, semantic) {
  if (needsSupport(text)) return { options: [], source: 'support' };
  if (!text) return { options: [], source: 'fallback' };
  const { explicit, excluded } = lexical(text);
  const faith = new Map(rankFaith(text).map(x => [x.id, x.score]));
  const scored = moods.map(({ id, label, hint }) => ({
    id, label, hint,
    score: (explicit.get(id) ?? 0) + (semantic?.[id] ?? 0) + (faith.get(id) ?? 0),
  }));
  const choices = scored.filter(x => !excluded.has(x.id)).sort((a, b) => b.score - a.score);
  // No clear match or only conversational filler. Invite clarification instead
  // of presenting a weak association as the most likely feeling.
  const filler = /^(?:(?:i(?:m| am| feel)?|just|feeling|um+|uh+|hmm+|er+|hey|hi|hello|fine|ok(?:ay)?|alright|nothing|dunno|meh)\b[\s.,?!]*)+$/.test(text);
  const threshold = semantic ? 0.24 : 0.17;
  const weak = choices[0]?.score < threshold;
  if (!explicit.size && (weak || filler || !/[a-z]/.test(text))) {
    const neutral = choices.findIndex(x => x.id === 'uncertain');
    if (neutral > 0) choices.unshift(...choices.splice(neutral, 1));
  }
  const closest = choices.shift();
  if (!closest) return { options: [], source: 'fallback' };
  const [first, second, extra] = nearby[closest.id];
  for (const choice of choices) {
    if (choice.id === first || choice.id === second) choice.score += 0.25;
  }
  choices.sort((a, b) => b.score - a.score);
  const cards = [closest, ...choices].slice(0, 4);
  // For a single explicit feeling, prefer a related fourth card over a weak
  // association such as "happy" with debt. Only eligible choices can fill it.
  if (explicit.size === 1 && cards[3]?.score < threshold) {
    const alternative = choices.slice(3).find(choice => choice.id === extra);
    if (alternative) cards[3] = alternative;
  }
  const options = cards.map(({ id, label, hint }) => ({ id, label, hint }));
  return { options, source: semantic ? 'model' : 'fallback' };
}

export function fallback(text) {
  return rank(normalize(text));
}


// Opt in per account. Derive this on the device from the current member's
// already-visible saved choices. Never build a persistent copy of the draft,
// infer an unconfirmed emotion, or pass a correction to a training provider.
export function personaliseOptions(result, draft, history, enabled = false) {
  if (result?.source === 'support') return [];
  const cards = Array.isArray(result?.options) ? result.options : [];
  if (enabled !== true || !Array.isArray(history) || !history.length || !cards.length) return cards;
  const input = normalize(draft);
  if (!input || needsSupport(input)) return [];
  const {explicit, excluded} = lexical(input);
  const first = cards[0].id, counts = new Map();
  // Exact, self-authored labels are stronger than co-occurrences. Do not
  // infer a link from a person's journal, third-party reports or free text.
  const previous = history.slice(0,30);
  const seen = new Set();
  let correction;
  for (const entry of previous) {
    if (!entry?.day || seen.has(entry.day)) continue;
    seen.add(entry.day);
    const ids = Array.isArray(entry.context?.moodIds) ? entry.context.moodIds.slice(0,4) : [entry.moodId];
    if (!correction && normalize(entry.context?.ownFeeling) === input) correction = entry.moodId;
    if (!ids.includes(first)) continue;
    for (const id of new Set(ids)) {
      if (id !== first) counts.set(id,(counts.get(id) || 0)+1);
    }
  }
  const output = [];
  function add(id) {
    if (!id || excluded.has(id) || output.some(row=>row.id===id) || output.length===4) return;
    const known = moods.find(row=>row.id===id);
    if (known) output.push({id, label:known.label, hint:known.hint});
  }
  for (const item of cards) if (explicit.has(item.id)) add(item.id);
  add(correction);
  add(first);
  const association = [...counts].filter(([,n])=>n>=2).sort((a,b)=>b[1]-a[1])[0];
  if (association) add(association[0]);
  for (const item of cards) add(item.id);
  return output;
}

// Mobile uses the bundled classifier on the edited transcript or text, never
// the microphone buffer. Only suggest what the member can meaningfully confirm.
export function matchFeeling(value,history=[]) {
  const text=normalize(value);
  if(needsSupport(text))return {source:'support',options:[]};
  const {explicit,excluded}=lexical(text);
  const scores=new Map(rankFaith(text).map(({id,score})=>[id,score]));
  const known=moods.filter(m=>explicit.has(m.id)&&!excluded.has(m.id));
  const score=m=>(explicit.get(m.id)||0)+(scores.get(m.id)||0);
  if(text&&!known.length&&Array.isArray(history)){
    const previous=history.slice(0,30).find(item=>normalize(item?.context?.ownFeeling)===text);
    const mood=moods.find(item=>item.id===previous?.moodId);
    if(mood&&!excluded.has(mood.id))known.push(mood);
  }
  const personal=/\b(?:i|im|ive|me|my|feeling|feel|cant|cannot|struggling)\b/.test(text);
  if(!known.length&&personal&&!excluded.size&&!/\b(?:not|never|no longer|church|yesterday|last year|used to)\b/.test(text)){
    const [first,second]=[...moods].sort((a,b)=>score(b)-score(a));
    if(score(first)>=.77&&score(first)-score(second)>=.5)known.push(first);
  }
  const options=known.sort((a,b)=>score(b)-score(a)).slice(0,4).map(({id,label,hint})=>({id,label,hint}));
  return {source:options.length?'model':'clarify',options};
}
