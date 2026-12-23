/** Gets sticker files out of STYX: into Photos, a chat, or the downloads folder. */
import { isApple } from './install.js';

const canShare = (files) => !!navigator.canShare?.({ files });

/** Opens the phone's share menu. 'sent' | 'cancelled' | 'blocked' */
export async function share(files) {
  if (!canShare(files)) return 'blocked';
  try { await navigator.share({ files }); return 'sent'; } catch (e) { return e.name === 'AbortError' ? 'cancelled' : 'blocked'; }
}

/** Keeps the files on the phone. iPhones only let a web page reach Photos through the share menu. 'saved' | 'sent' | 'cancelled' */
export async function save(files) {
  if (isApple) { const r = await share(files); if (r !== 'blocked') return r; }
  for (const f of files) {
    const a = document.createElement('a'), url = URL.createObjectURL(f); a.href = url; a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60000); await new Promise((r) => setTimeout(r, 300));
  }
  return 'saved';
}
