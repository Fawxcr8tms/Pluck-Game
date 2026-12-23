import StyxNative from '../../modules/styx-native';

/** Finding stickers in TikTok screen recordings. iPhone builds only (see modules/styx-native). */
export const canScan = Boolean(StyxNative?.scanRecording);
export const canGoLive = Boolean(StyxNative?.showBroadcastPicker);

export const startLive = () => StyxNative?.showBroadcastPicker?.();

/** What the Live capture extension has caught and nobody has sorted yet. */
export const liveCaptures = () => StyxNative?.listBroadcastCaptures?.() ?? [];
export const removeLiveCapture = (id) => StyxNative?.removeBroadcastCapture?.(id);
export const onLiveCapture = (cb) => StyxNative?.addListener?.('onBroadcastCapture', cb);

/** Resolves to { reason, captures }. `onProgress` gets { progress: 0..1, found }. */
export async function scanRecording(uri, onProgress) {
  const sub = StyxNative.addListener('onScanProgress', onProgress);
  try {
    return await StyxNative.scanRecording(uri);
  } finally {
    sub.remove();
  }
}
export const stopScan = () => StyxNative?.stopScan?.();

let queue = Promise.resolve();

/**
 * A capture's frames -> one sticker file: { uri, animated }. One at a time: encoding is memory-hungry.
 * If a moving sticker won't fit WhatsApp's limit even after shrinking, you get it as a still one.
 */
export function buildSticker({ frames }) {
  const still = { uri: frames[0].uri, animated: false };
  if (frames.length < 2) return Promise.resolve(still);
  const job = queue.then(() => StyxNative.buildAnimatedSticker(frames.map((f) => f.uri), frames.map((f) => f.ms))).then(
    (uri) => ({ uri, animated: true }),
    () => still,
  );
  queue = job;
  return job;
}
