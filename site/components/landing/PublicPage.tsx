import type {ReactNode} from 'react';
import {PublicFooter,Wordmark} from './Support';
import '../../app/public-site.css';

export default function PublicPage({title,kicker='Promises',description,children}:{title:string;kicker?:string;description?:string;children:ReactNode}){
 return <div className="publicSite">
  <a className="skip" href="#main">Skip to content</a>
  <header className="support-header"><Wordmark/><nav aria-label="Main navigation"><a href="/">Home</a><a href="/about">About</a><a href="/help">Help</a><a href="/download">Download</a></nav></header>
  <main id="main"><section className="support-hero"><div className="bg" aria-hidden="true"/><div><p className="kicker">{kicker}</p><h1>{title}</h1>{description&&<p>{description}</p>}</div></section>
  <div className="support-content"><div className="support-prose">{children}</div></div></main>
  <PublicFooter compact/>
 </div>
}
