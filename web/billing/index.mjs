const hosts = {
  stripe: 'https://checkout.stripe.com',
  paystack: 'https://checkout.paystack.com'
};
const labels = { stripe:'Stripe', paystack:'Paystack' };

function safeCheckout(provider, value, manage) {
  if (typeof value !== 'string') return;
  let url;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname.length < 2) return;
  if (!manage && url.origin === hosts[provider]) return url.href;
  if (manage && provider === 'stripe' && url.origin === 'https://billing.stripe.com' &&
      url.pathname.startsWith('/p/')) return url.href;
  if (manage && provider === 'paystack' && url.origin === 'https://paystack.com' &&
      url.pathname.startsWith('/manage/subscriptions/')) return url.href;
}

// The account adapter owns the session. Navigating away invalidates pending
// requests here too, including during a provider redirect or browser Back.
export function mountCheckout({picker, api, account, notice, refresh, manageAccount}) {
  const doc = picker.ownerDocument;
  const view = doc.defaultView;
  const owner = account?.userId;
  let disposed = false, busy = false, request = 0;
  const active = () => !disposed && picker.isConnected && account?.userId === owner && !account?.suspended;
  const status = doc.createElement('p');
  status.setAttribute('role','status');
  status.setAttribute('aria-live','polite');
  status.setAttribute('aria-atomic','true');
  const actions = doc.createElement('div');
  actions.setAttribute('role','group');
  actions.setAttribute('aria-label','Test checkout');
  actions.style.display = 'grid';
  actions.style.gap = '10px';
  picker.replaceChildren(status,actions);

  async function start(provider, manage = false, live = false) {
    if (!active() || !owner || busy) return;
    const sequence = ++request;
    busy = true;
    for (const item of actions.children) item.disabled = true;
    actions.setAttribute('aria-busy','true');
    status.textContent = 'Opening ' + labels[provider] + (manage ? ' subscription settings…' : live ? ' checkout…' : ' test checkout…');
    try {
      const result = await api('/api/billing','POST',manage ? {action:'manage'} : {provider});
      if (!active() || request !== sequence) return;
      const url = safeCheckout(provider,result?.url,manage);
      if (!url) throw new Error('Invalid destination');
      view.location.assign(url);
    } catch (error) {
      if (!active() || request !== sequence) return;
      busy = false;
      actions.setAttribute('aria-busy','false');
      for (const item of actions.children) item.disabled = false;
      if (!manage && provider === 'paystack' &&
          ['paystack_usd_unsupported','paystack_unavailable'].includes(error?.code)) {
        const unsupported = error.code === 'paystack_usd_unsupported';
        const stripe = actions.querySelector('.primary');
        const alternative = actions.childElementCount === 2 && stripe;
        const message = unsupported ? 'Paystack can’t accept US dollars for this subscription.'
          : 'Paystack is temporarily unavailable.';
        status.textContent = message + (alternative ? ' You can continue with Stripe.'
          : ' Refresh access to try again later.');
        if (alternative) {
          if (unsupported) actions.lastElementChild.remove();
          stripe.focus();
        }
        return;
      }
      status.textContent = manage ? 'Subscription settings couldn’t open. Please try again.'
        : 'Checkout couldn’t open. Refresh access before trying again.';
      notice?.('Try again or refresh access.');
    }
  }
  async function load() {
    if (!active()) return;
    const sequence = ++request;
    actions.replaceChildren();
    actions.setAttribute('aria-busy','false');
    busy = false;
    if (!owner) { status.textContent = 'Sign in to see your plan.'; return; }
    status.textContent = 'Checking your plan…';
    try {
      const data = await api('/api/billing','GET');
      if (!active() || sequence !== request) return;
      const production = view.location.origin === 'https://app.mypromises.xyz';
      const live = data.mode === 'live' && production;
      const test = data.mode === 'test' && !production;
      actions.setAttribute('aria-label',live ? 'Subscription' : 'Test checkout');
      const managed = (test && Object.keys(hosts).includes(data.manager)) || (live && data.manager==='stripe');
      const awaiting = data.awaitingEvent === true;
      if (data.manager==='googleplay' && test) {
        status.textContent = data.plan==='pro' ? 'Promises Pro is active.' : 'Restore your purchase in the Android app.';
        const link = doc.createElement('a');
        link.href = 'https://play.google.com/store/account/subscriptions?sku=promises_pro&package=com.onenetservers.ignitepromises';
        link.textContent = 'Manage with Google Play';
        actions.append(link);
        if (data.plan === 'pro' && !account.adFree && account.access === 'free') await refresh?.();
        return;
      }
      if (data.plan === 'pro' || managed || awaiting) {
        status.textContent = data.plan === 'pro' ? 'Promises Pro is active.' : 'Your subscription needs attention.';
        if (awaiting) status.textContent = 'We’re waiting for payment confirmation. Keep using Free and refresh access in a moment. Please don’t pay twice.';
        const includeClerk = data.manager === 'clerk' && typeof manageAccount === 'function';
        if (managed || includeClerk) {
          const item = doc.createElement('button');
          item.type = 'button';
          item.className = 'secondary';
          item.textContent = managed ? 'Manage with ' + labels[data.manager] : 'Manage subscription';
          item.addEventListener('click', () => {
            if (!active()) return;
            if (managed) void start(data.manager,true);
            else manageAccount();
          });
          actions.append(item);
        }
        if (data.plan === 'pro' && !account.adFree && account.access === 'free') await refresh?.();
        return;
      }
      if (data.readOnly === true && data.plan === 'free') {
        status.textContent = 'You’re on Free. Refresh access here after upgrading in the web preview.';
        return;
      }
      if (account.adFree || data.plan !== 'free' || !(test || (live && data.liveCheckout===true)) ||
          data.amount !== 299 || data.currency !== 'USD' || data.interval !== 'month') {
        status.textContent = 'Refresh access to check your plan.';
        return;
      }
      const options = Object.keys(hosts).filter(key => data.ready === true && (!live || key==='stripe') &&
        Array.isArray(data.providers) && data.providers.includes(key) &&
        (!data.pending || key === data.pendingProvider));
      if (!options.length) {
        status.textContent = data.pending || data.retry
          ? 'We’re checking your last payment. Refresh access in a moment.'
          : 'Checkout is unavailable right now. You can keep using Free.';
        return;
      }
      status.textContent = live ? 'Pro · US$2.99 a month. Renews automatically until you cancel in subscription settings.'
        : 'Pro · US$2.99 a month. Test checkout only. No real charges.';
      for (const name of options) {
        const item = doc.createElement('button');
        item.type = 'button';
        item.className = actions.childElementCount ? 'secondary' : 'primary';
        item.textContent = (data.pending ? 'Resume with ' : 'Continue with ') + labels[name];
        item.addEventListener('click', () => start(name,false,live));
        actions.append(item);
      }
    } catch {
      if (active() && sequence === request) status.textContent = 'Couldn’t check your plan. Refresh access to try again.';
    }
  }
  const restored = event => { if (event.persisted) void load(); };
  view.addEventListener('pageshow',restored);
  void load();
  return () => {
    disposed = true;
    request++;
    view.removeEventListener('pageshow',restored);
    if (picker.contains(status)) picker.replaceChildren();
  };
}
