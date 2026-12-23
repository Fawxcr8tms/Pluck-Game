/**
 * The STYX server: one Cloudflare Worker. Cloudflare serves web/ by itself; only /api/* reaches this code.
 *
 *   GET  /api/me            balance (and, with ?order=, whether that payment has landed)
 *   POST /api/grab          { stickers: [uuid] }  pay for stickers. Asking twice for the same one is free
 *   POST /api/checkout      { plan }              start a PayFast payment
 *   POST /api/restore       { code }              bring a balance over from another device
 *   POST /api/payfast/itn   PayFast's webhook
 *
 * No accounts: each browser gets a random wallet code in a cookie, and that code is the key to its balance.
 * The database only ever sees a hash of it.
 */
import { createHash, randomBytes } from 'node:crypto';
import { LIMITS, PLANS } from '../web/plans.js';
import { database } from './db.js';
import { checkoutFields, payfastConfig, verifyItn } from './payfast.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // no I, L, O or U, so a code survives being read aloud
const newCode = () => Array.from(randomBytes(20), (b) => LETTERS[b & 31]).join(''); // 100 random bits
const tidyCode = (s) => String(s ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
const isCode = (s) => /^[0-9A-HJKMNP-TV-Z]{20}$/.test(s);
const pretty = (s) => s.match(/.{5}/g).join('-');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });

export async function handle(request, env, fetcher = fetch) {
  const url = new URL(request.url), route = `${request.method} ${url.pathname.replace(/\/$/, '')}`;
  const db = database(env, fetcher), pf = payfastConfig(env);
  if (route === 'POST /api/payfast/itn') return itn(request, db, pf, fetcher);

  if (request.method === 'POST') {
    // Our own page only: browsers send Origin with every POST, and other sites can't send JSON without asking first.
    const origin = request.headers.get('origin');
    if ((origin && origin !== url.origin) || !request.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'forbidden' }, 403);
  }
  if (!db) return json({ setup: true }, route === 'GET /api/me' ? 200 : 503);

  const cookie = tidyCode(request.headers.get('cookie')?.match(/(?:^|;\s*)styx=([^;]+)/)?.[1]);
  const code = isCode(cookie) ? cookie : null, wallet = (c) => sha(`styx:${c}`);
  const keep = (c) => ({ 'set-cookie': `styx=${c}; Path=/; Max-Age=34560000; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}` });
  // Changes daily and can't be turned back into an address: enough to count with, useless for tracking.
  const network = sha(`${env.SUPABASE_SECRET_KEY}|${new Date().toISOString().slice(0, 10)}|${request.headers.get('cf-connecting-ip') ?? 'local'}`).slice(0, 32);
  const extras = (c, known) => ({ payments: !!pf, sandbox: !!pf?.sandbox, code: c && known ? pretty(c) : null });
  const body = async () => { try { return (await request.json()) ?? {}; } catch { return {}; } };

  if (route === 'GET /api/me') {
    const order = url.searchParams.get('order'), me = await db('styx_me', { p_wallet: code && wallet(code), p_order: UUID.test(order ?? '') ? order : null });
    return json({ ...me, ...extras(code, me.known) }, 200, code ? keep(code) : {});
  }

  if (route === 'POST /api/grab') {
    const { stickers } = await body();
    if (!Array.isArray(stickers) || !stickers.length || stickers.length > LIMITS.grabsPerHour || !stickers.every((s) => typeof s === 'string' && UUID.test(s))) return json({ error: 'bad_request' }, 400);
    const c = code ?? newCode();
    const r = await db('styx_grab', { p_wallet: wallet(c), p_stickers: stickers, p_network: network, p_hourly: LIMITS.grabsPerHour, p_daily: LIMITS.grabsPerDay, p_network_free: LIMITS.freePerNetworkPerDay });
    return json({ ...r, ...extras(c, r.known) }, r.ok ? 200 : r.reason === 'slow_down' ? 429 : 402, keep(c));
  }

  if (route === 'POST /api/checkout') {
    const { plan: key } = await body(), plan = Object.hasOwn(PLANS, key) ? PLANS[key] : null;
    if (!plan) return json({ error: 'bad_request' }, 400);
    if (!pf) return json({ error: 'payments_off' }, 503);
    const c = code ?? newCode();
    const r = await db('styx_order', { p_wallet: wallet(c), p_plan: key, p_cents: plan.rand * 100, p_credits: plan.credits, p_unlimited: plan.unlimited, p_network: network, p_hourly: LIMITS.ordersPerNetworkPerHour });
    if (!r.ok) return json({ error: r.reason }, r.reason === 'slow_down' ? 429 : 409);
    return json(checkoutFields(pf, { orderId: r.order, plan, origin: url.origin }), 200, keep(c));
  }

  if (route === 'POST /api/restore') {
    const next = tidyCode((await body()).code);
    const r = isCode(next) ? await db('styx_restore', { p_from: code && wallet(code), p_to: wallet(next) }) : { ok: false };
    if (!r.ok) return json({ error: 'unknown_code' }, 404);
    return json({ ...r, ...extras(next, true) }, 200, keep(next));
  }
  return json({ error: 'not_found' }, 404);
}

async function itn(request, db, pf, fetcher) {
  // Not set up yet: ask PayFast to come back rather than lose a payment.
  if (!db || !pf) return new Response('not configured', { status: 503 });
  const raw = await request.text();
  if (raw.length > 20000) return new Response('too big', { status: 400 });
  const check = await verifyItn(pf, raw, fetcher);
  if (!check.ok) { console.warn('ITN refused:', check.why); return new Response(check.why, { status: check.status }); }
  const d = check.data;
  if (d.payment_status !== 'COMPLETE') return new Response('noted');
  if (!UUID.test(d.m_payment_id ?? '')) { console.error('ITN for a payment STYX did not start:', d.pf_payment_id); return new Response('not ours'); }
  const result = await db('styx_paid', { p_order: d.m_payment_id, p_pf_payment: d.pf_payment_id, p_cents: Math.round(Number(d.amount_gross) * 100) });
  // Anything else means money arrived that didn't become credits: a person needs to look at it.
  if (!['paid', 'already_paid'].includes(result)) console.error(`ITN needs a look: ${result}, PayFast payment ${d.pf_payment_id}, order ${d.m_payment_id}`);
  return new Response(result);
}

export default {
  async fetch(request, env) {
    try { return await handle(request, env); }
    catch (e) { console.error(e); return json({ error: 'server' }, 500); } // a 500 also makes PayFast retry
  },
  // Once a day: clears old rows, and keeps a free Supabase project from being paused for inactivity.
  async scheduled(_event, env) { await database(env)?.('styx_tidy'); },
};
