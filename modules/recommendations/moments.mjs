// English, high-precision local cues only. Prompt fields always come from
// authored strings. No quote, transcript, personal name or identifier is
// retained. Several simultaneous events are not resolved by guessing.
const moments = {
  recovered: {
    cue:/\b(?:i|we)(?:'ve| have)? (?:finally |already |just )?found (?:my|our|the) (?:lost |missing )?(?:keys|phone|wallet|passport|purse)\b/,
    title:'something found again',
    words:['Thank you that what was missing has been found.', 'Let me pause to thank you for finding what was lost.'],
    boundaries:'The search is over. Do not ask to recover anything.',
    theme:'thanks'
  },
  continuation: {
    cue:/\b(?:a reason|motivation|courage|strength|energy|a way|determination|difficult|hard|want|hope) to (?:carry on with|finish|continue|complete|keep up with|stay on) (?:my|the|this) (?:degree|studies|training|course|programme|program|apprenticeship)\b/,
    title:'continuing my studies',
    words:['Give me fresh courage to continue my studies.', 'Help me find a way forward with my studies.'],
    boundaries:'The person wants to continue studying. Do not suggest stopping or leaving.',
    theme:'strength'
  },
  recognition: {
    cue:/\b(?:(?:someone|they|he|she|colleague|boss|manager|coworker) (?:has |just )?(?:stole|stolen|took credit for|claimed credit for|copied) my (?:work|design|project|idea|drawing|art|writing|song)s?|my (?:work|design|project|idea|drawing|art|writing|song) (?:has been|was|got) (?:copied|stolen))\b/,
    title:'my work being taken',
    words:['Give me words to ask for recognition for my work.', 'Help me speak truthfully about the work I did.'],
    boundaries:'Someone else took the person’s work. Do not blame the person or confess to taking work.',
    theme:'courage'
  },
  ending: {
    cue:/\b(?:(?:we|i|they|he|she) (?:just |recently )?(?:broke up|called off (?:our|the) (?:engagement|wedding)|ended (?:our|the) relationship)|(?:our|my) (?:engagement|relationship|marriage) (?:has ended|is over|ended|broke down|was called off)|my (?:partner|boyfriend|girlfriend|fiancee?|fiancé|fiancée) (?:just )?broke up with me)\b/,
    title:'a relationship ending',
    words:['Stay with me as I adjust to this ending.', 'Give me room to grieve what has ended.'],
    boundaries:'The relationship has ended. Do not ask to restore contact or promise reconciliation.',
    theme:'comfort'
  },
  petLoss: {
    cue:/\b(?:my|our) (?:beloved |little |old )?(?:cat|dog|puppy|kitten|pet|rabbit|horse) (?:has |just |recently |sadly )*(?:died|passed away|was put to sleep)\b/,
    title:'the loss of a pet',
    words:['Thank you for the companionship I miss so deeply.', 'Hold me as I remember my pet and grieve.'],
    boundaries:'This is bereavement. Do not ask to bring anyone back or to care for an animal now.',
    theme:'comfort'
  },
  supportReceived: {
    cue:/\b(?:a friend|someone|my friend|my colleague|my neighbou?r) (?:just )?(?:helped me|covered for me|stood by me|listened to me|came through for me)\b/,
    title:'help I received',
    words:['Thank you for the person who came alongside me.', 'Bless the person who made time to help me.'],
    boundaries:'The person received support from someone else. Give thanks for that help.',
    theme:'kindness'
  },
  answerPending: {
    cue:/\b(?:i am|i'm|we are|i have been|i've been) (?:still )?waiting (?:on|for) (?:an? |my |our |the )?(?:answer|reply|decision|exam results?|test results?|results?|interview outcome)\b/,
    title:'waiting for news',
    words:['Be with me while I wait for an answer.', 'Give me patience while the answer is still unknown.'],
    boundaries:'The outcome is unknown. Do not predict results.',
    theme:'trust'
  }
};

export function localMoment(value) {
  if (typeof value !== 'string') return '';
  const text=value.slice(0,500).normalize('NFKC').toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ');
  const clauses=text.split(/[,;.!?]|\b(?:but|instead|however)\b/).filter(line =>
    !/\b(?:never|not|no longer|didn't|did not|hasn't|hadn't|haven't|what if|wish|dreamt|dreamed|pretend|imagine|if|suppose|maybe|might|possibly|fear that|scared that|worried that)\b/.test(line));
  const tags=Object.entries(moments).filter(([,moment])=>clauses.some(line=>moment.cue.test(line))).map(([id])=>id);
  return tags.length === 1 ? tags[0] : '';
}

export function momentFor(id) {
  return typeof id==='string' && Object.hasOwn(moments,id) ? moments[id] : undefined;
}
