/**
 * The sticker spotter: knows what TikTok's comment section looks like, and nothing else.
 * Give it frames of a TikTok screen in light mode; it finds every sticker, whether it plays in the
 * comment list or was tapped open. If TikTok changes its layout, this is the file to change (see README.md).
 *
 * frame = { W, H, d: RGBA of every 4th pixel, gw, gh, t: seconds, luma(x, y, w, h): full-size brightness }
 */
export const STEP = 4;

// Every sticker-shaped thing on TikTok's white panel, as boxes in screen pixels.
export function findStickers({ d, gw: w, gh: h, W, H }) {
  if (w <= 24 || h <= w) return { why: 'wide', boxes: [] };
  const ink = new Uint8Array(w * h); // 1 = not white
  for (let i = 0; i < ink.length; i++) ink[i] = Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) > 235 ? 0 : 1;
  // 1. the panel: the tallest band of rows with a white left margin and a mostly white right one (the scroll bar lives there)
  const m = Math.max(1, Math.round(w * 0.02));
  let top = 0, bottom = 0, start = -1;
  for (let y = 0; y <= h; y++) {
    let left = 0, right = 0;
    if (y < h) for (let x = 0; x < m; x++) { left += ink[y * w + x]; right += ink[y * w + w - 1 - x]; }
    if (y < h && left === 0 && right <= m / 2) { if (start < 0) start = y; }
    else if (start >= 0) { if (y - start > bottom - top) { top = start; bottom = y; } start = -1; }
  }
  if (bottom - top < h * 0.15) return { why: 'nopanel', boxes: [] };
  // 2. connected blobs of colour on it, kept when they are sticker-sized
  const boxes = [], todo = new Int32Array(ink.length); let small = false;
  for (let s = top * w; s < bottom * w; s++) if (ink[s] === 1) {
    let n = 0, x0 = w, x1 = 0, y0 = h, y1 = 0, area = 0; todo[n++] = s; ink[s] = 2;
    while (n) {
      const q = todo[--n], x = q % w, y = (q - x) / w; area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && ink[q - 1] === 1) { ink[q - 1] = 2; todo[n++] = q - 1; }
      if (x < w - 1 && ink[q + 1] === 1) { ink[q + 1] = 2; todo[n++] = q + 1; }
      if (y > top && ink[q - w] === 1) { ink[q - w] = 2; todo[n++] = q - w; }
      if (y < bottom - 1 && ink[q + w] === 1) { ink[q + w] = 2; todo[n++] = q + w; }
    }
    const b = { x: x0 * STEP, y: y0 * STEP, w: (x1 - x0 + 1) * STEP, h: (y1 - y0 + 1) * STEP };
    const long = Math.max(b.w, b.h) / W, short = Math.min(b.w, b.h) / W;
    if (short < 0.12 || long > 0.62 || area < (x1 - x0 + 1) * (y1 - y0 + 1) * 0.35) continue;
    if (long < 0.25) { small = true; continue; }                                     // too small, or half scrolled away (whole ones are 27% on a Pro Max, 32% on a Mini)
    if (y1 >= bottom - 2 && bottom < h - 2) { small = true; continue; }              // cut off by the comment bar
    b.opened = long >= 0.38 && Math.abs(b.x + b.w / 2 - W / 2) <= W * 0.05;          // tapped open: big and centred
    if (!b.opened && long > 0.36) continue;
    boxes.push(b);
  }
  return { why: boxes.length ? '' : small ? 'partial' : 'nosticker', boxes };
}

const near = (a, b, px) => Math.abs(a.x - b.x) <= px && Math.abs(a.y - b.y) <= px && Math.abs(a.x + a.w - b.x - b.w) <= px && Math.abs(a.y + a.h - b.y - b.h) <= px;
const apart = (a, b) => { let n = 0; for (let i = 0; i < 256; i++) n += Math.abs(a[i] - b[i]); return n / 256; };   // how different overall
const moved = (a, b) => { for (let i = 0; i < 256; i++) if (Math.abs(a[i] - b[i]) >= 10) return true; return false; }; // did any patch change (a blink does; compression shimmer stays under 9)

// Average brightness of 16 x 16 patches: enough to tell whether two pictures are the same.
function thumbOf(f, b) {
  const l = f.luma(b.x, b.y, b.w, b.h), o = new Float32Array(256), cw = Math.floor(b.w / 16), ch = Math.floor(b.h / 16);
  for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
    let s = 0, n = 0;
    for (let y = j * ch; y < (j + 1) * ch; y += 3) for (let x = i * cw; x < (i + 1) * cw; x += 3) { s += l[y * b.w + x]; n++; }
    o[j * 16 + i] = s / n;
  }
  return o;
}

// Exact edges (the grid is 4 px coarse). Also says whether the sticker is sliced by the edge of the list: whole ones have rounded, white corners.
function trueEdges(f, b) {
  const p = STEP, x = Math.max(0, b.x - p), y = Math.max(0, b.y - p), w = Math.min(f.W - x, b.w + p * 2), h = Math.min(f.H - y, b.h + p * 2), l = f.luma(x, y, w, h);
  const col = (i) => { let n = 0; for (let j = 0; j < h; j++) n += l[j * w + i] < 240; return n > h * 0.4; };
  const row = (j) => { if (l[j * w] < 232) return false; let n = 0; /* ink left of the sticker too: that's the divider line */ for (let i = 0; i < w; i++) n += l[j * w + i] < 240; return n > w * 0.4; };
  let x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1;
  while (x0 < p * 2 && !col(x0)) x0++; while (x1 > w - 1 - p * 2 && !col(x1)) x1--;
  while (y0 < p * 2 && !row(y0)) y0++; while (y1 > h - 1 - p * 2 && !row(y1)) y1--;
  // sharp corner = as dark as the picture 10 px further along (pale pictures can't tell, so they pass)
  const at = (i, j) => l[j * w + i], sharp = (cx, dx, cy) => { const pic = at(cx + dx * 10, cy); return pic < 215 && at(cx, cy) < pic + (255 - pic) * 0.2; };
  // the hairline above the comment bar, right where the sticker ends
  const y2 = Math.max(0, y + y1 - 12), n2 = Math.min(f.H - y2, 28), side = f.luma(4, y2, 16, n2); let line = 255;
  for (let j = 0; j < n2; j++) { let t = 0; for (let i = 0; i < 16; i++) t += side[j * 16 + i]; line = Math.min(line, t / 16); }
  return { line, box: { x: x + x0, y: y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }, cut: line < 249 || [y0, y1].some((cy) => sharp(x0, 1, cy) && sharp(x1, -1, cy)) };
}

// The shortest stretch that repeats, so a looping sticker is saved as one clean loop.
function loopLength(frames, end) {
  const n = Math.floor((end - frames[0].at) / 0.1), at = [];
  for (let i = 0, k = 0; i < n; i++) { while (k + 1 < frames.length && frames[k + 1].at <= frames[0].at + i * 0.1 + 0.02) k++; at.push(frames[k].thumb); }
  if (n < 10) return null;
  const gap = []; let sum = 0;
  for (let lag = 1; lag <= n - 5; lag++) { let s = 0; for (let i = 0; i + lag < n; i++) s += apart(at[i], at[i + lag]); gap[lag] = s / (n - lag); sum += gap[lag]; }
  const usual = sum / (n - 5);
  for (let lag = 4; lag <= n - 5; lag++) if (gap[lag] < usual * 0.35 && gap[lag] <= gap[lag - 1] && !(gap[lag + 1] < gap[lag])) return lag * 0.1;
  return null;
}

// Follows stickers over time. onCatch(c) gets { box, opened, frames: [{ at, ms, thumb, shot }], start, end, moving };
// onDrop(c) takes one back when a better take of the same sticker turns up. shoot(f, box) makes the picture to keep.
export function stickerWatcher({ shoot, onCatch, onDrop }) {
  let tracks = []; const kept = []; let lastT = null;
  const follow = (f, b) => { const e = trueEdges(f, b); return { seen: b, box: e.box, cut: e.cut && !b.opened, opened: b.opened, born: f.t, last: f.t, frames: [{ at: f.t, thumb: thumbOf(f, e.box), shot: shoot(f, e.box) }] }; };
  const grow = (k, f) => {
    k.last = f.t;
    if (f.t - k.born > 10 || k.frames.length >= 100) return;
    const thumb = thumbOf(f, k.box);
    if (moved(thumb, k.frames[k.frames.length - 1].thumb)) k.frames.push({ at: f.t, thumb, shot: shoot(f, k.box) });
  };
  const same = (a, b) => {
    if (Math.abs(a.box.w / a.box.h - b.box.w / b.box.h) > 0.08) return false;
    return a.frames.some((p) => b.frames.some((q) => apart(p.thumb, q.thumb) < 14));
  };
  const finish = (k) => { settle(k); if (k.next) settle(k.next); };
  const settle = (k) => {
    // Tapped open counts at once. In the list it has to stay put for a moment, or every scroll would fill the vault.
    if (k.cut || k.last - k.born < (k.opened ? 0.1 : 0.8) - 0.001) return;
    const end = Math.min(k.last + 0.1, k.born + 10); let frames = k.frames;
    // One or two changes, or only right at the start (a squashed video sharpening up), isn't movement: keep the picture that stayed longest.
    if (frames.length < 3 || (end - k.born >= 1 && frames.filter((x) => x.at - k.born >= 0.4).length < 2)) {
      const stay = frames.map((x, i) => (frames[i + 1] || { at: end }).at - x.at);
      frames = [frames[stay.indexOf(Math.max(...stay))]];
    }
    const c = { box: k.box, opened: k.opened, start: k.born, end };
    const loop = frames.length > 2 ? loopLength(frames, end) : null;
    if (loop) { frames = frames.filter((x) => x.at < k.born + loop - 0.05); c.end = k.born + loop; }
    c.loop = !!loop; c.moving = frames.length > 1;
    c.frames = frames.map((x, i) => ({ ...x, ms: Math.max(50, ((frames[i + 1] || { at: c.end }).at - x.at) * 1000) }));
    const twin = kept.findIndex((o) => same(o, c));
    if (twin >= 0) {
      const o = kept[twin], better = c.moving !== o.moving ? c.moving : c.loop !== o.loop ? c.loop : c.opened !== o.opened ? c.opened : c.end - c.start > (o.end - o.start) * 1.5;
      if (!better) return;
      onDrop(o); kept.splice(twin, 1);
    }
    kept.push(c); onCatch(c);
  };
  return {
    get busy() { return tracks.some((k) => k.last - k.born >= 0.1); },
    get count() { return kept.length + tracks.filter((k) => !k.cut && k.last - k.born >= (k.opened ? 0.1 : 0.8)).length; },
    feed(f, boxes) {
      // A quiet gap means nothing on screen changed, so what we saw was still sitting there.
      // Unless it turns up higher now: then a panel was sliding in and we only missed frames.
      if (lastT !== null && f.t - lastT >= 0.3) for (const k of tracks) if (!boxes.some((b) => b.opened && k.opened && b.y < k.seen.y - 12)) (k.next || k).last = f.t - 0.01;
      lastT = f.t;
      const left = boxes.slice(), stay = [];
      for (const k of tracks) {
        const i = left.findIndex((b) => near(b, k.seen, 8));
        if (i >= 0) {
          const [b] = left.splice(i, 1);
          // A little off is jitter. The same bit off three times running means it has only now come to rest,
          // so what counts is the track that started there (`next`).
          if (near(b, k.seen, 4)) { k.next = null; grow(k, f); }
          else if (k.next && near(b, k.next.seen, 3)) {
            grow(k.next, f); k.last = f.t;
            if (++k.off >= 3) { const next = k.next; k.next = null; finish(k); stay.push(next); continue; }
          } else { k.next = follow(f, b); k.off = 1; k.last = f.t; }
          stay.push(k);
        } else if (left.some((b) => Math.abs(b.x - k.seen.x) <= 8 && Math.abs(b.w - k.seen.w) <= 8) || f.t - k.last > 0.5) finish(k); // it scrolled, or it's gone
        else stay.push(k); // blinked: give it a moment
      }
      tracks = stay;
      for (const b of left) tracks.push(follow(f, b));
    },
    end() { tracks.forEach(finish); tracks = []; },
  };
}
