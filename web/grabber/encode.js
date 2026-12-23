/** Turns captured frames into files: animated PNG (sharp, plays inside STYX) and GIF (what chat apps accept). */
import { GIFEncoder, applyPalette, quantize } from '../vendor/gifenc.js';

export const ctxOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c.getContext('2d', { willReadFrequently: true }); };
export const pngOf = (ctx) => new Promise((ok, no) => ctx.canvas.toBlob((b) => (b ? ok(b) : no(new Error('Out of memory'))), 'image/png'));

const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });

/** Animated PNG from same-sized PNG frames [{ blob, ms }], so a moving sticker plays in a plain <img>. */
export async function animatedPng(frames) {
  const chunk = (type, data) => {
    const o = new Uint8Array(12 + data.length), v = new DataView(o.buffer);
    v.setUint32(0, data.length); for (let i = 0; i < 4; i++) o[4 + i] = type.charCodeAt(i); o.set(data, 8);
    let c = 0xFFFFFFFF; for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ o[i]) & 255] ^ (c >>> 8);
    v.setUint32(8 + data.length, (c ^ 0xFFFFFFFF) >>> 0); return o;
  };
  const u32 = (...n) => { const o = new Uint8Array(n.length * 4), v = new DataView(o.buffer); n.forEach((x, i) => v.setUint32(i * 4, x)); return o; };
  const out = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)]; let seq = 0;
  for (let i = 0; i < frames.length; i++) {
    const b = new Uint8Array(await frames[i].blob.arrayBuffer()), v = new DataView(b.buffer); let head; const body = [];
    for (let p = 8; p < b.length;) { const n = v.getUint32(p), t = String.fromCharCode(...b.subarray(p + 4, p + 8)), data = b.subarray(p + 8, p + 8 + n); if (t === 'IHDR') head = data; if (t === 'IDAT') body.push(data); p += 12 + n; }
    const hv = new DataView(head.buffer, head.byteOffset);
    if (!i) out.push(chunk('IHDR', head), chunk('acTL', u32(frames.length, 0)));
    const fc = new Uint8Array(26), fv = new DataView(fc.buffer);
    fc.set(u32(seq++, hv.getUint32(0), hv.getUint32(4), 0, 0)); fv.setUint16(20, Math.min(65535, Math.round(frames[i].ms))); fv.setUint16(22, 1000);
    out.push(chunk('fcTL', fc));
    for (const data of body) { if (!i) out.push(chunk('IDAT', data)); else { const f = new Uint8Array(4 + data.length); f.set(u32(seq++)); f.set(data, 4); out.push(chunk('fdAT', f)); } }
  }
  out.push(chunk('IEND', new Uint8Array(0)));
  return new Blob(out, { type: 'image/png' });
}

/** Looping GIF from the same frames. Lets the page breathe between frames so nothing freezes. */
export async function animatedGif(frames) {
  const gif = GIFEncoder();
  for (const f of frames) {
    const im = await createImageBitmap(f.blob), g = ctxOf(im.width, im.height);
    g.drawImage(im, 0, 0); im.close();
    const { data } = g.getImageData(0, 0, g.canvas.width, g.canvas.height), palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), g.canvas.width, g.canvas.height, { palette, delay: f.ms });
    await new Promise((r) => setTimeout(r));
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}
