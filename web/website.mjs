import { installForTesting } from './shared/request.mjs';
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

const published=['mypromises.xyz','www.mypromises.xyz'].includes(window.location.hostname);
if (published) {
  for(const link of document.querySelectorAll('a[href="/Promises.html"],a[href="/Auth.html"]'))
    link.href='https://app.mypromises.xyz'+link.getAttribute('href');
  for(const link of document.querySelectorAll('a[href="/Console.html"]'))
    link.href='https://console.mypromises.xyz/';
}
const form = document.getElementById('join');
form.addEventListener('submit', event => {
  event.preventDefault();
  const code = form.querySelector('input').value.toUpperCase();
  if (/^[A-Z0-9]{6}$/.test(code)) window.location.assign((published?'https://live.mypromises.xyz':'') + '/j/' + code);
});
form.hidden = false;

installForTesting(document.getElementById('download-test'));
