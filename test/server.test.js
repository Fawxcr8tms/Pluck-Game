import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handle } from '../server/worker.js';
import { ENV, itnBody, world } from './helpers.js';

const id = () => crypto.randomUUID(), ids = (n) => Array.from({ length: n }, id);
/** A browser: keeps its cookie between calls. */
function browser(w, { ip = '1.1.1.1', env = ENV, cookie = '' } = {}) {
  const call = async (method, path, body, headers = {}) => {
    const res = await handle(new Request('https://styx.test' + path, { method, body: body && JSON.stringify(body), headers: { 'cf-connecting-ip': ip, ...(cookie && { cookie }), ...(body && { 'content-type': 'application/json', origin: 'https://styx.test' }), ...headers } }), env, w.fetcher);
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    return { status: res.status, set, ...(await res.json()) };
  };
  return { me: (order) => call('GET', '/api/me' + (order ? `?order=${order}` : '')), grab: (stickers) => call('POST', '/api/grab', { stickers }), buy: (plan) => call('POST', '/api/checkout', { plan }), restore: (code) => call('POST', '/api/restore', { code }), call, get cookie() { return cookie; } };
}
const itn = async (w, body, env = ENV) => { const r = await handle(new Request('https://styx.test/api/payfast/itn', { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' } }), env, w.fetcher); return { status: r.status, text: await r.text() }; };
const pay = async (w, b, plan) => { const c = await b.buy(plan), order = c.fields.m_payment_id; const r = await itn(w, itnBody({ m_payment_id: order, amount_gross: c.fields.amount, pf_payment_id: String(Math.floor(Math.random() * 1e9)) })); return { order, ...r }; };

test('one free grab a day, back at midnight SAST', async () => {
  const w = await world(), b = browser(w);
  let me = await b.me(); assert.deepEqual([me.free, me.credits, me.unlimited, me.code], [1, 0, false, null]); assert.equal(b.cookie, '');
  assert.equal(new Date(me.resets_at).toISOString().slice(11), '22:00:00.000Z'); assert.ok(new Date(me.resets_at) > new Date());
  assert.equal((await b.grab(ids(2))).reason, 'balance');
  assert.equal((await w.pg.query('select count(*)::int n from wallets')).rows[0].n, 0, 'no row for a refused stranger');
  const one = ids(1), first = await b.grab(one); assert.ok(first.ok); assert.equal(first.free, 0);
  assert.match(first.set, /^styx=[0-9A-Z]{20}; .*HttpOnly; SameSite=Lax; Secure/);
  assert.ok((await b.grab(one)).ok, 'same sticker again is free');
  const no = await b.grab(ids(1)); assert.equal(no.status, 402); assert.equal(no.reason, 'balance');
  await w.pg.query("update wallets set free_day = public.styx_today() - 1"); assert.equal((await b.me()).free, 1); assert.ok((await b.grab(ids(1))).ok);
});

test('R20 top-up: 20 credits, free grab goes first, top-ups stack', async () => {
  const w = await world(), b = browser(w), c = await b.buy('topup');
  assert.equal(c.action, 'https://sandbox.payfast.co.za/eng/process');
  assert.deepEqual(Object.keys(c.fields), ['merchant_id', 'merchant_key', 'return_url', 'cancel_url', 'notify_url', 'm_payment_id', 'amount', 'item_name', 'signature']);
  assert.equal(c.fields.amount, '20.00'); assert.equal(c.fields.notify_url, 'https://styx.test/api/payfast/itn');
  assert.equal((await b.me(c.fields.m_payment_id)).order, 'pending');
  const body = itnBody({ m_payment_id: c.fields.m_payment_id });
  assert.deepEqual(await itn(w, body), { status: 200, text: 'paid' });
  assert.deepEqual(await itn(w, body), { status: 200, text: 'already_paid' }, 'PayFast resending changes nothing');
  assert.equal(w.pf.seen[0].url, 'https://sandbox.payfast.co.za/eng/query/validate'); assert.ok(!w.pf.seen[0].body.includes('signature'));
  const me = await b.me(c.fields.m_payment_id); assert.deepEqual([me.order, me.credits, me.free], ['paid', 20, 1]); assert.match(me.code, /^(.{5}-){3}.{5}$/);
  const g = await b.grab(ids(3)); assert.deepEqual([g.free, g.credits], [0, 18]);
  await pay(w, b, 'topup'); assert.equal((await b.me()).credits, 38);
});

test('R50 unlimited, with the quiet hourly limit', async () => {
  const w = await world(), b = browser(w); assert.equal((await pay(w, b, 'unlimited')).text, 'paid');
  assert.ok((await b.me()).unlimited); assert.ok((await b.grab(ids(59))).ok);
  const r = await b.grab(ids(2)); assert.equal(r.status, 429); assert.equal(r.reason, 'slow_down'); assert.ok((await b.grab(ids(1))).ok);
  assert.equal((await b.buy('topup')).error, 'already_unlimited');
  await w.pg.query("update grabs set created_at = created_at - interval '2 hours'"); assert.ok((await b.grab(ids(60))).ok);
});

test('forged, altered and mismatched notifications give nothing', async () => {
  const w = await world(), b = browser(w), order = (await b.buy('unlimited')).fields.m_payment_id, good = { m_payment_id: order, amount_gross: '50.00' };
  assert.equal((await itn(w, itnBody(good, 'wrong passphrase'))).status, 400);
  assert.equal((await itn(w, itnBody(good).replace('50.00', '51.00'))).status, 400);
  assert.equal((await itn(w, 'm_payment_id=' + order)).status, 400); assert.equal((await itn(w, '')).status, 400);
  assert.equal((await itn(w, itnBody({ ...good, merchant_id: '1' }))).status, 400);
  assert.equal((await itn(w, itnBody({ ...good, amount_gross: '5.00' }))).text, 'wrong_amount');
  assert.equal((await itn(w, itnBody({ ...good, m_payment_id: id() }))).text, 'unknown_order');
  assert.equal((await itn(w, itnBody({ ...good, payment_status: 'CANCELLED' }))).text, 'noted');
  w.pf.answer = 'INVALID'; assert.equal((await itn(w, itnBody(good))).status, 400);
  w.pf.answer = '<html>'; assert.equal((await itn(w, itnBody(good))).status, 503);
  w.pf.down = true; assert.equal((await itn(w, itnBody(good))).status, 503, 'PayFast retries later');
  assert.equal((await b.me(order)).unlimited, false);
  w.pf.down = false; w.pf.answer = 'VALID'; assert.equal((await itn(w, itnBody(good))).text, 'paid');
  assert.equal((await itn(w, itnBody({ ...good, pf_payment_id: '999' }))).text, 'paid_twice');
});

test('a wallet code moves the balance to another device', async () => {
  const w = await world(), a = browser(w); await pay(w, a, 'topup'); const { code } = await a.me();
  const b = browser(w, { ip: '2.2.2.2' }); await pay(w, b, 'topup'); await b.grab(ids(1));
  const late = (await b.buy('topup')).fields.m_payment_id;
  assert.equal((await b.restore('nope')).status, 404); assert.equal((await b.restore('00000-00000-00000-00000')).status, 404);
  const r = await b.restore(' ' + code.toLowerCase().replaceAll('-', ' ')); assert.ok(r.ok); assert.deepEqual([r.credits, r.free, r.code], [40, 0, code]);
  await itn(w, itnBody({ m_payment_id: late, pf_payment_id: '777' })); assert.equal((await a.me()).credits, 60, 'a payment in flight follows');
  assert.equal((await b.restore(code)).credits, 60, 'typing it twice adds nothing');
});

test('two taps at once are charged once, and never below zero', async () => {
  const w = await world(), b = browser(w); await pay(w, b, 'topup'); const s = ids(5);
  await Promise.all([b.grab(s), b.grab(s), b.grab(s)]); assert.equal((await b.me()).credits, 16);
  const many = await Promise.all(Array.from({ length: 5 }, () => b.grab(ids(6)))); assert.equal(many.filter((r) => r.ok).length, 2); assert.equal((await b.me()).credits, 4);
});

test('free grabs per connection are capped, paying customers are not', async () => {
  const w = await world(); for (let i = 0; i < 100; i++) assert.ok((await browser(w).grab(ids(1))).ok);
  assert.equal((await browser(w).grab(ids(1))).status, 429); assert.ok((await browser(w, { ip: '9.9.9.9' }).grab(ids(1))).ok);
  const b = browser(w); await pay(w, b, 'topup'); assert.ok((await b.grab(ids(1))).ok);
});

test('bad requests, other websites and missing settings', async () => {
  const w = await world(), b = browser(w);
  for (const s of [null, [], ['x'], 'x', ids(61), [1]]) assert.equal((await b.grab(s)).status, 400);
  for (const p of ['gold', undefined, '__proto__', 'toString']) assert.equal((await b.buy(p)).status, 400);
  assert.equal((await b.call('POST', '/api/grab', { stickers: ids(1) }, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await b.call('POST', '/api/grab', { stickers: ids(1) }, { 'content-type': 'text/plain' })).status, 403);
  assert.equal((await b.call('GET', '/api/nope')).status, 404);
  assert.deepEqual((({ status, setup }) => ({ status, setup }))(await browser(w, { env: {} }).me()), { status: 200, setup: true });
  assert.equal((await itn(w, itnBody(), {})).status, 503, 'an unconfigured site asks PayFast to retry');
  const free = browser(w, { env: { ...ENV, PAYFAST_MERCHANT_ID: '' } }); assert.equal((await free.me()).payments, false); assert.equal((await free.buy('topup')).error, 'payments_off');
  const live = await browser(w, { env: { ...ENV, PAYFAST_MODE: ' Live ' } }).buy('topup'); assert.equal(live.action, 'https://www.payfast.co.za/eng/process');
});

test('the public database roles can do nothing', async () => {
  const w = await world();
  for (const role of ['anon', 'authenticated']) {
    await w.pg.exec(`reset role; set role ${role}`);
    for (const q of ["select public.styx_me('x')", "select public.styx_paid(gen_random_uuid(), '1', 1)", "select public.styx_restore('a','b')", 'select public.styx_tidy()', 'select * from public.wallets', "insert into public.wallets (id) values ('x')", 'select * from public.orders']) await assert.rejects(w.pg.query(q), /permission denied/, `${role}: ${q}`);
  }
  await w.pg.exec('reset role; set role service_role'); await w.pg.query('select public.styx_tidy()');
});
