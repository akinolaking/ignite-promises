import { bindCodeForm, installForTesting, publishedSite } from './shared/request.mjs';
export { destination } from './shared/request.mjs';

export function mountInvite(doc, location) {
  const form = doc.querySelector('form');
  const match = /^\/j\/([a-z0-9]{6})$/i.exec(location.pathname);
  if (publishedSite(location)) {
    doc.querySelector('#home').href = 'https://mypromises.xyz/';
    doc.querySelector('#exit').href = 'https://mypromises.xyz/#live';
  }
  if (match) form.querySelector('#code').value = match[1].toUpperCase();
  bindCodeForm({
    form, location, message: doc.querySelector('#message'),
    launch: doc.querySelector('#app'), target: 'browser'
  });
  installForTesting(doc.querySelector('#install'), location.origin);
}

if (typeof document !== 'undefined' && document.body?.id === 'invitation') {
  mountInvite(document, window.location);
}
