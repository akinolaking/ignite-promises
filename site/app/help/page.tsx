import PublicPage from '../../components/landing/PublicPage';
import {Faq} from '../../components/landing/Support';
export const metadata={title:'Help and FAQs · Promises'};
export default function Help(){return <PublicPage title="We’re here to help." kicker="Help & FAQs" description="Find answers to common questions about using Promises.">
 <Faq/>
 <h2>Need more help?</h2><p>For help with your account, feedback or a review request, contact the Promises team at <a href="mailto:onenetservers@gmail.com?subject=Promises%20support">onenetservers@gmail.com</a>. Keep private journal entries, passwords and login codes out of email.</p>
 <p>See the <a href="/download">official download and update instructions</a>, <a href="/privacy#deletion">account deletion and data choices</a>, or <a href="/safeguarding">support and safeguarding information</a>.</p>
 <h2>Joining a gathering</h2><p>If someone sends you a gathering invitation, open their link or enter the six-character room code. Joining may require approval from the host.</p><p><a className="button primary" href="/join">Open a gathering ↗</a></p>
 </PublicPage>}
