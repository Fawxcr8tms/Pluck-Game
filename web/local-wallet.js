/** A make-believe wallet kept in this browser: one free grab a day. For the demo, and for a site with no database yet. */
import { PLANS } from './plans.js';

const KEY = 'styx-wallet', SAST = 2 * 3600e3, DAY = 24 * 3600e3;

export function localWallet({ demo = false } = {}) {
  let w = { credits: 0, unlimited: false, freeDay: -1, had: [] };
  try { w = { ...w, ...JSON.parse(localStorage.getItem(KEY)) }; } catch {}
  const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(w)); } catch {} };
  const today = () => Math.floor((Date.now() + SAST) / DAY);
  const me = () => ({ credits: w.credits, unlimited: w.unlimited, free: w.freeDay >= today() ? 0 : 1, resets_at: new Date((today() + 1) * DAY - SAST).toISOString(), payments: false, demo, code: null });
  return {
    me: async () => me(),
    async grab(stickers) {
      const fresh = stickers.filter((s) => !w.had.includes(s)), free = me().free;
      if (!w.unlimited) {
        if (fresh.length > free + w.credits) return { ok: false, reason: 'balance', ...me() };
        if (fresh.length && free) w.freeDay = today();
        w.credits -= Math.max(0, fresh.length - free);
      }
      w.had = [...w.had, ...fresh].slice(-200); keep();
      return { ok: true, ...me() };
    },
    checkout: async () => ({ error: 'payments_off' }),
    restore: async () => ({ error: 'unknown_code' }),
    pretendToPay(plan) { w.credits += PLANS[plan].credits; w.unlimited ||= PLANS[plan].unlimited; keep(); return me(); },
  };
}
