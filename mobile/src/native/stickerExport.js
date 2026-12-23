import StyxNative from '../../modules/styx-native';

export const WHATSAPP_LIMITS = { min: 3, max: 30 };
const PUBLISHER = 'STYX';

/** True in a real iPhone build; false in Expo Go, Android (not built yet) and web. */
export const nativeAvailable = Boolean(StyxNative);

export async function liftSubject(uri, x, y) {
  if (!StyxNative) throw new Error('native_missing');
  return StyxNative.liftSubject(uri, x, y);
}

/**
 * Stickers are grouped into WhatsApp packs of up to 30, oldest first, so a sticker always stays in
 * the same pack: "STYX 1", "STYX 2", ... Re-sending a pack with the same identifier updates it.
 * WhatsApp won't mix still and moving stickers, so moving ones get their own packs ("STYX Moving 1").
 */
export function buildPacks(stickers) {
  const usable = stickers.filter((s) => s.whatsappCompatible !== false).sort((a, b) => a.createdAt - b.createdAt);
  const packs = [];
  for (const animated of [false, true]) {
    const kind = usable.filter((s) => Boolean(s.animated) === animated);
    for (let i = 0, n = 1; i < kind.length; i += WHATSAPP_LIMITS.max, n++) {
      packs.push({
        identifier: animated ? `styx-moving-${n}` : `styx-${n}`,
        name: animated ? `STYX Moving ${n}` : `STYX ${n}`,
        animated,
        stickers: kind.slice(i, i + WHATSAPP_LIMITS.max),
      });
    }
  }
  return packs;
}

export function packFor(stickers, stickerId) {
  const packs = buildPacks(stickers);
  return packs.find((p) => p.stickers.some((s) => s.id === stickerId)) ?? packs[packs.length - 1] ?? null;
}

/** The pack that new stickers of this kind land in, and how many more it needs before WhatsApp will take it. */
export function currentPack(stickers, animated = false) {
  const packs = buildPacks(stickers).filter((p) => p.animated === animated);
  const empty = animated
    ? { identifier: 'styx-moving-1', name: 'STYX Moving 1', animated, stickers: [] }
    : { identifier: 'styx-1', name: 'STYX 1', animated, stickers: [] };
  const pack = packs[packs.length - 1] ?? empty;
  return { ...pack, missing: Math.max(0, WHATSAPP_LIMITS.min - pack.stickers.length) };
}

/** Hands the pack to WhatsApp. WhatsApp opens and asks the user to confirm "Add to WhatsApp". */
export async function sendPackToWhatsApp(pack, ensureLocalFile) {
  if (!StyxNative) throw new Error('native_missing');
  if (pack.stickers.length < WHATSAPP_LIMITS.min) throw new Error('too_few');
  const uris = await Promise.all(pack.stickers.map(ensureLocalFile));
  return StyxNative.sendToWhatsApp(pack.identifier, pack.name, PUBLISHER, uris, Boolean(pack.animated));
}

export function whatsappErrorMessage(e, pack) {
  if (e.message === 'too_few') {
    const n = WHATSAPP_LIMITS.min - (pack?.stickers.length ?? 0);
    return `WhatsApp only takes packs of ${WHATSAPP_LIMITS.min}+. STYX ${n} more sticker${n === 1 ? '' : 's'} and it'll unlock.`;
  }
  if (e.message === 'native_missing') return 'This needs the installed STYX app (not Expo Go). See docs/IPHONE_SETUP.md.';
  return e.message;
}
