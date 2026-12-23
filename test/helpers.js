/** A stand-in for Supabase and PayFast: the real SQL on a real Postgres (in memory), and a PayFast that signs like PayFast. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { urlencode } from '../server/payfast.js';

export const ENV = { SUPABASE_URL: 'http://supabase.test', SUPABASE_SECRET_KEY: 'sb_secret_test', PAYFAST_MERCHANT_ID: '10004002', PAYFAST_MERCHANT_KEY: 'q1cd2rdny4a53', PAYFAST_PASSPHRASE: 'pass phrase!' };

export async function world() {
  const pg = new PGlite();
  await pg.exec('create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon, authenticated, service_role;');
  const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8');
  await pg.exec(sql); await pg.exec(sql); // running it twice has to be safe
  await pg.exec('set role service_role');
  const pf = { answer: 'VALID', down: false, seen: [] };
  const fetcher = async (url, init) => {
    url = String(url);
    if (url.startsWith('http://supabase.test/rest/v1/rpc/')) {
      if (init.headers.apikey !== ENV.SUPABASE_SECRET_KEY) return new Response('no', { status: 401 });
      const fn = url.split('/').pop(), args = JSON.parse(init.body), names = Object.keys(args);
      const out = await pg.query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, names.map((n) => args[n]));
      return Response.json(out.rows[0].r);
    }
    if (url.endsWith('/eng/query/validate')) { pf.seen.push({ url, body: init.body }); if (pf.down) throw new Error('down'); return new Response(pf.answer); }
    throw new Error('unexpected call to ' + url);
  };
  return { pg, pf, fetcher };
}

/** A notification exactly as PayFast lays it out, blank fields included. */
export function itnBody(over = {}, passphrase = ENV.PAYFAST_PASSPHRASE) {
  const d = { m_payment_id: '', pf_payment_id: '1089250', payment_status: 'COMPLETE', item_name: 'STYX 20 sticker credits', item_description: '', amount_gross: '20.00', amount_fee: '-2.64', amount_net: '17.36',
    custom_str1: '', custom_str2: '', custom_str3: '', custom_str4: '', custom_str5: '', custom_int1: '', custom_int2: '', custom_int3: '', custom_int4: '', custom_int5: '', name_first: "Zoë (Test)", name_last: "O'Neil~*", email_address: 'buyer+1@example.com', merchant_id: ENV.PAYFAST_MERCHANT_ID, ...over };
  const text = Object.entries(d).map(([k, v]) => `${k}=${urlencode(v)}`).join('&');
  return `${text}&signature=${createHash('md5').update(`${text}&passphrase=${urlencode(passphrase)}`).digest('hex')}`;
}
