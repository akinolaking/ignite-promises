// A code is a room identifier. Never pass a URL, a token or a room title
// through to the application, or silently use the first six characters.
function parseCode(value) {
  const raw = String(value ?? '').trim();
  return /^[a-z0-9]{3}[ -]?[a-z0-9]{3}$/i.test(raw)
    ? raw.replace(/[ -]/, '').toUpperCase() : null;
}

const publicSites = new Set([
  'https://mypromises.xyz', 'https://www.mypromises.xyz',
  'https://app.mypromises.xyz', 'https://live.mypromises.xyz',
  'https://console.mypromises.xyz', 'https://cockpit.mypromises.xyz'
]);

export function publishedSite(location) {
  return publicSites.has(location.origin);
}

export function destination(location, value) {
  const code = parseCode(value);
  if (!code) return null;
  const production = publishedSite(location);
  return {
    browser: (production ? 'https://app.mypromises.xyz' : '') + '/Promises.html#live=' + code,
    app: 'ignitepromises://live/' + code,
    invite: (production ? 'https://live.mypromises.xyz' : '') + '/j/' + code
  };
}

// Both entry points share validation and feedback. Let someone finish typing
// before announcing an error, and remove any stale deep link while they edit.
export function bindCodeForm({ form, message, location, launch, target }) {
  const input = form.querySelector('#code');
  const hint = message.textContent;
  form.noValidate = true;
  function update(submitted = false) {
    const urls = destination(location, input.value);
    const invalid = submitted && !urls;
    if (launch) {
      launch.hidden = !urls;
      if (urls) launch.href = urls.app;
      else launch.removeAttribute('href');
    }
    input.setAttribute('aria-invalid', String(invalid));
    const feedback = invalid ? 'Check the code. It must have six letters or numbers.' : hint;
    if (message.textContent !== feedback) message.textContent = feedback;
    return urls;
  }
  input.addEventListener('input', () => update());
  form.addEventListener('submit', event => {
    event.preventDefault();
    const urls = update(true);
    if (urls) location.assign(urls[target]);
    else input.focus();
  });
  update();
  form.hidden = false;
}

