// Ship links only until the site owner has cleared the Spotify Widget Terms
// for this use, including religious content, commercial use and cookie notices.
// Add only expressly authorised, exact HTTPS origins here and redeploy.
// No user, plan, URL parameter or browser storage value switches this on.
const approvedSites = Object.freeze([]);
const trackId = link => /^https:\/\/open\.spotify\.com\/track\/([A-Za-z0-9]{22})$/.exec(link.getAttribute('href'))?.[1];

export function mountListening(app, sites = approvedSites) {
  const doc = app.ownerDocument;
  const win = doc.defaultView;
  function permitted() {
    return win.top === win && win.location.protocol === 'https:' && sites.includes(win.location.origin) &&
      ['/','/Promises.html','/Auth.html','/Landing.html'].includes(win.location.pathname) &&
      ['listen','reading'].includes(app.dataset.screen);
  }
  if (!permitted()) return;

  const players = new Map();
  let active;
  const make = (tag, text) => {
    const el = doc.createElement(tag);
    if (text) el.textContent = text;
    return el;
  };
  function attach(link, id) {
    const name = link.querySelector('b')?.textContent || 'track';
    const panel = make('details');
    panel.className = 'personal-player';
    const title = make('summary', 'Listen here');
    title.setAttribute('aria-label', 'Listen here to ' + name);
    const note = make('p', 'Loading the player connects to Spotify. Spotify and its partners may place cookies on this device. ');
    const privacy = make('a', 'How cookies work');
    privacy.href = '/web/operations-notices.html#providers';
    privacy.target = '_blank';
    privacy.rel = 'noopener noreferrer';
    note.append(privacy);
    const action = make('button', 'Allow and load Spotify');
    action.type = 'button';
    action.className = 'secondary';
    const region = make('div');
    const status = make('p');
    status.setAttribute('role', 'status');
    panel.append(title,note,action,region,status);
    link.after(panel);

    function unload(message = '') {
      region.replaceChildren();
      if (active === player) active = undefined;
      action.textContent = 'Allow and load Spotify';
      status.textContent = message;
    }
    const unavailable = () => unload('The player couldn’t load. Use the Spotify link above.');
    const player = { id, panel, unload, unavailable };
    action.addEventListener('click', () => {
      if (active === player) return unload();
      if (!panel.open || !app.contains(link) || !app.contains(panel) || !permitted() ||
          trackId(link) !== id || link.closest('details:not([open])')) return;
      // No overlapping players. The unmodified Spotify frame owns playback.
      active?.unload();
      active = player;
      const frame = make('iframe');
      frame.title = 'Spotify player for ' + name;
      frame.referrerPolicy = 'no-referrer';
      frame.allow = 'encrypted-media; fullscreen; picture-in-picture';
      frame.width = '100%';
      frame.height = '152';
      frame.addEventListener('error', () => {
        if (frame.isConnected && active === player) unavailable();
      }, { once:true });
      frame.src = 'https://open.spotify.com/embed/track/' + id;
      action.textContent = 'Close Spotify player';
      status.textContent = 'Press play in Spotify. Some songs may only have a preview.';
      region.append(frame);
    });
    players.set(link,player);
  }

  // Extra song suggestions can resolve to verified track links after render.
  function reconcile() {
    for (const [link,player] of players) {
      if (!app.contains(link) || !app.contains(player.panel) || trackId(link) !== player.id || !permitted()) {
        player.unload();
        player.panel.remove();
        players.delete(link);
      } else if (active === player && player.panel.closest('details:not([open])')) {
        player.unload();
      }
    }
    if (!permitted()) return;
    for (const link of app.querySelectorAll('a.song')) {
      if (players.has(link)) continue;
      const id = trackId(link);
      if (id) attach(link,id);
    }
  }
  function blocked(event) {
    if (active && ['frame-src','child-src','default-src'].includes(event.effectiveDirective) &&
        /^https:\/\/open\.spotify\.com(?:\/|$)/.test(event.blockedURI)) active.unavailable();
  }
  const observer = new win.MutationObserver(reconcile);
  observer.observe(app,{childList:true,subtree:true,attributes:true,attributeFilter:['href','open','data-screen']});
  doc.addEventListener('securitypolicyviolation',blocked);
  reconcile();
  return () => {
    observer.disconnect();
    doc.removeEventListener('securitypolicyviolation',blocked);
    active?.unload();
    for (const player of players.values()) player.panel.remove();
    players.clear();
  };
}
