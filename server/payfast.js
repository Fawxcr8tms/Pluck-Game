/**
 * PayFast custom integration (once-off payments). Docs: https://developers.payfast.co.za/docs
 * Checkout: signed fields the browser posts to PayFast. ITN: PayFast tells us, server to server, that money arrived.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

const HOSTS = { live: 'https://www.payfast.co.za', sandbox: 'https://sandbox.payfast.co.za' };

/** Anything but an explicit "live" is the sandbox, so a typo never takes real money. */
export function payfastConfig(env) {
  const { PAYFAST_MERCHANT_ID: id, PAYFAST_MERCHANT_KEY: key, PAYFAST_PASSPHRASE: passphrase } = env;
  if (!id || !key || !passphrase) return null;
  const mode = String(env.PAYFAST_MODE || '').trim().toLowerCase() === 'live' ? 'live' : 'sandbox';
  return { id: id.trim(), key: key.trim(), passphrase: passphrase.trim(), sandbox: mode === 'sandbox', host: HOSTS[mode] };
}

const md5 = (s) => createHash('md5').update(s).digest('hex');
/** PHP's urlencode: capitals, spaces as +, and the five characters JavaScript leaves alone. */
export const urlencode = (s) => encodeURIComponent(s).replace(/[!'()*~]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g, '+');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** The fields to post to PayFast, in PayFast's documented order (the signature depends on it). */
export function checkoutFields(pf, { orderId, plan, origin }) {
  const fields = {
    merchant_id: pf.id,
    merchant_key: pf.key,
    return_url: `${origin}/?paid=${orderId}`,
    cancel_url: `${origin}/?cancelled=1`,
    notify_url: `${origin}/api/payfast/itn`,
    m_payment_id: orderId,
    amount: plan.rand.toFixed(2),
    item_name: plan.name,
  };
  const text = Object.entries(fields).map(([k, v]) => `${k}=${urlencode(v.trim())}`).join('&');
  return { action: `${pf.host}/eng/process`, fields: { ...fields, signature: md5(`${text}&passphrase=${urlencode(pf.passphrase)}`) } };
}

/**
 * Checks an ITN. Returns { ok: true, data } or { ok: false, status, why }.
 * status 400: not genuine, don't bother again. 503: couldn't check, PayFast should retry.
 */
export async function verifyItn(pf, rawBody, fetcher = fetch) {
  const pairs = [...new URLSearchParams(rawBody)], data = Object.fromEntries(pairs);
  // 1. Signature: every field before `signature`, in the order sent, blank ones included.
  const cut = pairs.findIndex(([k]) => k === 'signature');
  if (cut < 1) return { ok: false, status: 400, why: 'no signature' };
  const text = pairs.slice(0, cut).map(([k, v]) => `${k}=${urlencode(v)}`).join('&');
  if (!same(md5(`${text}&passphrase=${urlencode(pf.passphrase)}`), data.signature)) return { ok: false, status: 400, why: 'bad signature' };
  // 2. It's about our account.
  if (data.merchant_id !== pf.id) return { ok: false, status: 400, why: 'wrong merchant' };
  // 3. PayFast itself confirms it sent this. (The amount is checked against the order, in the database.)
  let answer;
  try {
    const res = await fetcher(`${pf.host}/eng/query/validate`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: text, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return { ok: false, status: 503, why: `validate answered ${res.status}` };
    answer = (await res.text()).trim();
  } catch (e) { return { ok: false, status: 503, why: `validate unreachable: ${e.message}` }; }
  if (answer.startsWith('INVALID')) return { ok: false, status: 400, why: 'PayFast says INVALID' };
  if (!answer.startsWith('VALID')) return { ok: false, status: 503, why: 'odd answer from validate' };
  return { ok: true, data };
}
