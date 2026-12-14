import { bindCodeForm, installForTesting, publishedSite } from './shared/request.mjs';
import { landscape } from '../modules/cards/index.mjs';
import { moods } from '../modules/recommendations/index.mjs';

// The sample is local and ephemeral. A choice never becomes an account entry.
const sample = document.getElementById('sample');
const scene = document.querySelector('.scene');
const choices = { worried:'night', grateful:'blue', tired:'purple', peaceful:'green' };
function preview(id) {
  const entry = moods.find(row => row.id === id);
  if (!entry || !Object.hasOwn(choices, id)) return;
  for (const el of sample.querySelectorAll('button')) {
    el.setAttribute('aria-pressed', String(el.dataset.feeling === id));
  }
  scene.innerHTML = landscape(choices[id]);
  document.querySelector('blockquote').textContent = '“' + entry.verse + '”';
  document.querySelector('#sample-ref').textContent = entry.ref + ' · WEB';
}
preview('worried');
sample.addEventListener('click', event => {
  const choice = event.target.closest('button[data-feeling]');
  if (choice) preview(choice.dataset.feeling);
});
sample.hidden = false;

const phoneMenu = document.querySelector('.phone-menu');
const menuTrigger = phoneMenu?.querySelector('summary');
phoneMenu?.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !phoneMenu.open) return;
  event.preventDefault();
  phoneMenu.open = false;
  menuTrigger.focus();
});
phoneMenu?.addEventListener('click', event => {
  const link = event.target.closest('.menu-links a');
  if (!link) return;
  phoneMenu.open = false;
  document.getElementById(link.hash.slice(1))?.focus({ preventScroll:true });
});

if (publishedSite(window.location)) {
  for (const link of document.querySelectorAll('a[href="/Promises.html"],a[href="/Promises.html#check-in"]'))
    link.href = 'https://app.mypromises.xyz/' + link.hash;
  for (const link of document.querySelectorAll('a[href="/Auth.html"]'))
    link.href = 'https://app.mypromises.xyz/Auth.html';
  for (const link of document.querySelectorAll('a[href="/Console.html"]'))
    link.href = 'https://console.mypromises.xyz/';
}

bindCodeForm({
  form: document.getElementById('join'), location: window.location,
  message: document.getElementById('code-help'), target: 'invite'
});
installForTesting(document.getElementById('download-test'));
