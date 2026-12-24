import { readings } from './pairings.mjs';
import { moods } from './catalogue.mjs';
import { localMedia } from './service.mjs';
import { localMoment, momentFor } from './moments.mjs';
import { prayerTopic } from './topic-head.mjs';

// These are original pastoral prompts and paraphrased themes. The provider's
// verse text, titles, artist data, song lyrics and raw check-in never enter a prompt.
const openings = {
  worried: ['Father, the same worries keep coming back.', 'Jesus, I am finding it hard to quiet my thoughts.'],
  grateful: ['Father, I want to stop and thank you.', 'Jesus, something good has caught my attention today.'],
  peaceful: ['Jesus, thank you for this quiet moment in your presence.', 'Father, I welcome the peace I feel here with you.'],
  lost: ['Lord, I wish I could see the way ahead.', 'Jesus, I need direction and I am ready to listen.'],
  tired: ['Jesus, I have so little energy left for today.', 'Father, I bring you my weariness just as it is.'],
  sad: ['Father, I feel the weight of sadness today.', 'Jesus, I want to be honest with you about the hurt.'],
  overwhelmed: ['Father, so many things seem to need me at once.', 'Jesus, I hardly know where to begin today.'],
  uncertain: ['Jesus, I have questions I cannot answer on my own.', 'Father, I bring you the uncertainty of this moment.'],
  financial: ['Father, I am feeling the strain of making ends meet.', 'Jesus, you know what these money worries mean to me.'],
  lonely: ['Jesus, I miss the comfort of feeling close to someone.', 'Father, I long to feel known and welcomed.'],
  hopeful: ['Father, I am glad to feel hope rising in me.', 'Jesus, I can imagine new possibilities for the days ahead.'],
  angry: ['Jesus, I feel the strength of my anger.', 'Father, I bring you the frustration I am carrying.']
};

// Two further openings for each feeling support renewal without storing
// check-ins or fetching a remote model.
const invocations = {
  worried:['Lord, my thoughts keep circling what could happen.', 'God, you know the fears I carry into this day.'],
  grateful:['Jesus, let me savour this moment of gratitude.', 'Lord, I have something to thank you for today.'],
  peaceful:['Lord, let me rest here in the peace you give.', 'God, I am grateful for this quietness within me.'],
  lost:['Father, I am unsure which way to turn from here.', 'God, I bring my need for direction to you.'],
  tired:['Lord, I come to you with very little left.', 'God, I need your kindness in my tiredness.'],
  sad:['God, I come to you with a heavy heart.', 'Lord, let me speak plainly to you about my sadness.'],
  overwhelmed:['Jesus, I am struggling to carry all of this.', 'God, even sorting through my thoughts feels like a lot.'],
  uncertain:['Lord, I cannot yet see how things will turn out.', 'God, I am living with so many unanswered questions.'],
  financial:['Lord, you know how hard it is to cover my needs.', 'God, I bring my worries about money to you.'],
  lonely:['Father, I miss the comfort of feeling understood.', 'Lord, I ask you to meet me in my loneliness.'],
  hopeful:['Jesus, I can feel a little hope growing in me.', 'God, thank you for this glimpse of what might be possible.'],
  angry:['Lord, you see the anger I am trying to put into words.', 'Jesus, I need your wisdom while I am angry.']
};

const situations = {
  work: ['work', 'Please be near in the things I face at work.'],
  provision: ['everyday expenses', 'You know the cost of the things I need each day.'],
  faith: ['faith', 'Meet me where I am in my faith today.'],
  home: ['family', 'I bring my family to you, with all that is on my heart.'],
  friendship: ['friendship', 'I hold my friendships before you.'],
  health: ['health', 'I bring these matters of health into your care.'],
  bereavement: ['grief', 'Give me space to remember and to grieve in my own time.'],
  study: ['education', 'Please be with me in my studies.'],
  change: ['a change of place', 'Walk with me through this season of change.']
};

// [theme of the selected passage, biblical prayer, practice, two guided endings]
const plans = {
  worried: ['refuge in trouble', 'Matthew 26:39', 'surrender',
    'Give me shelter as I tell you what I long for. Help me entrust the outcome to you.',
    'Be the place I can turn to with my fears. Let me leave tomorrow in your hands.'],
  'worried-2': ['comfort amid racing thoughts', 'Mark 14:36', 'surrender',
    'Hear my request beneath all this noise. Let your comfort reach the places where my thoughts run ahead.',
    'Help me name what frightens me and receive your comfort, even while I wait for an answer.'],
  grateful: ['lasting kindness', 'John 11:41–42', 'thanksgiving',
    'Thank you for hearing me and for the kindness I have seen. Help me pass it on with an open hand.',
    'You listened when I had few words. Help me recognise the ways your kindness has reached me.'],
  'grateful-2': ['shared joy', 'Luke 10:21', 'thanksgiving',
    'Thank you for the joy of sharing good news. Help me celebrate with those who have stood beside me.',
    'Help me notice the people who made this moment possible and tell them what they mean to me.'],
  peaceful: ['peace through trust', 'John 17:20–23', 'unity',
    'As I trust you, let this peace shape my conversations. Draw me closer to those who need a listening ear.',
    'Teach me to carry this stillness into my relationships and to listen with a patient heart.'],
  'peaceful-2': ['rest and safety', 'Luke 23:46', 'trust',
    'I place this day in your care. Help me set aside unfinished things and receive the gift of sleep.',
    'As I settle down to rest, help me leave the needs of tomorrow with you.'],
  lost: ['light for the next step', 'Acts 1:24–25', 'guidance',
    'You know my heart. Show me one faithful step I can take while the rest of the way is unclear.',
    'Help me listen for your wisdom and recognise the next small choice that honours you.'],
  'lost-2': ['learning to choose wisely', 'Acts 1:24–25', 'guidance',
    'As I weigh my choices, show me whose counsel to seek. Teach me to recognise a good path.',
    'Keep me open to instruction. Give me the patience to consider why each choice matters to me.'],
  tired: ['rest with Jesus', 'Matthew 6:11', 'daily needs',
    'Give me what I need for this day. Help me put down what can wait and accept the rest you offer.',
    'Let me receive your rest without having to earn it. Give me enough strength for what matters today.'],
  'tired-2': ['strength in weakness', 'Ephesians 3:14–16', 'strength',
    'Please renew me inwardly and give me the courage to let someone else share the work I am carrying.',
    'Strengthen me for the care I give to others. Help me welcome care for myself too.'],
  sad: ['a wounded heart', 'Mark 14:36', 'lament',
    'Tend gently to the part of me that aches. Stay close while I find words for what hurts.',
    'Hear the things I cannot say aloud. Give me room to feel this sorrow in your presence.'],
  'sad-2': ['tears remembered', 'Matthew 26:39', 'lament',
    'Hold the memories that make me cry. Please be near as I learn to live with what I miss.',
    'I trust you with the tears I have tried to hide. Let me remember with tenderness today.'],
  overwhelmed: ['entrusting burdens to God', 'Luke 23:46', 'trust',
    'Help me place these burdens in your care and recognise one thing I can ask someone to share.',
    'I place myself in your hands. Help me receive support with the things I cannot manage alone.'],
  'overwhelmed-2': ['steady ground', 'Acts 4:29', 'courage',
    'Give me steady ground beneath my feet and courage to choose the first task that really needs me.',
    'When everything feels urgent, help me stand firm and ask for time to think before I act.'],
  uncertain: ['trusting God when afraid', 'Mark 14:36', 'surrender',
    'Help me tell you honestly what I hope will happen and trust you with what I cannot control.',
    'Keep me company while the future is unclear. I leave the answer I hope for with you.'],
  'uncertain-2': ['courage while waiting', 'Acts 4:29', 'courage',
    'Give me courage for the next conversation and patience to wait for what I cannot hurry.',
    'While I wait for news, strengthen my heart to do the good that is within reach today.'],
  financial: ['care for daily needs', 'Luke 11:3', 'provision',
    'Please provide for today and guide my decisions. Help me ask for practical support without shame.',
    'Lead me towards help I can trust. Give me wisdom as I decide what needs attention first.'],
  'financial-2': ['food for today', 'Matthew 6:11', 'provision',
    'Please provide food for our table. Show me where I can turn for help and give me courage to receive it.',
    'I ask for enough to eat today, for my household and for others facing the same need.'],
  lonely: ['closeness in pain', 'John 17:11', 'belonging',
    'Be near in this loneliness and help me begin one honest conversation with someone I trust.',
    'Draw me close when I feel forgotten. Help me find a place where I can both give and receive friendship.'],
  'lonely-2': ['compassion in isolation', 'John 17:20–23', 'belonging',
    'Help me find a welcome among people I can trust and notice others who feel left out.',
    'Have mercy on me in this isolation. Give me the courage to make one small connection today.'],
  hopeful: ['hope through faith', 'Romans 15:13', 'hope',
    'Let your Spirit deepen this hope. May the joy I feel become encouragement for someone else.',
    'As I trust you with my plans, let joy and peace take root in me and reach the people around me.'],
  'hopeful-2': ['hope while waiting', 'Luke 10:21', 'thanksgiving',
    'Thank you for the chance to begin again. Give me patience to learn as I take the next step.',
    'Thank you for renewing my hope. Help me hold my plans lightly and wait for the right time.'],
  angry: ['listening before speaking', 'Matthew 6:12', 'mercy',
    'Have mercy on me. Help me listen carefully, name what was wrong and speak without causing harm.',
    'Help me slow down enough to listen. Give me words that are both honest and kind, and room to step away.'],
  'angry-2': ['guarding speech', 'Matthew 6:13', 'restraint',
    'Help me resist the urge to wound someone with my words. Give me a clear and steady voice to set a boundary.',
    'Guide my words while I decide how to reply. Help me choose a safe moment to speak honestly.'],
  'worried-3': ['bringing requests with gratitude', 'John 11:41–42', 'thanksgiving',
    'Thank you for listening before I have found the right words. Let me name one worry and one gift in the same breath.',
    'Help me tell you what I need. Thank you for hearing even the requests I find hard to put into words.'],
  'grateful-3': ['gratitude in hard circumstances', 'Luke 10:21', 'thanksgiving',
    'Please help me receive the good without hiding what still hurts. Thank you for being here in both.',
    'I want to notice small kindnesses as I walk through this. Teach me to say thank you without rushing past the hard parts.'],
  'peaceful-3': ['the peace Jesus gives', 'John 17:11', 'trust',
    'Help me carry this gift of peace into the things I cannot predict. Keep my heart close to yours.',
    'Thank you for offering your peace. As things change around me, help me remember I can return to you.'],
  'lost-3': ['asking God for wisdom', 'Ephesians 1:16–17', 'guidance',
    'I can ask you for wisdom before I know which way to go. Help me admit what I do not understand and listen well.',
    'Give me wisdom to see what matters here. Help me ask a better question before I make a decision.'],
  'tired-3': ['making time for rest', 'Matthew 6:11', 'daily needs',
    'Please make room in my day for a quiet pause. Help me notice when I need a meal or a few minutes away.',
    'Let me hear your invitation to step aside for a little while. Please help me find the time and support to rest.'],
  'sad-3': ['comfort for those who mourn', 'Matthew 26:39', 'lament',
    'You see what this loss means to me. Let me mourn at my own pace and recognise comfort when it comes.',
    'Help me speak honestly about what I miss. Please keep me company in the moments when the sadness returns.'],
  'overwhelmed-3': ['carrying burdens together', 'John 17:20–23', 'unity',
    'Please show me one burden I could share. Bring someone to mind who might be willing to listen and help.',
    'Let us learn to ask each other for help. Give me the words to say where the load has become too heavy.'],
  'uncertain-3': ['trust beyond understanding', 'Luke 23:46', 'trust',
    'When I cannot make sense of things, help me lean on you. I entrust the unanswered questions to your care.',
    'Teach me to trust you with what is still unclear. Give me patience when I reach the limit of my understanding.'],
  'financial-3': ['generosity within our means', 'Matthew 6:11', 'provision',
    'You know what I have and what I need. Help me recognise the care I can offer without neglecting my own needs.',
    'Please provide what is needed today. Give me freedom to be honest about my limits when I want to help.'],
  'lonely-3': ['encouraging one another', 'John 17:20–23', 'unity',
    'Show me a way to meet people who welcome me as I am. Help us encourage each other in ordinary acts of kindness.',
    'Please guide me towards a community where I can belong. Help me notice someone who might welcome a word of encouragement.'],
  'hopeful-3': ['holding on to hope in prayer', 'Ephesians 3:14–16', 'strength',
    'Please give me strength to keep praying when progress is slow. Help me enjoy this small beginning and be patient with the rest.',
    'Let this hope keep bringing me back to you. Give me patience through the difficult days and joy in each small step.'],
  'angry-3': ['responding to anger without harm', 'Matthew 6:13', 'restraint',
    'Help me pause before acting on this anger. Show me a safe way to name the hurt and make space for peace tonight.',
    'Give me the courage to set a boundary without seeking revenge. Let me find enough quiet to think clearly about what comes next.']
};

function approved(selection) {
  const row = readings.find(item => item.id === selection?.id && item.ref === selection?.ref);
  if (!row) throw new TypeError('Confirm a feeling and passage first.');
  return row;
}

function topicFor(selection) {
  const topic=selection.prayerTopic;
  return typeof topic==='string' && (Object.hasOwn(situations, topic) || momentFor(topic)) ? topic : '';
}

function confirmed(reading, ids) {
  const known = [reading];
  if (Array.isArray(ids)) for (const id of new Set(ids.slice(0, moods.length))) {
    const extra = moods.find(mood => mood.id === id);
    if (extra && extra.id !== reading.id && known.length < 4) known.push(extra);
  }
  return known;
}

export function readingReason(selection) {
  const row = approved(selection);
  const [theme,example] = plans[row.key];
  const feelings=confirmed(row,selection.moodIds).map(m=>m.label.toLowerCase());
  const joined=feelings.length < 3 ? feelings.join(' and ') : feelings.slice(0,-1).join(', ')+' and '+feelings.at(-1);
  return 'You chose '+joined+'. '+row.ref+' speaks of '+theme+'. '+examples[example];
}

// Short phrases let us acknowledge mixed feelings without assuming that
// every check-in has a single cause or a single desired outcome.
const also = {
  worried: 'the worries on my mind', grateful: 'my gratitude', peaceful: 'the peace I feel',
  lost: 'my need for direction', tired: 'my tiredness', sad: 'my sadness',
  overwhelmed: 'the weight of it all', uncertain: 'my unanswered questions',
  financial: 'the pressure on my finances', lonely: 'my loneliness',
  hopeful: 'the hope I feel', angry: 'my anger'
};

// Original summaries of the prayer practice in each example, with no direct
// Bible quotations. A reference alone leaves a small model guessing.
const examples = {
  'Matthew 26:39': 'Jesus names the relief he longs for and entrusts the outcome to his Father.',
  'Mark 14:36': 'Jesus addresses the Father intimately and speaks honestly about his distress.',
  'John 11:41–42': 'Jesus thanks his Father for listening before the outcome is visible.',
  'Luke 10:21': 'Jesus rejoices and thanks the Father for what ordinary people can see.',
  'John 17:20–23': 'Jesus asks for his followers to grow in unity and love.',
  'Luke 23:46': 'Jesus entrusts himself to his Father in a moment of suffering.',
  'Acts 1:24–25': 'The disciples ask God, who knows each heart, to guide their choice.',
  'Matthew 6:11': 'Jesus teaches his disciples to ask for what they need today.',
  'Ephesians 3:14–16': 'Paul asks the Father for inner strength through the Spirit.',
  'Acts 4:29': 'The believers speak of the threats they face and ask for courage.',
  'Luke 11:3': 'Jesus teaches a daily request for food in the company of others.',
  'John 17:11': 'Jesus asks his Father to keep his friends together.',
  'Romans 15:13': 'Paul asks for joy, peace and hope through the Holy Spirit.',
  'Matthew 6:12': 'Jesus teaches his disciples to seek and extend forgiveness.',
  'Matthew 6:13': 'Jesus teaches his disciples to ask for help resisting temptation.',
  'Ephesians 1:16–17': 'Paul gives thanks for others and asks God to give them wisdom.'
};

export function preparePrayer(selection, draft = '', options = {}) {
  const reading = approved(selection);
  const topic = options.clearTopic ? '' : draft ? localMoment(draft) || prayerTopic(draft) : topicFor(selection);
  const moment = momentFor(topic);
  const feelings = confirmed(reading, options.moodIds ?? selection.moodIds);
  const details = feelings.slice(1,4).map(row => also[row.id]);
  const list = details.length < 3 ? details.join(' and ') : details.slice(0,-1).join(', ') + ' and ' + details.at(-1);
  const extra = list ? 'I also bring you ' + list + '.' : '';
  const [, pattern, practice, first, second] = plans[reading.key];
  const lines = [...openings[reading.id], ...invocations[reading.id]];
  // Keep a suggestion stable across reopens, without retaining members' words.
  const seed=[reading.key,topic,...feelings.map(item=>item.id)].join('/');
  const starts=Array.from(seed).reduce((n,c)=>(n*31+c.codePointAt(0))%lines.length,0);
  const ends=[first,second].sort((a,b)=>Number(options.previous?.includes(a))-Number(options.previous?.includes(b)));
  // A deliberate refresh can change both the opening and the petition.
  const recent=new Set([options.previous,...(Array.isArray(options.recent) ? options.recent.slice(0,6) : [])]);
  const prayers=[];
  for (const ending of ends) {
    for (let i=0; i<lines.length; i++) {
      const begin=lines[(starts+i)%lines.length];
      const phrase=moment?.words.find(line=>!options.previous?.includes(line)) || situations[topic]?.[1];
      const prayer=[begin,extra,phrase,ending,'Amen.'].filter(Boolean).join(' ');
      const length=prayer.split(/\s+/).length;
      if (length>=25 && length<=65) prayers.push({begin,prayer});
    }
  }
  const selected=prayers.find(p=>!recent.has(p.prayer) && !options.previous?.startsWith(p.begin))
    || prayers.find(p=>!recent.has(p.prayer)) || prayers.find(p=>p.prayer!==options.previous);
  if (!selected) throw new TypeError('Unable to prepare this prayer.');
  return {
    prayer:selected.prayer, prayerPattern:pattern, prayerPractice:practice, prayerTopic:topic,
    prayerSource:'Guided prayer', moodIds:feelings.map(row=>row.id)
  };
}

// The model receives only identifiers resolved against author-controlled fields.
// Reconstruct them rather than trusting fields from storage or the UI.
export function prayerContext(selection) {
  const reading = approved(selection);
  const [theme, example, practice] = plans[reading.key];
  const topic=topicFor(selection), moment=momentFor(topic);
  return {
    feeling: reading.label, additionalFeelings: confirmed(reading, selection.moodIds).slice(1).map(row => row.label),
    circumstance: moment?.title || situations[topic]?.[0] || '',
    ...(moment ? {situationRule:moment.boundaries} : {}),
    passage: reading.ref, theme, example, practice, pattern: examples[example]
  };
}

// Human-defined themes refer to local reading IDs. No Spotify content goes
// through the topic model. Actual playback uses each listener's own account.
const themes = {
  worried: ['shelter','trust','comfort'], 'worried-2': ['rest','trust','comfort'],
  grateful: ['thanks','kindness','joy'], 'grateful-2': ['thanks','joy'],
  peaceful: ['peace','rest','trust'], 'peaceful-2': ['rest','shelter','peace'],
  lost: ['guidance','trust'], 'lost-2': ['guidance','trust','courage'],
  tired: ['rest','peace'], 'tired-2': ['strength','shelter','need'],
  sad: ['comfort','shelter','trust'], 'sad-2': ['comfort','strength'],
  overwhelmed: ['rest','trust','comfort'], 'overwhelmed-2': ['shelter','strength','courage'],
  uncertain: ['trust','courage'], 'uncertain-2': ['courage','trust','hope'],
  financial: ['need','trust','thanks'], 'financial-2': ['need','guidance','trust'],
  lonely: ['comfort','shelter'], 'lonely-2': ['comfort','kindness'],
  hopeful: ['hope','joy','peace'], 'hopeful-2': ['hope','courage','trust'],
  angry: ['need','peace','mercy'], 'angry-2': ['mercy','guidance','peace'],
  'worried-3': ['thanks','trust','peace'], 'grateful-3': ['thanks','comfort','trust'],
  'peaceful-3': ['peace','trust','comfort'], 'lost-3': ['guidance','strength','trust'],
  'tired-3': ['rest','comfort','need'], 'sad-3': ['comfort','hope','kindness'],
  'overwhelmed-3': ['kindness','strength','need'], 'uncertain-3': ['trust','guidance','hope'],
  'financial-3': ['kindness','need','guidance'], 'lonely-3': ['kindness','joy','comfort'],
  'hopeful-3': ['hope','strength','courage'], 'angry-3': ['peace','mercy','courage']
};
// Original editorial descriptors for the *song*, maintained separately
// from passage themes. No lyric, cover image or Spotify API text is used
// as a model input. A shared theme is not a claim of a direct quotation.
const songThemes = {
  worried:['shelter','peace','trust'], 'worried-2':['trust','rest'], 'worried-3':['comfort','trust','kindness'],
  grateful:['thanks','joy'], 'grateful-2':['thanks','kindness'], 'grateful-3':['thanks','trust','comfort'],
  peaceful:['peace','trust','courage'], 'peaceful-2':['peace','trust','comfort'], 'peaceful-3':['peace','rest','trust'],
  lost:['guidance','trust','hope'], 'lost-2':['trust','strength'], 'lost-3':['guidance','strength','trust'],
  tired:['rest','peace'], 'tired-2':['strength','shelter','trust'], 'tired-3':['comfort','rest','mercy'],
  sad:['comfort','trust','thanks'], 'sad-2':['comfort','shelter','strength'], 'sad-3':['comfort','hope','trust'],
  overwhelmed:['rest','trust','peace'], 'overwhelmed-2':['shelter','mercy','comfort'], 'overwhelmed-3':['kindness','strength','shelter'],
  uncertain:['trust','hope','courage'], 'uncertain-2':['trust','hope'], 'uncertain-3':['trust','guidance'],
  financial:['trust','need','comfort'], 'financial-2':['guidance','hope','trust'], 'financial-3':['kindness','need','guidance'],
  lonely:['comfort','shelter','courage'], 'lonely-2':['kindness','comfort','mercy'], 'lonely-3':['kindness','joy','comfort'],
  hopeful:['hope','joy','mercy'], 'hopeful-2':['hope','courage','trust'], 'hopeful-3':['hope','strength','trust'],
  angry:['need','mercy','strength'], 'angry-2':['mercy','guidance','peace'], 'angry-3':['mercy','peace','courage']
};
const themeWords = {
  need:'daily needs', thanks:'gratitude', shelter:'finding refuge', rest:'rest', trust:'trust',
  strength:'strength', hope:'hope', guidance:'guidance', comfort:'comfort', peace:'peace', joy:'joy',
  courage:'courage', kindness:'kindness', mercy:'mercy'
};
const extraThemes = {
  work: 'guidance', study: 'guidance', health: 'strength', change: 'courage', faith: 'trust',
  friendship: 'kindness', home: 'peace', provision: 'need', bereavement: 'comfort'
};
const practiceThemes = {
  surrender: 'trust', thanksgiving: 'thanks', unity: 'peace', trust: 'trust', guidance: 'guidance',
  'daily needs': 'need', strength: 'strength', lament: 'comfort', courage: 'courage',
  provision: 'need', belonging: 'comfort', hope: 'hope', mercy: 'mercy', restraint: 'peace'
};

// An edit can influence the music. Only local theme labels are derived from
// the prayer, and no prayer words or provider data enter a search string.
const prayerThemes = {
  trust: /\b(?:trust|entrust|surrender|faith)\b/, thanks: /\b(?:grateful|gratitude|thanks?)\b/,
  strength: /\b(?:strength\w*|strong|renew\w*)\b/, hope: /\bhope\w*\b/,
  guidance: /\b(?:guide|guidance|lead|direction|wisdom)\b/, comfort: /\b(?:comfort\w*|tears?|grie\w*)\b/,
  peace: /\b(?:peace\w*|calm|stillness)\b/, joy: /\b(?:joy\w*|celebrat\w*|rejoic\w*)\b/,
  courage: /\b(?:courage\w*|brave\w*)\b/, shelter: /\b(?:refuge|shelter|safety)\b/,
  need: /\b(?:needs?|provide|bread|food|provision)\b/, kindness: /\b(?:kind\w*|friend\w*|share)\b/,
  mercy: /\b(?:mercy|forgiv\w*|grace)\b/, rest: /\b(?:rest|sleep|pause)\b/
};

export function songSuggestions(selection) {
  const picked = approved(selection);
  const wanted = themes[picked.key];
  const emphasis = momentFor(topicFor(selection))?.theme || extraThemes[topicFor(selection)];
  const prayer = practiceThemes[plans[picked.key][2]];
  const ids = confirmed(picked, selection.moodIds).map(row => row.id);
  const text = typeof selection.prayer === 'string' ? selection.prayer.slice(0,700).toLowerCase() : '';
  const voiced = Object.keys(prayerThemes).filter(theme => prayerThemes[theme].test(text));
  const selected = new Set(ids.flatMap(id=>themes[id]));
  const used = new Set([picked.song]);
  const artists=new Set([picked.artist]);
  const candidates = readings.filter(item=>item.key!==picked.key).map(item=>{
    const tags=songThemes[item.key];
    const shared=tags.filter(tag=>wanted.includes(tag));
    if (!shared.length) return null;
    const words=tags.filter(tag=>voiced.includes(tag));
    const feelings=tags.filter(tag=>selected.has(tag));
    const exact=shared.find(tag=>voiced.includes(tag));
    const reason=exact ? 'Prayer and passage · '+themeWords[exact]
      : 'Passage theme · '+themeWords[shared[0]];
    const score=shared.length*3+words.length*2+Number(!!exact)*3+feelings.length+
      Number(tags.includes(prayer))+Number(tags.includes(emphasis))*2+
      Number(ids.includes(item.id))*2;
    return {item,score,reason};
  }).filter(Boolean).sort((a,b)=>b.score-a.score);
  const result=[];
  // Vary artists when several equally relevant recordings are available.
  for (const diverse of [true,false]) for (const {item,reason} of candidates) {
    if (result.length===4) return result;
    if (used.has(item.song) || (diverse && artists.has(item.artist))) continue;
    used.add(item.song);artists.add(item.artist);
    result.push({...localMedia(item),songReason:reason});
  }
  return result;
}

// A conservative local check for topical grounding. This is a rejection
// screen, never evidence that an output understands the person.
const feelingWords = {
  worried:/\b(?:worr\w*|anxi\w*|fear\w*|afraid|troubled|restless|uneasy|concerns?)\b/,
  grateful:/\b(?:grateful|gratitude|thank\w*|appreciat\w*)\b/,
  peaceful:/\b(?:peace\w*|stillness|calm|quiet|settled|rest)\b/,
  tired:/\b(?:tired\w*|wear\w*|weak\w*|exhaust\w*|energy|strength|rest)\b/,
  lost:/\b(?:lost|guide\w*|guidance|direction|wisdom|path|way|steps?)\b/,
  sad:/\b(?:sad\w*|grie\w*|mourn\w*|sorrow\w*|tears?|hurt\w*|aches?|loss|miss\w*|pain\w*)\b/,
  overwhelmed:/\b(?:overwhelm\w*|burdens?|weight|too much|heavy|carry|carrying|pressed|load)\b/,
  uncertain:/\b(?:uncertain\w*|unsure|unclear|doubts?|questions?|fear\w*|waiting|unknown|do not know)\b/,
  financial:/\b(?:money|financial\w*|needs?|provis\w*|provide|afford|bread|bills?|food)\b/,
  lonely:/\b(?:lonel\w*|isolation|isolated|friend\w*|alone|belong\w*|compan\w*|community)\b/,
  hopeful:/\b(?:hope\w*|expect\w*|possibilit\w*|wait\w*|joy\w*)\b/,
  angry:/\b(?:ang\w*|rage|frustrat\w*|temper|furious|resent\w*|indignant)\b/
};
const avoid = {
  recovered:/\b(?:find|seek|search|look for|recover|return)\b.{0,30}\b(?:lost|missing|keys|phone|wallet|passport|purse|things?|it|them)\b/,
  continuation:/\b(?:quit|stop|drop out|give up|abandon|leave|walk away)\b/,
  recognition:/\b(?:my theft|my dishonesty|i stole|i took|i copied|i have stolen|forgive me|not to take credit)\b/,
  ending:/\b(?:restore|reunite|return to|reconcile|come back|get back|together again|bring .{0,16}back|strengthen (?:our|my|the) relationship)\b/,
  petLoss:/\b(?:help|heal|save|cure|restore|return|care for|bring)\b.{0,30}\b(?:him|her|them|back|pet|dog|cat|alive)\b/,
  supportReceived:/\b(?:help i gave|i (?:helped|supported|rescued|gave|provided))\b/,
  bereavement:/\b(?:will recover|alive again|bring .{0,20} back|make .{0,20} well again)\b/,
  answerPending:/\b(?:answer came|good news|results are in|will (?:pass|win|be accepted|be approved)|already answered)\b/
};
export function draftFits(selection, value) {
  const reading=approved(selection);
  const text=value.toLowerCase().replace(/’/g,"'");
  if (avoid[topicFor(selection)]?.test(text)) return false;
  if (!feelingWords[reading.id].test(text)) return false;
  const additional=confirmed(reading,selection.moodIds).slice(1);
  if (additional.length && !additional.some(m=>feelingWords[m.id].test(text))) return false;
  return themes[reading.key].some(tag=>prayerThemes[tag].test(text));
}
