/** Bundles the app into one HTML file with a pretend wallet, for showing around without a server: dist/demo.html */
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const web = new URL('../web/', import.meta.url), read = (f) => readFileSync(new URL(f, web), 'utf8'), b64 = (f) => readFileSync(new URL(f, web)).toString('base64');
// Also carries over stickers saved by the first version of the demo, which kept them somewhere else.
const DEMO = `import { localWallet } from './local-wallet.js'; import { vault } from './vault.js';
  export const wallet = localWallet({ demo: true });
  try {
    for (const s of JSON.parse(localStorage.getItem('styx-demo:v2')) ?? []) {
      const [, type, data] = /^data:([^;]+);base64,(.+)$/.exec(s.dataUrl ?? '') ?? []; if (!data) continue;
      await vault.put({ id: crypto.randomUUID(), moving: !!s.animated, gif: null, tags: s.tags ?? [], favorite: !!s.favorite, createdAt: s.createdAt, blob: new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type }) });
    }
    localStorage.removeItem('styx-demo:v2');
  } catch {}`;
// The preview page can't share or download by itself: its host does that, and on an iPhone opens the share menu.
const DELIVER = `const host = window.claude?.use('downloads').catch(() => null);
  export async function save(files) {
    const d = await host; if (!d) return 'blocked';
    for (const f of files) try { await d.save({ filename: f.name, data: f }); } catch (e) { return e.code === 'declined' ? 'cancelled' : 'blocked'; }
    return 'sent';
  }
  export const share = save;`;
const { outputFiles } = await build({
  entryPoints: [new URL('app.js', web).pathname], bundle: true, format: 'esm', target: 'es2022', write: false, legalComments: 'inline', charset: 'utf8',
  plugins: [{ name: 'demo', setup(b) {
    b.onResolve({ filter: /^\.\/wallet\.js$/ }, () => ({ path: 'demo-wallet', namespace: 'demo' }));
    b.onResolve({ filter: /^\.\/deliver\.js$/ }, () => ({ path: 'demo-deliver', namespace: 'demo' }));
    b.onLoad({ filter: /.*/, namespace: 'demo' }, ({ path }) => ({ contents: path === 'demo-wallet' ? DEMO : DELIVER, resolveDir: new URL('.', web).pathname }));
  } }],
});
const js = outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const css = read('styles.css').replace(/url\(\/(fonts\/[^)]+)\)/g, (_, f) => `url(data:font/woff2;base64,${b64(f)})`);
const html = read('index.html')
  .replace(/<title>.*<\/title>/, '<title>STYX playground</title>')
  .replace(/<link rel="(manifest|icon|apple-touch-icon)"[^>]*>\n/g, '')
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>\n${css}</style>`)
  .replace(/<script type="module"[^>]*><\/script>/, () => `<script type="module">\n${js}</script>`);
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/demo.html', import.meta.url), html);
console.log(`dist/demo.html: ${Math.round(html.length / 1024)} KB`);
