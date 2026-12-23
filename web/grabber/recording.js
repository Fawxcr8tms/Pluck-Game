/**
 * Plays a screen recording and hands every frame worth looking at to the spotter.
 * Everything happens in this browser: the video is never uploaded. Knows nothing about credits or screens.
 *
 *   const job = grabStickers(file, videoElement, { onProgress(fraction, count), onCatch(c), onDrop(c), onBlocked() });
 *   job.stop()    finish early, keep what was found
 *   job.cancel()  throw it all away
 *   await job.done  →  { catches: [{ moving, blob, frames: [{ blob, ms }] }], problem } or null when cancelled
 *
 * problem (only when nothing was caught): picture | unreadable | wide | brief | nosticker | nopanel
 */
import { animatedPng, ctxOf, pngOf } from './encode.js';
import { STEP, findStickers, stickerWatcher } from './spotter.js';

export function grabStickers(file, video, { onProgress = () => {}, onCatch = () => {}, onDrop = () => {}, onBlocked = () => {} } = {}) {
  const me = { stop: false, old: false, quit: null };
  return {
    stop() { me.stop = true; me.quit?.(); },
    cancel() { me.stop = me.old = true; me.quit?.(); },
    done: run(file, video, me, { onProgress, onCatch, onDrop, onBlocked }),
  };
}

async function run(file, video, me, { onProgress, onCatch, onDrop, onBlocked }) {
  const url = URL.createObjectURL(file), catches = [], nothing = (problem) => ({ catches: [], problem });
  const close = () => { if (video.src === url) { video.removeAttribute('src'); video.load(); } URL.revokeObjectURL(url); };
  video.src = url; video.load();
  const opened = await new Promise((r) => { video.onloadeddata = () => r(true); video.onerror = () => r(false); setTimeout(() => r(false), 20000); });
  if (me.old) { close(); return null; }
  if (!opened || !video.videoWidth || !isFinite(video.duration)) { close(); return nothing(/^image\//.test(file.type) ? 'picture' : 'unreadable'); }

  // Shrunken copies (sent through a chat app, say) are measured as if they were iPhone-sized.
  const k = video.videoWidth < 900 && video.videoHeight > video.videoWidth ? 1170 / video.videoWidth : 1;
  const W = Math.round(video.videoWidth * k), H = Math.round(video.videoHeight * k), gw = Math.floor(W / STEP), gh = Math.floor(H / STEP);
  const screen = ctxOf(W, H), grid = ctxOf(gw, gh), why = {}, work = []; grid.imageSmoothingEnabled = false;
  const luma = (x, y, w, h) => { const p = screen.getImageData(x, y, w, h).data, o = new Uint8Array(w * h); for (let i = 0; i < o.length; i++) o[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2]; return o; };
  const watcher = stickerWatcher({
    shoot: (f, b) => { const z = Math.min(1, 400 / Math.max(b.w, b.h)), g = ctxOf(Math.round(b.w * z), Math.round(b.h * z)); g.imageSmoothingQuality = 'high'; g.drawImage(screen.canvas, b.x, b.y, b.w, b.h, 0, 0, g.canvas.width, g.canvas.height); return g; },
    onCatch: (c) => { catches.push(c); work.push((async () => {
      for (const f of c.frames) { f.blob = await pngOf(f.shot); f.shot = null; }
      c.blob = c.moving ? await animatedPng(c.frames) : c.frames[0].blob;
      if (!me.old && !c.dropped) onCatch(c);
    })()); },
    onDrop: (c) => { c.dropped = true; catches.splice(catches.indexOf(c), 1); onDrop(c); },
  });

  const total = video.duration; let last = 0, busy = false;
  const check = (t) => {
    last = t; screen.drawImage(video, 0, 0, W, H); grid.drawImage(screen.canvas, 0, 0, gw, gh);
    const f = { W, H, gw, gh, t, luma, d: grid.getImageData(0, 0, gw, gh).data }, r = findStickers(f);
    why[r.why || 'partial'] = (why[r.why || 'partial'] || 0) + 1; // if nothing gets caught, a sticker that was seen didn't stay long enough
    watcher.feed(f, r.boxes);
    onProgress(t / total, watcher.count);
  };
  const seek = (t) => new Promise((go) => {
    const wait = setTimeout(go, 3000), ok = () => { clearTimeout(wait); go(); };
    video.onseeked = () => setTimeout(ok, 60);
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(ok);
    video.currentTime = t;
  });
  // No new picture for a while: either the screen was still, or the browser skipped some. Step back and look.
  const fill = async (to) => {
    const from = last, n = Math.min(10, Math.floor((to - from) / 0.1));
    if (to - from <= 0.25) return;
    video.pause();
    for (let i = 1; i < n && !me.stop; i++) { const t = from + (to - from) * i / n; await seek(t); if (!me.stop) check(t); }
    if (!me.stop) await seek(to);
  };
  await new Promise((end) => {
    const next = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback((_, m) => onFrame(m.mediaTime)) : requestAnimationFrame(() => onFrame(video.currentTime)));
    const play = () => video.play().catch(() => { if (!me.stop) { onBlocked(); video.controls = true; } });
    const resume = () => { if (busy || me.stop) return; if (document.hidden) video.pause(); else play(); };
    const quit = () => { document.removeEventListener('visibilitychange', resume); if (video.src === url) { video.onended = video.onseeked = null; video.controls = false; video.pause(); } end(); };
    const onFrame = async (t) => {
      if (me.stop) return quit();
      if (busy) return;
      if (t - last > 0.25) {
        busy = true; await fill(t); if (me.stop) return quit();
        check(t); busy = false;
        if (total - t < 0.05) return quit();
        next(); return play();
      }
      if (t - last >= (watcher.busy ? 0.1 : 0.03) - 0.001) check(t); // often while hunting, 10 a second while catching
      next();
    };
    video.onended = async () => { if (busy) return; busy = true; await fill(total); quit(); };
    me.quit = () => { if (!busy) quit(); };
    if (me.stop) return quit();
    document.addEventListener('visibilitychange', resume);
    check(0); next(); play();
  });
  if (me.old) { close(); return null; } // a newer recording took over
  watcher.end(); await Promise.all(work); close();
  if (me.old) return null;
  if (catches.length) return { catches, problem: '' };
  return nothing(why.wide ? 'wide' : why.partial ? 'brief' : why.nosticker ? 'nosticker' : 'nopanel');
}
