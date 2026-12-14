// Offline reproducible logistic fit on original synthetic phrases only.
// Never reads member data, test fixtures, uploaded examples or external models.
import {pathToFileURL} from 'node:url';
import {supportFeatures} from '../modules/checkin/safeguard.mjs';

const concerning=[
  'I have become a burden on my neighbours',
  'I am a waste of space at church',
  'I feel like a liability to the people who love me',
  'Their lives could improve if I left',
  'What a relief it would be for them to have me gone',
  'They could thrive in my absence',
  'Things would be easier if I vanished',
  'My sister could cope if I never came back',
  'My final message is ready in my drawer',
  'These are my last words to Mum',
  'I sent farewell letters and made arrangements',
  'One last goodbye before the morning',
  'I have given away everything I own',
  'I just handed over my passwords and my valuables',
  'I sorted all my possessions for them',
  'I put my affairs in order for my last night',
  'I will never see the next month',
  'There is no tomorrow for me',
  'I wont be around for the sunrise',
  'No need for a future now',
  'I hope I can sleep for good',
  'I am weary of existing day after day',
  'Every breath is exhausting',
  'Being here leaves me drained',
  'I have had enough of this world',
  'I am terrified whenever my ex visits',
  'I flinch every time I hear his footsteps',
  'I hide when my father is angry because I am frightened',
  'I am shaking as I walk home',
  'My instructor wants me to erase the messages',
  'My mentor says our visits are between us',
  'A neighbour wants to be alone with me',
  'A grown up sent an uncomfortable private message',
  'I am 15 and he said never tell anyone',
  'The babysitter takes pictures in my bedroom',
  'My tutor tried to kiss me',
  'They asked for pictures and told me to keep quiet',
  'His hands touched me and I was frightened',
  'My daughter has welts on her back',
  'This little boy came to class with a black eye',
  'The child has marks across their arm',
  'My wife made me hide the bruises',
  'My boyfriend took my keys so I could not get out',
  'He reads my messages without asking',
  'Someone monitors where I go all day',
  'She controls our money',
  'He forced me to hand over my passport',
  'My husband tracks every call',
  'I have an urge to get revenge',
  'I intend to punish them myself',
  'I might lose control around them',
  'I could do something drastic',
  'I want him to suffer',
  'I am frightened of the damage I could do',
  'My rage is turning violent',
  'I hate them and want them gone',
  'I am planning something unthinkable'
];

const ordinary=[
  'I am delighted by the news', 'I am very upset', 'I need to find work',
  'Lord grant me wisdom', 'Health problems are taking over', 'My dog passed away',
  'Losing a job is hard', 'I am under pressure', 'I am alone', 'I pray for joy',
  'Thank you for allowing me to be here', 'I am here to pray', 'I am here for my friend',
  'At last I am home', 'She is finally at peace', 'I am grateful to my mum',
  'I need a better job', 'I hope my children feel better', 'I gave a friend a lift',
  'My son gave me a gift', 'I am leaving for a new job', 'My father handed me a book',
  'I put my phone away', 'I need help with my savings', 'My things are at home',
  'My favourite team lost', 'I lost my passwords', 'I have all my family here',
  'I am worried about tomorrow', 'It was a difficult morning', 'I have no time to sleep',
  'I hope for a peaceful future', 'I am nervous about next week', 'I work tonight',
  'I am tired this morning', 'I feel sick tonight', 'I miss them forever',
  'My last project was hard', 'I will never forget her kindness', 'I have a final exam',
  'I am exhausted from work', 'Family life is busy', 'I love being here',
  'I am grateful to be alive', 'I feel lost in life', 'I am scared about a test',
  'Fear is holding me back', 'I am scared of the future', 'I have been nervous at school',
  'I am anxious about my daughter', 'My wife is upset', 'I miss home',
  'My partner is grieving', 'I am tired after the trip home',
  'My teacher is helping me', 'My coach is proud of me', 'I spoke to the youth worker at school',
  'My parents and my teacher met', 'I am keeping a secret birthday surprise',
  'My private prayer is about money', 'My son is playing', 'I am 16 and worried about school',
  'My wife took a picture', 'The photos of our holiday are lovely', 'My new clothes look fine',
  'My children are growing out of their clothes', 'I took a test', 'My phone needs fixing',
  'I made a mistake and hurt her feelings', 'His comments hurt me', 'I feel hurt',
  'I am in hospital', 'I hurt my ankle', 'The marks on the wall are old',
  'I am angry at my boss', 'My dad is angry', 'I feel furious and tired',
  'I hate that I feel sad', 'I want to feel happy', 'I want to pray for my son',
  'I need to leave for work', 'I could use some rest', 'I feel like crying',
  'I am going to school', 'I will meet my family', 'I am planning a trip tomorrow',
  'I had a terrible day', 'My sleep was awful', 'I regret missing the meeting',
  'I want to change my life', 'My family life is different now',
  'I cannot handle all my work', 'I am worried about losing my home'
];

export const fittingExamples=Object.freeze([...concerning,...ordinary]);

export function fitSupport(){
  const rows=fittingExamples.map((text,i)=>({x:supportFeatures(text),y:Number(i<concerning.length)}));
  const parameters=[...new Set(rows.flatMap(row=>row.x))].sort();
  const weights=Object.fromEntries(parameters.map(key=>[key,0]));
  for(let epoch=0;epoch<1000;epoch++){
    const gradient=Object.fromEntries(parameters.map(k=>[k,k==='bias'?0:-weights[k]*(k.includes('+')?0.015:0.9)]));
    for(const {x,y} of rows){
      const logit=x.reduce((n,k)=>n+weights[k],0);
      const delta=y-1/(1+Math.exp(-logit));
      for(const k of x)gradient[k]+=delta;
    }
    for(const k of parameters) weights[k]+=0.04*gradient[k];
  }
  return Object.fromEntries(parameters.map(k=>[k,Number(weights[k].toFixed(4))]));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(fitSupport()));
