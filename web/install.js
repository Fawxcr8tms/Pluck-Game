/** "Add to Home Screen": Android can do it from a button, iPhones and iPads need to be shown where to tap. */
const KEY = 'styx-install-later';
let offer = null, changed = () => {};
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; changed(); });
addEventListener('appinstalled', () => { offer = null; changed(); });

const ua = navigator.userAgent;
export const isApple = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1); // iPads say they're Macs
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const inApp = /BytedanceWebview|musical_ly|TikTok|Instagram|FBAN|FBAV/i.test(ua); // these can't install anything
const later = () => { try { return Number(localStorage.getItem(KEY)) > Date.now(); } catch { return false; } };

export const install = {
  onChange(fn) { changed = fn; },
  /** null | 'prompt' (Android and desktop Chrome) | 'apple' | 'inapp' */
  get way() { return installed() || later() ? null : inApp ? 'inapp' : offer ? 'prompt' : isApple ? 'apple' : null; },
  async prompt() { const e = offer; offer = null; if (e) { await e.prompt(); await e.userChoice; } changed(); },
  later() { try { localStorage.setItem(KEY, String(Date.now() + 14 * 864e5)); } catch {} changed(); },
};
