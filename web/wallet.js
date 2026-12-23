/** The visitor's balance, as the server sees it. The page never decides what someone can afford. */
import { localWallet } from './local-wallet.js';

let local = null; // used only while the site has no database yet (docs/SETUP.md)

async function call(method, path, body) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (res.status >= 500 && res.status !== 503) throw new Error('server');
  return res.json();
}

export const wallet = {
  async me(order) {
    if (local) return local.me();
    const me = await call('GET', '/api/me' + (order ? `?order=${encodeURIComponent(order)}` : ''));
    if (me.setup) { local = localWallet(); return local.me(); }
    return me;
  },
  /** { ok, reason: 'balance' | 'slow_down', ...balance }. Asking twice for the same stickers costs nothing extra. */
  grab: (stickers) => (local ? local.grab(stickers) : call('POST', '/api/grab', { stickers })),
  /** { action, fields } to post to PayFast, or { error }. */
  checkout: (plan) => (local ? local.checkout(plan) : call('POST', '/api/checkout', { plan })),
  restore: (code) => (local ? local.restore(code) : call('POST', '/api/restore', { code })),
};
