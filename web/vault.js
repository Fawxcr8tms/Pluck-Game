/** Stickers live on this device, in the browser's own database. Nothing here is uploaded. */
const memory = { stickers: new Map(), pending: new Map() };
let opening = null, broken = false;

const open = () => (opening ??= new Promise((ok, no) => {
  const r = indexedDB.open('styx', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('stickers', { keyPath: 'id' }); r.result.createObjectStore('pending', { keyPath: 'id' }); };
  r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { r.result.close(); opening = null; }; ok(r.result); };
  r.onerror = () => no(r.error);
}));

/** Runs work(stores) in one transaction: all of it happens, or none. */
async function tx(names, mode, work) {
  const db = await open();
  return new Promise((ok, no) => {
    const t = db.transaction(names, mode), out = work(...names.map((n) => t.objectStore(n)));
    t.oncomplete = () => ok(out?.result); t.onerror = t.onabort = () => no(t.error ?? new Error('storage'));
  });
}
/** Some private windows have no storage at all: carry on in memory, for this visit only. */
async function safely(real, fake) {
  if (!broken) try { return await real(); } catch (e) { if (e?.name === 'QuotaExceededError') throw e; console.warn('No storage here:', e); broken = true; }
  return fake();
}
const list = (name) => safely(() => tx([name], 'readonly', (s) => s.getAll()), () => [...memory[name].values()]);

export const vault = {
  get temporary() { return broken; },
  stickers: () => list('stickers'),
  put: (s) => safely(() => tx(['stickers'], 'readwrite', (st) => { st.put(s); }), () => { memory.stickers.set(s.id, s); }),
  remove: (id) => safely(() => tx(['stickers'], 'readwrite', (st) => { st.delete(id); }), () => { memory.stickers.delete(id); }),
  /** The latest catch, kept until it's saved, so paying (which leaves the page) can't lose it. */
  pending: () => list('pending'),
  setPending: (all) => safely(() => tx(['pending'], 'readwrite', (p) => { p.clear(); all.forEach((c) => p.put(c)); }), () => { memory.pending = new Map(all.map((c) => [c.id, c])); }),
  /** Moves one paid-for sticker from the catch into the vault. */
  keep: (s) => safely(() => tx(['stickers', 'pending'], 'readwrite', (st, p) => { st.put(s); p.delete(s.id); }), () => { memory.stickers.set(s.id, s); memory.pending.delete(s.id); }),
};
