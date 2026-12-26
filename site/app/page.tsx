import '@fontsource/fraunces/latin-400-italic.css';
import '@fontsource/inter/latin-700.css';
import Carousel from '../components/landing/Carousel';
import Sample from '../components/landing/Sample';
import {PublicFooter,Wordmark} from '../components/landing/Support';
import {androidBuild,androidDownload,iosDownload} from '../components/landing/release';
import './public-site.css';

const overview=[
 ['Today','overview-today-bg','Begin with what you feel','Bring today to God.','A private space to check in, find encouragement and take the next step in faith.'],
 ['Scripture and Today','overview-scripture-bg','A word for the day','Let Scripture speak.','Read slowly. Reflect on a passage. Carry a promise with you throughout the day.'],
 ['Prayer','overview-prayer-bg','Speak from the heart','A moment of prayer.','Pray in your own words, or begin with a prayer when words are difficult to find.'],
 ['Quiet Time','overview-quiet-bg','Make room for stillness','Just you and God.','Pause, read, listen and reflect at your own pace. No public scores or pressure.']
];
const together=[
 ['Gatherings','room-bg','You are not walking alone','Where two or three gather.','Come together for worship, Scripture, prayer and honest conversations.','Explore gatherings'],
 ['Worship','worship-bg','Let the noise grow quiet','Peace in the stillness.','Listen to instrumental worship and make a little space for God.','Find your quiet moment'],
 ['Prayer support','care-bg','When you need someone','You can ask for prayer.','Share an intention privately or anonymously. You choose what to share and when.','Find prayer support'],
 ['Explore Faith','faith-bg','Grow in your own time','Draw closer to Christ.','Explore faith, consider your first commitment or deepen the one you have made.','Explore faith']
];
const rhythm=[
 ['Spiritual rhythms','rhythm-bg','A little space, every day','Make faith a rhythm.','Choose gentle reminders and quiet moments that fit your everyday life.'],
 ['Prayer journey','journey-bg','Look back with grace','Remember the journey.','Keep a reflection, revisit Scripture and record the prayers you want to remember.']
];
function Scene({scene}:{scene:string[]}){const [,bg,kicker,title,description,cta]=scene;return <>
  <div className={'bg '+bg} aria-hidden="true"/><div className="art-shade" aria-hidden="true"/>
  <div className="art-copy"><p className="kicker">{kicker}</p><h2>{title}</h2><p>{description}</p>{cta&&<div className="scene-actions"><a href="#get" className="button">{cta}<span aria-hidden="true">↗</span></a>{scene[0]==='Gatherings'&&<a href="/join" className="secondary-cta">Join a gathering ↗</a>}</div>}</div>
</>}
export default function Home(){return <div className="publicSite" id="top">
  <a className="skip" href="#main">Skip to content</a>
  <header className="header"><Wordmark href="#top"/><nav aria-label="Main navigation"><a href="#overview">Experience</a><a href="#check-in">Check in</a><a href="#together">Together</a><a href="#rhythm">Your journey</a></nav><a className="header-download" href="#get">Get Promises <span aria-hidden="true">↗</span></a></header>
  <main id="main">
    <section className="fold hero" aria-labelledby="hero-title"><div className="bg hero-bg" aria-hidden="true"/><div className="hero-gradient" aria-hidden="true"/><div className="hero-title"><h1 id="hero-title">PROMISES</h1><p>Bring your day to God.</p><a className="button hero-btn" href="#get">Get the app <span aria-hidden="true">↗</span></a></div><a href="#overview" className="hero-scroll" aria-label="Continue to the experience"><span aria-hidden="true">⌄</span></a></section>
    <Carousel id="overview" label="Experience" countLabel="01 / Experience" names={overview.map(x=>x[0])} className="scenes product">{overview.map(x=><Scene key={x[0]} scene={x}/>)}</Carousel>
    <Sample/>
    <span id="live" className="anchor"/><Carousel id="together" label="Together" countLabel="03 / Together" names={together.map(x=>x[0])} className="scenes">{together.map(x=><Scene key={x[0]} scene={x}/>)}</Carousel>
    <Carousel id="rhythm" label="Your journey" countLabel="04 / Your walk with God" names={rhythm.map(x=>x[0])} className="rhythms">{rhythm.map(x=><Scene key={x[0]} scene={x}/>)}</Carousel>
    <span id="app" className="anchor"/><Carousel id="get" label="Get Promises" countLabel="05 / Promises for every day" names={['Download','Offline access','Privacy']} light className="access">{[
      <><div className="bg dawn-bg" aria-hidden="true"/><div className="access-copy"><img src="/brand.svg" className="app-icon" alt=""/><h2>Make room for God.</h2><p>Promises is free to use. A companion for your personal walk with God.</p><a className="button primary" href={androidDownload}>Download Android · Build {androidBuild}<span aria-hidden="true">↓</span></a><small><a href="/download">Release details and earlier builds ↗</a></small><small>For ages 16 and over · {iosDownload?<a href={iosDownload}>Get Promises for iPhone</a>:'iPhone availability to be announced.'}</small></div></>,
      <><div className="bg dawn-bg" aria-hidden="true"/><div className="access-copy"><div className="access-mark"><img src="/artwork/bible-open-book.webp" alt=""/></div><h2>Faith goes where you go.</h2><p>Read the available offline Bible editions and keep private drafts when enabled. Live gatherings and account sync require a connection.</p><a className="button primary" href="/download">Get Promises <span aria-hidden="true">↗</span></a></div></>,
      <><div className="bg dawn-bg" aria-hidden="true"/><div className="access-copy"><div className="access-mark"><img src="/artwork/quiet-window.webp" alt=""/></div><h2>Your walk is yours.</h2><p>Choose what you share. Your private journal and prayer requests are not public. Explore our privacy information before you join.</p><a className="button primary" href="/privacy">Read our privacy notice <span aria-hidden="true">↗</span></a></div></>
    ]}</Carousel>
  </main>
  <PublicFooter/>
</div>}
