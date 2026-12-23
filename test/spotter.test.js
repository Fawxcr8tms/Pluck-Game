/** Feeds the real spotter a made-up TikTok recording (cartoon stickers) and checks it finds all three. Needs ffmpeg. */
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { findStickers, stickerWatcher } from '../web/grabber/spotter.js';

const skip = spawnSync('ffmpeg', ['-version']).error ? 'ffmpeg is not installed' : false, FPS = 30;

async function watch(name) {
  const file = fileURLToPath(new URL(name, import.meta.url));
  const [w0, h0] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file]).toString().trim().split('x').map(Number);
  const k = w0 < 900 ? 1170 / w0 : 1, W = Math.round(w0 * k), H = Math.round(h0 * k), gw = Math.floor(W / 4), gh = Math.floor(H / 4), size = W * H * 3; // small copies are read as iPhone-sized, like recording.js does
  const got = [], buf = Buffer.alloc(size); let last = -1, n = 0, i = 0;
  const watcher = stickerWatcher({ shoot: () => null, onCatch: (c) => got.push(c), onDrop: (c) => got.splice(got.indexOf(c), 1) });
  const frame = (t) => {
    if (t - last < (watcher.busy ? 0.1 : 0.03) - 0.001) return; last = t;
    const d = new Uint8Array(gw * gh * 4);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) { const q = (y * 4 * W + x * 4) * 3, z = (y * gw + x) * 4; d[z] = buf[q]; d[z + 1] = buf[q + 1]; d[z + 2] = buf[q + 2]; }
    const luma = (x, y, w, h) => { const o = new Uint8Array(w * h); for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) { const q = ((y + b) * W + x + a) * 3; o[b * w + a] = 0.299 * buf[q] + 0.587 * buf[q + 1] + 0.114 * buf[q + 2]; } return o; };
    const f = { W, H, gw, gh, d, t, luma }; watcher.feed(f, findStickers(f).boxes);
  };
  for await (const c of spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', `fps=${FPS}${k !== 1 ? `,scale=${W}:${H}` : ''}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout) {
    for (let o = 0; o < c.length;) { const m = Math.min(size - n, c.length - o); c.copy(buf, n, o, o + m); n += m; o += m; if (n === size) { n = 0; frame(i++ / FPS); } }
  }
  watcher.end(); return got.sort((a, b) => a.start - b.start);
}

for (const name of ['recording.mp4', 'recording-small.mp4']) {
  test(`finds all three stickers in ${name}`, { skip }, async () => {
    const got = await watch(name);
    assert.deepEqual(got.map((c) => [c.opened, c.moving, c.loop]), [[false, true, true], [false, false, false], [true, true, true]]);
    [360, 270, 540].forEach((w, i) => assert.ok(Math.abs(got[i].box.w - w) <= 4, `sticker ${i + 1} is ${got[i].box.w} wide, expected ${w}`));
  });
}
