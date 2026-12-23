/** STYX's screens: the vault (home), a catch, one sticker, and the sheets for paying. */
import { CORAL, CREAM, LIME, PINK, PURPLE, YELLOW, blob, burst, icon, river, sparkles, wordmark } from './art.js';
import { save as saveFiles, share } from './deliver.js';
import { animatedGif } from './grabber/encode.js';
import { grabStickers } from './grabber/recording.js';
import { install, isApple } from './install.js';
import { PLANS } from './plans.js';
import { vault } from './vault.js';
import { wallet } from './wallet.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const plural = (n, word = 'sticker') => `${n} ${word}${n === 1 ? '' : 's'}`;

/* ---------------- drawings ---------------- */
const DRAW = { mark: wordmark('#FFFFFF', LIME), river: river(), sparkles: sparkles('#FFFFFF') };
const draw = (n, svg) => { n.innerHTML = svg; n.style.display = 'block'; n.setAttribute('aria-hidden', 'true'); };
document.querySelectorAll('[data-art]').forEach((n) => draw(n, DRAW[n.dataset.art]));
document.querySelectorAll('[data-blob]').forEach((n) => draw(n, blob({ pink: PINK, yellow: YELLOW, coral: CORAL }[n.dataset.blob])));
document.querySelectorAll('[data-icon]').forEach((n) => draw(n, icon(n.dataset.icon, 'currentColor')));
const ico = (name, c = 'currentColor') => `<i aria-hidden="true" style="display:block">${icon(name, c)}</i>`;
const TILES = [PINK, CREAM, YELLOW, '#B79BFA', LIME, CORAL];
const tileFor = (key) => { let h = 0; for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return TILES[h % TILES.length]; };
$('howRecord').textContent = isApple ? 'Open Control Centre, tap the round record button, then open TikTok comments in light mode.' : "Start your phone's screen recorder, then open TikTok comments in light mode.";

/* ---------------- state ---------------- */
let stickers = [], me = null, view = 'vault', currentId = null, filter = 'all', query = '';
const fresh = new Set(); // just saved, not opened yet
const urls = new Map(); // blobs on screen
const urlOf = (key, file) => { if (!urls.has(key)) urls.set(key, URL.createObjectURL(file)); return urls.get(key); };
const forget = (id) => { for (const k of [id, id + ':gif', id + ':catch']) if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } };
/** How many stickers can be saved right now. */
const left = () => (!me ? 0 : me.unlimited ? Infinity : me.credits + me.free);

/* ---------------- moving around ---------------- */
function show(name) {
  view = name;
  for (const v of ['vault', 'catch', 'detail']) $('v-' + v).hidden = v !== name;
  $('dock').hidden = name !== 'vault'; $('savedock').hidden = true;
  $('v-' + name).scrollTop = 0; closeSheet();
}
function open(name) { // the phone's back button works too
  if (history.state?.view) history.replaceState({ view: name }, ''); else history.pushState({ view: name }, '');
  show(name);
}
function home() { if (history.state?.view) history.back(); goHome(); }
function goHome() { if (view === 'catch') { job?.cancel(); job = null; } show('vault'); renderVault(); }
addEventListener('popstate', () => { if (view !== 'vault' && !history.state?.view) goHome(); });

function toast(text) {
  document.querySelector('.toast')?.remove();
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = text; t.setAttribute('role', 'status');
  $('screen').appendChild(t); setTimeout(() => t.remove(), 3200);
}
/** buttons: [label, action, primary]. Tapping outside closes it. */
function sheet(title, html, buttons = []) {
  document.querySelector('.toast')?.remove();
  $('overlay').innerHTML = `<div class="sheet"><div class="sheet-body" role="dialog" aria-modal="true" aria-label="${esc(title)}" tabindex="-1"><h3>${esc(title)}</h3>${html}<div class="actions-row"></div></div></div>`;
  const bg = $('overlay').firstChild, row = bg.querySelector('.actions-row');
  for (const [label, act, primary] of buttons) {
    const b = document.createElement('button'); b.className = primary ? 'btn' : 'ghost'; b.textContent = label;
    b.addEventListener('click', () => { if (act?.(b) !== 'stay') closeSheet(bg); }); row.appendChild(b);
  }
  if (!buttons.length) row.remove();
  bg.addEventListener('click', (e) => { if (e.target === bg) closeSheet(bg); });
  bg.firstChild.focus(); return bg;
}
const closeSheet = (one) => { if (!one || one.isConnected) $('overlay').innerHTML = ''; };
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

/* ---------------- balance ---------------- */
async function refresh(order) {
  try { me = await wallet.me(order); } catch { if (!me) me = { offline: true, credits: 0, free: 0 }; }
  renderBalance(); if (view === 'catch') renderSave();
  return me;
}
function renderBalance() {
  const el = $('balance'); el.hidden = !me; if (!me) return;
  const [n, big, small] = me.offline ? ['?', "Can't reach STYX", 'Your saved stickers still work. Tap to try again.']
    : me.unlimited ? ['∞', 'Unlimited grabs', 'Paid once, yours to use.']
    : me.credits ? [me.credits, `${plural(me.credits, 'credit')} left`, me.free ? "Plus today's free grab." : 'Your free grab is back at midnight.']
    : me.free ? [1, '1 free grab today', 'You get a new one every midnight.']
    : [0, "Today's free grab is used", 'The next one lands at midnight.'];
  el.innerHTML = `<button class="now" aria-label="${esc(big)}. Balance details"><i class="coin" data-n="${n}" aria-hidden="true">${blob(me.unlimited || left() ? LIME : '#6B6B6B')}</i><span><b>${big}</b><small>${small}</small></span><i class="more">${ico('back')}</i></button>
    ${me.unlimited || me.offline ? '' : `<div class="buy"><button class="yellow" data-plan="topup">Top up <strong>R${PLANS.topup.rand}</strong></button><button class="lime" data-plan="unlimited">Unlimited <strong>R${PLANS.unlimited.rand}</strong></button></div>`}`;
  el.querySelector('.now').addEventListener('click', () => (me.offline ? refresh() : account()));
  el.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => checkout(b.dataset.plan)));
}
const planCard = (key, line) => `<button class="plan ${key === 'topup' ? 'yellow' : 'lime'}" data-plan="${key}"><b>${key === 'topup' ? `${PLANS.topup.credits} sticker credits` : 'Unlimited grabs'}</b><strong>R${PLANS[key].rand}</strong><small>${line}</small></button>`;
const PLAN_CARDS = () => planCard('topup', `R${PLANS.topup.rand / PLANS.topup.credits} a sticker. Top up whenever you like.`) + planCard('unlimited', 'Pay once, stop counting.');
const wirePlans = (el) => el.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', () => checkout(b.dataset.plan)));

function paywall(want) {
  const have = left();
  wirePlans(sheet(have ? `You picked ${want}, you have ${have}` : 'Out of grabs for today', `<p>${have ? 'Leave some behind, or get more grabs.' : 'Your catch is safe right here. Get more grabs now, or come back after midnight for your free one.'}</p>${PLAN_CARDS()}`, [[have ? 'Choose fewer' : 'Not now']]));
}

function checkout(key) {
  const plan = PLANS[key], on = me?.payments, demo = me?.demo;
  sheet(key === 'topup' ? 'Top up' : 'Go unlimited', `
    <div class="plan ${key === 'topup' ? 'yellow' : 'lime'}"><b>${key === 'topup' ? `${plan.credits} sticker credits` : 'Unlimited grabs'}</b><strong>R${plan.rand}</strong><small>Once-off. No subscription.</small></div>
    ${demo ? '<p class="test">Demo: no money moves here. On the real site this button opens PayFast.</p>' : on ? (me.sandbox ? '<p class="test">Test mode: PayFast sandbox, no real money.</p>' : '') : "<p>Payments aren't switched on yet. Your daily free grab works in the meantime.</p>"}
    ${on ? '<p class="tiny">You pay on PayFast\'s own page. STYX never sees your card.</p>' : ''}`,
  [['Not now'], ...(demo ? [['Pretend I paid', () => { me = wallet.pretendToPay(key); paid(key); return 'stay'; }, true]] : on ? [[`Pay R${plan.rand}`, (b) => { goPay(key, b); return 'stay'; }, true]] : [])]);
}
async function goPay(key, button) {
  button.disabled = true; button.textContent = 'Opening PayFast…';
  try {
    if (view === 'catch' && catches.length) await vault.setPending(catches.map(pack)); // remembers what was picked
    const r = await wallet.checkout(key);
    if (!r.action) { closeSheet(); if (r.error === 'already_unlimited') await refresh(); return toast({ slow_down: 'Too many tries from this connection. Give it an hour.', already_unlimited: "You're already unlimited.", payments_off: "Payments aren't switched on yet." }[r.error] ?? "That didn't work. Try again."); }
    const f = document.createElement('form'); f.method = 'post'; f.action = r.action;
    for (const [k, v] of Object.entries(r.fields)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); }
    document.body.appendChild(f); f.submit();
  } catch { closeSheet(); toast('No connection. Nothing was charged.'); }
}
addEventListener('pageshow', (e) => { if (e.persisted) { closeSheet(); refresh(); } }); // came back from PayFast with the back button

const codeBox = () => (me?.code ? `<p>Your wallet code. Keep it somewhere safe: it brings your balance to a new phone, or to STYX on your Home Screen.</p><div class="code">${me.code}</div>` : '');
const copyCode = ['Copy code', (b) => { navigator.clipboard?.writeText(me.code).then(() => { b.textContent = 'Copied'; }, () => toast('Press and hold the code to copy it.')); return 'stay'; }];
function paid(key) {
  renderBalance(); renderVault();
  sheet('Paid. Thank you!', `<p>${me.unlimited ? 'Unlimited grabs are on.' : `You have ${plural(me.credits, 'credit')} now.`}</p>${codeBox()}`, [...(me.code ? [copyCode] : []), [catches.length || waiting.length ? 'Back to my catch' : "Let's go", () => { if (view !== 'catch' && waiting.length) openWaiting(); else if (view === 'catch') renderSave(); }, true]]);
}
/** Back from PayFast. Its confirmation goes to the server and can take a moment longer than the customer does. */
async function backFromPayfast(order) {
  const s = sheet('Checking your payment', `<i class="spinner">${burst(LIME)}</i><p>PayFast is telling STYX about it. Usually a few seconds.</p>`);
  for (let i = 0; i < 30; i++) {
    await refresh(order);
    if (me.order === 'paid') return paid();
    if (!s.isConnected) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (s.isConnected) sheet('Still waiting for PayFast', "<p>Some payment methods take longer. If you paid, your balance updates by itself, so there's no need to pay again.</p>", [['OK', null, true]]);
}
function account() {
  const s = sheet('Your balance', `<p>${me.unlimited ? 'Unlimited grabs.' : `${plural(me.credits, 'credit')}${me.free ? ", plus today's free grab" : ''}. Free grabs reset at midnight, South African time.`} One grab saves one sticker, still or moving.</p>
    ${codeBox()}${me.payments || me.code ? '<form id="codeForm" class="stack"><input class="input" id="codeIn" placeholder="Have a wallet code? Type it here" aria-label="Wallet code" autocomplete="off" autocapitalize="characters" spellcheck="false"></form>' : ''}`, [...(me.code ? [copyCode] : []), ['Done', null, true]]);
  s.querySelector('#codeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault(); const code = $('codeIn').value.trim(); if (!code) return;
    try {
      const r = await wallet.restore(code);
      if (!r.ok) return toast("That code doesn't match a wallet. Check it once more.");
      await refresh(); closeSheet(); toast('Welcome back. Balance restored.');
    } catch { toast('No connection. Try again.'); }
  });
}

/* ---------------- vault ---------------- */
let waiting = []; // a catch from earlier that hasn't been saved
function renderVault() {
  const n = stickers.length;
  document.querySelector('.hero').classList.toggle('small', n > 0); $('mine').hidden = !n;
  $('count').textContent = n ? `${plural(n)} ferried over` : 'TikTok stickers,\nto your chats';
  $('howTo').hidden = n > 0; $('howShort').hidden = !n;
  $('waiting').hidden = !waiting.length; $('waiting').innerHTML = `<span>${plural(waiting.length)} waiting</span><span>Pick yours</span>`;
  $('search').hidden = $('filters').hidden = n <= 6;
  if (n <= 6) { filter = 'all'; query = $('search').value = ''; }
  $('filters').innerHTML = [['all', 'All', n], ['moving', 'Moving', stickers.filter((s) => s.moving).length], ['fav', 'Faves', stickers.filter((s) => s.favorite).length]]
    .map(([k, l, c]) => `<button class="chip" data-f="${k}" aria-pressed="${k === filter}">${l}<small>${c}</small></button>`).join('');
  const q = query.trim().toLowerCase();
  const list = stickers.filter((s) => (filter === 'all' || (filter === 'fav' ? s.favorite : s.moving)) && (!q || s.tags.some((t) => t.includes(q)))).sort((a, b) => b.createdAt - a.createdAt);
  $('vaultGrid').innerHTML = list.map((s) => `<button class="cell" style="background:${tileFor(s.id)}" data-id="${s.id}" aria-label="${s.moving ? 'Moving' : 'Still'} sticker ${esc(s.tags.join(', '))}">
      <img src="${urlOf(s.id, s.blob)}" alt="" loading="lazy">${s.favorite ? `<span class="fav">${ico('heartFull')}</span>` : ''}${s.moving ? '<span class="gif">GIF</span>' : ''}${fresh.has(s.id) ? '<span class="new">New</span>' : ''}</button>`).join('')
    || (n ? '<div class="empty"><b>Nothing matches that.</b><p>Try another tag or filter.</p></div>' : '');
}
$('filters').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { filter = b.dataset.f; renderVault(); } });
$('search').addEventListener('input', (e) => { query = e.target.value; renderVault(); });
$('vaultGrid').addEventListener('click', (e) => { const c = e.target.closest('[data-id]'); if (c) openDetail(c.dataset.id); });
$('waiting').addEventListener('click', openWaiting);

/* ---------------- installing ---------------- */
function renderInstall() {
  const way = me?.demo ? null : install.way, el = $('install'); el.hidden = !way; if (!way) return;
  el.innerHTML = `<img src="/icons/icon-192.png" alt=""><div><b>Put STYX on your Home Screen</b><p>${way === 'inapp' ? "This app's built-in browser can't do that. Open STYX in Safari or Chrome first." : isApple ? 'It opens like an app, and Safari keeps your stickers for longer.' : 'It opens like an app, even offline.'}</p></div><button class="x" aria-label="Not now">${ico('close')}</button>${way === 'inapp' ? '' : `<button class="ghost">${way === 'prompt' ? 'Install' : 'Show me how'}</button>`}`;
  el.querySelector('.x').addEventListener('click', () => install.later());
  el.querySelector('.ghost')?.addEventListener('click', () => (way === 'prompt' ? install.prompt() : sheet('Add it in three taps', `
    <div class="how" style="padding:0"><ol>${[['Tap Share', 'The square with the arrow. In newer versions it may sit behind the three dots.'], ['Add to Home Screen', "Scroll down if you don't see it."], ['Tap Add', 'Then open STYX from its icon.']].map(([b, p], i) => `<li><i class="num" data-n="${i + 1}">${blob([PINK, YELLOW, CORAL][i])}</i><div><b>${b}</b><p>${p}</p></div></li>`).join('')}</ol></div>
    <p class="tiny">Do this before you catch anything: the Home Screen version starts with its own empty vault.${me?.code ? ' Bring your balance along with this wallet code:' : ''}</p>${me?.code ? `<div class="code">${me.code}</div>` : ''}`, [['Got it', null, true]])));
}
install.onChange(renderInstall);

/* ---------------- a catch ---------------- */
let job = null, catches = [];
const LOOKING = 'The video never leaves this device.';
const TROUBLE = {
  picture: "That's a picture. STYX needs a screen recording, so it can catch the stickers that move.",
  unreadable: "This browser can't open that video. Try the original recording, straight from Photos.",
  wide: "This video is wider than it is tall. STYX looks for TikTok's phone layout, so record with the phone upright.",
  brief: 'Stickers went by, but none stayed fully in view for about a second. Pause on one, or tap it open.',
  nosticker: "STYX saw TikTok's white panel, but no stickers on it.",
  nopanel: "STYX never saw TikTok's white comment panel. Is the recording in light mode, with the comments open?",
};
const pack = (c) => ({ id: c.id, moving: c.moving, blob: c.blob, frames: c.frames.map(({ blob: b, ms }) => ({ blob: b, ms })), skip: !!c.skip });
const head = (thin, fat, line) => { $('catchTitle').innerHTML = `${thin} <b>${fat}</b>`; $('recSay').textContent = line; };

$('recPick').addEventListener('click', () => $('recFile').click());
$('catchAgain').addEventListener('click', () => $('recFile').click());
$('catchClose').addEventListener('click', home);
$('recStop').addEventListener('click', () => job?.stop());
$('recFile').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) scan(f); });
let hovering = 0;
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('dragenter', () => { hovering++; $('screen').classList.add('over'); });
addEventListener('dragleave', () => { if (--hovering <= 0) { hovering = 0; $('screen').classList.remove('over'); } });
addEventListener('drop', (e) => { e.preventDefault(); hovering = 0; $('screen').classList.remove('over'); if (e.dataTransfer.files[0]) scan(e.dataTransfer.files[0]); });

function clearCatch() { catches.forEach((c) => forget(c.id)); catches = []; $('recOut').innerHTML = ''; $('catchNone').hidden = true; }
async function scan(file) {
  job?.cancel(); open('catch'); clearCatch();
  $('recWork').hidden = false; $('recBar').value = 0; head('Watching your', 'video', 'Opening it…');
  const mine = job = grabStickers(file, $('recVideo'), {
    onProgress(part, count) { $('recBar').value = part; $('recSay').textContent = `${count ? `${plural(count)} so far` : 'Looking for stickers'}. ${LOOKING}`; },
    onCatch(c) { c.id = crypto.randomUUID(); catches.push(c); addCell(c); },
    onDrop(c) { const i = catches.indexOf(c); if (i >= 0) { catches.splice(i, 1); c.cell.remove(); forget(c.id); } },
    onBlocked() { $('recSay').textContent = 'Your browser paused the video. Press play on it to carry on.'; },
  });
  let result; try { result = await mine.done; } catch (e) { console.error(e); result = { problem: 'unreadable', catches: [] }; }
  if (!result || job !== mine) return;
  job = null; $('recWork').hidden = true;
  if (!result.catches.length) { head("Today's", 'catch', 'Nothing in the net.'); $('catchWhy').textContent = TROUBLE[result.problem]; $('catchNone').hidden = false; return; }
  // Pick everything the balance covers. With nothing left, pick it all: the save button explains.
  if (!me || me.offline) await refresh();
  const can = left(); if (can > 0) catches.forEach((c, i) => { c.skip = i >= can; });
  waiting = catches.slice(); vault.setPending(catches.map(pack)).catch(() => {});
  showCatch();
}
function openWaiting() { open('catch'); clearCatch(); catches = waiting.slice(); $('recWork').hidden = true; catches.forEach(addCell); showCatch(); }
function showCatch() {
  const n = catches.length, moving = catches.filter((c) => c.moving).length;
  head("Today's", 'catch', `${plural(n)}${moving ? `, ${moving} moving` : ''}. Tap to pick the ones you want.`);
  catches.forEach(paintCell); renderSave();
}
function addCell(c) {
  const el = c.cell = document.createElement('button'), i = catches.indexOf(c); el.className = 'cell'; el.style.background = TILES[i % TILES.length];
  el.setAttribute('aria-label', `${c.moving ? 'Moving' : 'Still'} sticker ${i + 1}`);
  el.innerHTML = `<img src="${urlOf(c.id + ':catch', c.blob)}" alt=""><span class="check">${ico('check', LIME)}</span>${c.moving ? '<span class="gif">GIF</span>' : ''}`;
  el.addEventListener('click', () => { if (job || saving) return; c.skip = !c.skip; paintCell(c); renderSave(); });
  $('recOut').appendChild(el); if (job) el.classList.add('sel');
}
function paintCell(c) { c.cell.classList.toggle('sel', !c.skip); c.cell.setAttribute('aria-pressed', String(!c.skip)); }
let saving = false;
function renderSave() {
  if (job || saving || !catches.length || view !== 'catch') return;
  const n = catches.filter((c) => !c.skip).length, can = left(), b = $('savebar'); $('savedock').hidden = false; b.disabled = false;
  b.textContent = n ? `Save ${plural(n)}` : 'Let them all go';
  $('cost').textContent = !n ? '' : !me || me.offline ? 'Offline. Saving needs a connection.' : me.unlimited ? 'Unlimited: help yourself.'
    : n > can ? (can ? `You have ${plural(can, 'grab')}. Pick fewer or get more.` : "You're out of grabs for today.")
    : me.free ? (n === 1 ? "Uses today's free grab." : `Uses today's free grab and ${plural(n - 1, 'credit')}.`) : `Uses ${plural(n, 'credit')}. ${me.credits - n} left after.`;
}
$('savebar').addEventListener('click', save);
async function save() {
  const list = catches.filter((c) => !c.skip);
  if (!list.length) { waiting = []; vault.setPending([]).catch(() => {}); return home(); }
  if (me && !me.offline && list.length > left()) return paywall(list.length);
  saving = true; const b = $('savebar'); b.disabled = true; b.textContent = 'Saving…';
  try {
    let r; try { r = await wallet.grab(list.map((c) => c.id)); } catch { return toast('No connection. Your catch is safe, try again.'); }
    if (r.ok === undefined) return toast("That didn't work. Your catch is safe, try again.");
    me = { ...me, ...r, offline: false }; renderBalance();
    if (!r.ok) return r.reason === 'balance' ? paywall(list.length) : toast("That's a lot of stickers. Take a breather and try again in an hour.");
    let n = 0;
    for (const c of list) {
      if (list.length > 1) b.textContent = `Saving ${++n} of ${list.length}…`;
      const s = { id: c.id, moving: c.moving, blob: c.blob, gif: c.moving ? await animatedGif(c.frames) : null, tags: [], favorite: false, createdAt: Date.now() + n };
      await vault.keep(s); stickers.push(s); fresh.add(s.id);
      catches = catches.filter((x) => x !== c); waiting = waiting.filter((x) => x.id !== c.id); c.cell.remove(); // paid for and stored: never asks again
    }
    waiting = []; await vault.setPending([]).catch(() => {}); // the ones left behind
    clearCatch(); saving = false; home(); savedSheet(stickers.slice(-list.length));
    navigator.storage?.persist?.().catch(() => {});
  } catch (e) {
    console.error(e); toast(e?.name === 'QuotaExceededError' ? 'Your phone is out of space for STYX. Delete a few stickers and save again, it won\'t cost extra.' : "Couldn't store that. Try again, it won't cost extra.");
  } finally { saving = false; renderSave(); }
}

/** "Where did it go?" answered on the spot. */
function savedSheet(list) {
  const files = list.map(fileOf), it = list.length === 1 ? 'It' : 'They';
  sheet(`${plural(list.length)} saved`, `<div class="thumbs">${list.map((s) => `<span style="background:${tileFor(s.id)}"><img src="${urlOf(s.id, s.blob)}" alt=""></span>`).join('')}</div>
    <p>${it}${list.length === 1 ? "'s" : "'re"} under <b>My stickers</b>, right here on the home screen.${vault.temporary ? ' Only until you close this page though: this window has no storage.' : ''}</p>
    <p class="tiny">${isApple ? `Want ${it === 'It' ? 'it' : 'them'} in Photos too? Tap the button, then choose Save Image.` : `Want ${it === 'It' ? 'the file' : 'the files'} too? Tap the button.`}</p>`,
  [['My stickers', () => $('mine').scrollIntoView({ behavior: 'smooth' })], [isApple ? 'Save to Photos' : `Save ${list.length === 1 ? 'the file' : 'the files'}`, () => { keepFiles(files); return 'stay'; }, true]]);
}
async function keepFiles(files) {
  const r = await saveFiles(files);
  if (r === 'saved') toast('Saved to your downloads.');
  else if (r === 'blocked') toast('Saving is blocked here. Press and hold the picture instead.');
}
const fileOf = (s) => new File([s.gif ?? s.blob], `styx-${s.id.slice(0, 8)}.${s.gif ? 'gif' : 'png'}`, { type: s.gif ? 'image/gif' : 'image/png' });

/* ---------------- one sticker ---------------- */
function openDetail(id) { currentId = id; fresh.delete(id); open('detail'); renderDetail(); }
function renderDetail() {
  const s = stickers.find((x) => x.id === currentId); if (!s) return home();
  const update = () => { vault.put(s).catch(() => toast("Couldn't store that.")); renderDetail(); };
  $('detailBody').innerHTML = `
    <div class="stage" style="background:${tileFor(s.id)}"><div class="nav"><button id="detailBack" aria-label="Back">${ico('back')}</button></div><img src="${s.gif ? urlOf(s.id + ':gif', s.gif) : urlOf(s.id, s.blob)}" alt="Your sticker"></div>
    <div class="meta"><span>Caught ${new Date(s.createdAt).toLocaleDateString()}</span><button class="heart" id="favBtn" aria-pressed="${!!s.favorite}" aria-label="Favourite">${ico(s.favorite ? 'heartFull' : 'heart')}</button></div>
    <div class="act-grid">
      <button class="act wide lime" id="shareBtn">${ico('share')}Send it to a chat</button>
      <button class="act yellow" id="fileBtn">${ico('photos')}${isApple ? 'Save to Photos' : 'Save file'}</button>
      <button class="act pink" id="copyBtn">${ico('copy')}Copy${s.moving ? ' still' : ''}</button>
    </div>
    ${isApple ? '<p class="hint">For Photos: tap Save to Photos, then Save Image in the menu that opens.</p>' : ''}
    <p class="hint">${s.gif ? 'Travels as a GIF, so it keeps moving.' : s.moving ? 'Caught by an older version of STYX, so chats may show it standing still.' : 'For your WhatsApp sticker tray: save it to Photos, then in WhatsApp open Stickers, tap Create and pick it.'}</p>
    <div class="label">Tags</div>
    <div class="tags">${s.tags.map((t) => `<button class="pill" data-rm="${esc(t)}" aria-label="Remove tag ${esc(t)}">${esc(t)}${ico('close')}</button>`).join('')}
      <form id="tagForm" style="display:contents"><input class="tag-input" id="newTag" placeholder="Add a tag" aria-label="Add a tag" autocomplete="off" autocapitalize="off" enterkeyhint="done"></form></div>
    <button class="danger" id="delBtn">Delete sticker</button>`;
  $('detailBack').addEventListener('click', home);
  $('favBtn').addEventListener('click', () => { s.favorite = !s.favorite; update(); });
  $('tagForm').addEventListener('submit', (e) => { e.preventDefault(); const t = $('newTag').value.trim().toLowerCase().slice(0, 32); if (t && !s.tags.includes(t) && s.tags.length < 20) { s.tags.push(t); update(); $('newTag').focus(); } });
  $('detailBody').querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => { s.tags = s.tags.filter((t) => t !== b.dataset.rm); update(); }));
  const file = fileOf(s);
  $('shareBtn').addEventListener('click', async () => { if (await share([file]) === 'blocked') toast(`This browser can't share files. Use ${isApple ? 'Save to Photos' : 'Save file'}.`); });
  $('fileBtn').addEventListener('click', () => keepFiles([file]));
  $('copyBtn').addEventListener('click', async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': s.blob })]); toast('Copied. Paste it in a chat.'); } catch { toast("This browser won't copy pictures. Try saving it instead."); }
  });
  $('delBtn').addEventListener('click', () => sheet('Delete this sticker?', "<p>It's only stored on this device, so there's no getting it back.</p>", [['Keep it'], ['Delete', () => { vault.remove(s.id).catch(() => {}); stickers = stickers.filter((x) => x !== s); forget(s.id); home(); toast('Deleted'); }, true]]));
}

/* ---------------- start ---------------- */
const back = new URLSearchParams(location.search);
history.replaceState(null, '', location.pathname + location.hash);
[stickers, waiting] = await Promise.all([vault.stickers().catch(() => []), vault.pending().catch(() => [])]);
renderVault();
if (back.get('paid')) await backFromPayfast(back.get('paid'));
else { if (back.has('cancelled')) toast('Payment cancelled. Nothing was charged.'); await refresh(); }
renderInstall();
document.addEventListener('visibilitychange', () => { if (!document.hidden && !job && !saving && me) refresh(); }); // midnight may have passed, or a payment landed
if (!me?.demo && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
