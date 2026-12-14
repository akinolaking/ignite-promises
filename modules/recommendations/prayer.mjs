import { readings } from './pairings.mjs';
import { localMedia } from './service.mjs';
import { prayerTopic } from './topic-head.mjs';

// These are original pastoral prompts and paraphrased themes. The provider's
// verse text, titles, artist data, song lyrics and raw check-in never enter a prompt.
const openings = {
  worried: ['Father, the same worries keep coming back.', 'Jesus, I am finding it hard to quiet my thoughts.'],
  grateful: ['Father, I want to stop and thank you.', 'Jesus, something good has caught my attention today.'],
  peaceful: ['Jesus, thank you for this quiet moment.', 'Father, I welcome this feeling of peace.'],
  lost: ['Lord, I wish I could see the way ahead.', 'Jesus, I need direction and I am ready to listen.'],
  tired: ['Jesus, I have so little energy left.', 'Father, I bring you my weariness just as it is.'],
  sad: ['Father, I feel the weight of sadness today.', 'Jesus, I want to be honest with you about the hurt.'],
  overwhelmed: ['Father, so many things seem to need me at once.', 'Jesus, I hardly know where to begin today.'],
  uncertain: ['Jesus, I have questions I cannot answer.', 'Father, I bring you the uncertainty of this moment.'],
  financial: ['Father, I am feeling the strain of making ends meet.', 'Jesus, you know what these money worries mean to me.'],
  lonely: ['Jesus, I miss feeling close to someone.', 'Father, I long to feel known and welcomed.'],
  hopeful: ['Father, I am glad to feel hope rising in me.', 'Jesus, I can imagine new possibilities today.'],
  angry: ['Jesus, I feel the strength of my anger.', 'Father, I bring you the frustration I am carrying.']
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
    'Please renew me inwardly and give me courage to let someone else share the work.',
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
  uncertain: ['trust in fear', 'Mark 14:36', 'surrender',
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
    'Guide my words while I decide how to reply. Help me choose a safe moment to speak honestly.']
};

function approved(selection) {
  const row = readings.find(item => item.id === selection?.id && item.ref === selection?.ref);
  if (!row) throw new TypeError('Confirm a feeling and passage first.');
  return row;
}

function topicFor(selection) {
  return Object.hasOwn(situations, selection.prayerTopic) ? selection.prayerTopic : '';
}

export function preparePrayer(selection, draft = '', options = {}) {
  const reading = approved(selection);
  const topic = options.clearTopic ? '' : draft ? prayerTopic(draft) : topicFor(selection);
  const [, pattern, practice, first, second] = plans[reading.key];
  const lines = openings[reading.id];
  const start = Math.floor(Math.random() * 4);
  for (let i = 0; i < 4; i++) {
    const index = (start + i) % 4;
    const prayer = [lines[index % 2], situations[topic]?.[1], index < 2 ? first : second, 'Amen.']
      .filter(Boolean).join(' ');
    if (prayer !== options.previous) return {
      prayer, prayerPattern: pattern, prayerPractice: practice, prayerTopic: topic,
      prayerSource: 'Guided prayer'
    };
  }
}

// The model receives only identifiers resolved against author-controlled fields.
// Reconstruct them rather than trusting fields from storage or the UI.
export function prayerContext(selection) {
  const reading = approved(selection);
  const [theme, example, practice] = plans[reading.key];
  return {
    feeling: reading.label, circumstance: situations[topicFor(selection)]?.[0] || '',
    passage: reading.ref, theme, example, practice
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
  angry: ['need','peace','mercy'], 'angry-2': ['mercy','guidance','peace']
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

export function songSuggestions(selection) {
  const picked = approved(selection);
  const wanted = themes[picked.key];
  const emphasis = extraThemes[topicFor(selection)];
  const prayer = practiceThemes[plans[picked.key][2]];
  return readings.filter(item => item.key !== picked.key).map(item => {
    const shared = themes[item.key].filter(theme => wanted.includes(theme));
    const score = shared.length ? shared.length * 2 + Number(shared.includes(prayer)) +
      Number(themes[item.key].includes(emphasis)) + Number(item.id === picked.id) : 0;
    return { item, score };
  }).filter(row => row.score > 0).sort((a,b) => b.score - a.score)
    .slice(0,4).map(row => localMedia(row.item));
}
