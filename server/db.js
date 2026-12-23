/** Supabase, through its REST API. Only the functions in supabase/schema.sql are ever called. */
export function database(env, fetcher = fetch) {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, ''), key = env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) return null;
  return async (fn, args = {}) => {
    const headers = { 'content-type': 'application/json', apikey: key };
    if (!key.startsWith('sb_')) headers.authorization = `Bearer ${key}`; // older projects: the service_role key
    const res = await fetcher(`${url}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(args), signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`${fn}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    return res.json();
  };
}
