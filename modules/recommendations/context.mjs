// World English Bible (2006) · Public Domain. Source and complete chapter
// text in the media module. All prayer wording here is original.
export const contextual = {
  worried: {
    verse: "In nothing be anxious, but in everything, by prayer and petition with thanksgiving, let your requests be made known to God.",
    ref: 'Philippians 4:6', chapter: 'PHP.4',
    prayer: 'Father, help me put my request into words and notice what I can thank you for today. Amen.',
    song: 'What A Friend We Have In Jesus', artist: 'Alan Jackson', trackId: '6pMnEX2iBcqQtUyIl1L6Oo'
  },
  grateful: {
    verse: "In everything give thanks, for this is the will of God in Christ Jesus toward you.",
    ref: '1 Thessalonians 5:18', chapter: '1TH.5',
    prayer: 'Jesus, help me recognise a small kindness even while something else feels hard. Thank you for staying with me. Amen.',
    song: 'Blessed Be Your Name', artist: 'Matt Redman', trackId: '14HrSWGYPCDwqAcVFUYKsq'
  },
  peaceful: {
    verse: "Peace I leave with you. My peace I give to you; not as the world gives, give I to you. Don't let your heart be troubled, neither let it be fearful.",
    ref: 'John 14:27', chapter: 'JHN.14',
    prayer: 'Jesus, your peace is a gift. Help me receive it as I face the changes ahead. Amen.',
    song: 'P E A C E - Live', artist: 'Hillsong Young & Free', trackId: '5QesHmwGaGWN4afSDPHfbN'
  },
  lost: {
    verse: "But if any of you lacks wisdom, let him ask of God, who gives to all liberally and without reproach; and it will be given to him.",
    ref: 'James 1:5', chapter: 'JAS.1',
    prayer: 'God, I need wisdom. Help me ask an honest question and listen carefully to the answer. Amen.',
    song: 'God I Look to You', artist: 'Bethel Music & Jenn Johnson', trackId: '5VMPBdWTXlBkTOinoxfhHI'
  },
  tired: {
    verse: "He said to them, \"You come apart into a deserted place, and rest awhile.\" For there were many coming and going, and they had no leisure so much as to eat.",
    ref: 'Mark 6:31', chapter: 'MRK.6',
    prayer: 'Jesus, I hear your invitation to come away. Show me where there is room for a pause today. Amen.',
    song: 'Come As You Are', artist: 'Crowder'
  },
  sad: {
    verse: "Blessed are those who mourn, for they shall be comforted.",
    ref: 'Matthew 5:4', chapter: 'MAT.5',
    prayer: 'Lord, you have room for my mourning. Let me receive comfort without trying to hurry grief. Amen.',
    song: 'Blessings', artist: 'Laura Story', trackId: '6lV8cAancMB859zfBUqpPZ'
  },
  overwhelmed: {
    verse: "Bear one another's burdens, and so fulfill the law of Christ.",
    ref: 'Galatians 6:2', chapter: 'GAL.6',
    prayer: 'Jesus, teach us to carry what weighs on each other. Help me see one way to ask for support. Amen.',
    song: 'Brother (feat. Gavin DeGraw)', artist: 'NEEDTOBREATHE', trackId: '62M9yafZsSRzlsphzeJPGo'
  },
  uncertain: {
    verse: "Trust in Yahweh with all your heart, and don't lean on your own understanding.",
    ref: 'Proverbs 3:5', chapter: 'PRO.3',
    prayer: 'Father, I bring you what I understand and what I cannot explain. Help me trust you here. Amen.',
    song: 'Trust In You', artist: 'Lauren Daigle', trackId: '4908mwb34dqgcaxHeFjitw'
  },
  financial: {
    verse: "For if the readiness is there, it is acceptable according to what you have, not according to what you don't have.",
    ref: '2 Corinthians 8:12', chapter: '2CO.8',
    prayer: 'Lord, help me be honest about my limits and find ways to care within my means. Amen.',
    song: 'Hands and Feet', artist: 'Audio Adrenaline'
  },
  lonely: {
    verse: "Let us consider how to provoke one another to love and good works,",
    ref: 'Hebrews 10:24', chapter: 'HEB.10',
    prayer: 'Father, help me make a little room for friendship and discover ways we can encourage each other. Amen.',
    song: 'The Family of God', artist: 'Bill Gaither'
  },
  hopeful: {
    verse: "rejoicing in hope; enduring in troubles; continuing steadfastly in prayer;",
    ref: 'Romans 12:12', chapter: 'ROM.12',
    prayer: 'Father, I am hopeful and still waiting. Help me come back to you with this prayer tomorrow. Amen.',
    song: 'While I Wait', artist: 'Lincoln Brewster'
  },
  angry: {
    verse: "\"Be angry, and don't sin.\" Don't let the sun go down on your wrath,",
    ref: 'Ephesians 4:26', chapter: 'EPH.4',
    prayer: 'Jesus, you know what stirred this anger. Help me choose a safe response and make room for peace. Amen.',
    song: 'Forgiveness', artist: 'Matthew West', trackId: '6KcKrUPxaf7NRH1zFasw55'
  }
};

// Only confirmed feelings influence this second pass. Text is processed on
// the device and discarded. A short negated clause is not an affirmative cue.
const cues = {
  worried: [/\b(thanks?|thankful|grateful|gratitude|petition|prayer request)\b/, ['grateful']],
  grateful: [/\b(grief|grieving|hardship|struggling|loss|hard time|difficult|trouble|hurts?)\b/, ['sad','worried','tired','financial','overwhelmed']],
  peaceful: [/\b(moving|change|leaving|starting|farewell|afraid|fear)\b/, ['worried','uncertain']],
  lost: [/\b(wisdom|wise|understand|advice|ask god|questions?)\b/, ['uncertain']],
  tired: [/\b(no time|a break|skipp?ed lunch|hungry|eat|nonstop|busy|breaks?|non-stop|on call)\b/, ['overwhelmed']],
  sad: [/\b(grief|grieving|funeral|died|death|mourn(?:ing)?|bereave\w*|passed away)\b/, []],
  overwhelmed: [/\b(alone|team|split|shar(?:e|ing)|help me carry|support|help with)\b/, ['lonely','tired']],
  uncertain: [/\b(understand|explain|sense of|figure (this|it) out|confused)\b/, ['lost']],
  financial: [/\b(give|giving|offer(?:ing)?|donat\w*|generous|afford to help|within my means)\b/, []],
  lonely: [/\b(join|serve|gather|group|community|church|fellowship|volunteer\w*)\b/, ['hopeful']],
  hopeful: [/\b(persever\w*|persist\w*|trouble|praying|prayers?|despite)\b/, ['tired','sad','worried','overwhelmed']],
  angry: [/\b(sunset|overnight|unresolved|anger|resent\w*|grudge|bitter\w*|argument)\b/, ['sad']]
};

export function contextMatches(id, { draft = '', moodIds = [] } = {}) {
  const [rule, other] = cues[id];
  if (Array.isArray(moodIds) && other.some(mood => moodIds.includes(mood))) return true;
  const text = typeof draft === 'string' ? draft.slice(0,500).normalize('NFKC').toLowerCase() : '';
  return text.split(/[,.;!?]|\b(?:but|however|instead|now)\b/).some(clause =>
    affirmative(clause) && rule.test(clause)
  );
}

// When the person names a concrete subject, prefer a matching passage to
// rotation. These are conservative ties within the confirmed feeling only.
const clarifiers = {
  worried:[/\b(?:shelter|refuge|trouble|safe place)\b/, /\b(?:racing thoughts|cannot stop thinking|mind (?:is )?racing|overthink\w*|too many thoughts)\b/],
  grateful:[/\b(?:kindness|mercy)\b/, /\b(?:celebrat\w*|good news|together|all of us)\b/],
  peaceful:[/\b(?:trust|steadfast)\b/, /\b(?:sleep|bedtime|tonight|at night)\b/],
  lost:[/\b(?:light|darkness|one step|direction)\b/, /\b(?:which way|choices?|decide|decision)\b/],
  tired:[/\b(?:rest|sleep|heavy|weary)\b/, /\b(?:weak|energy|strength|caregiv\w*)\b/],
  sad:[/\b(?:heartbroken|broken heart|broke up|engagement ended)\b/, /\b(?:tears|crying|weep\w*)\b/],
  overwhelmed:[/\b(?:worries|cares|weight of)\b/, /\b(?:rock|steady|ground|too many tasks)\b/],
  uncertain:[/\b(?:afraid|scared|fear)\b/, /\b(?:wait\w*|courage|hear back|decision pending|results)\b/],
  financial:[/\b(?:rent|mortgage|debt|bills?|job loss|arrears)\b/, /\b(?:food|groceries|hungry|hunger|eat|bread|meals?)\b/],
  lonely:[/\b(?:broken heart|heartbroken|hurt)\b/, /\b(?:isolated|desolate|excluded|left out)\b/],
  hopeful:[/\b(?:joy|peace|glad)\b/, /\b(?:waiting|wait|begin again|try again)\b/],
  angry:[/\b(?:listen|hear|reacted)\b/, /\b(?:words|message|reply|say something|tongue)\b/]
};
export function clarifyChoice(id,{draft=''}={}) {
  if (typeof draft!=='string' || !draft || !Object.hasOwn(clarifiers,id)) return;
  const clauses=draft.slice(0,500).normalize('NFKC').toLowerCase().split(/[,.;!?]|\b(?:but|however|instead|now)\b/).filter(affirmative);
  const [a,b]=clarifiers[id].map(rule=>clauses.some(line=>rule.test(line)));
  if (a!==b) return b ? 1 : 0;
}

function affirmative(clause) {
  return !/\b(?:not|never|without|isn['’]t|don['’]t|didn['’]t|hadn['’]t|hasn['’]t|haven['’]t|no longer|if|suppose|dreamed|dreamt|imagine|pretend)\b/.test(clause);
}
