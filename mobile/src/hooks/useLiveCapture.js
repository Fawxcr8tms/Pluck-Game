import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import PluckNative from '../../modules/pluck-native';

/**
 * Live capture: the "Pluck" screen broadcast (targets/broadcast) watches TikTok, cuts out every sticker
 * the user opens, and leaves the frames in a shared folder. This hook moves them into the vault:
 * one frame -> still sticker, several -> moving WebP. Runs when Pluck opens, comes back to the
 * foreground, or the extension pings it.
 */
export function useLiveCapture(addLocal) {
  const busy = useRef(false);
  const [importing, setImporting] = useState(0);
  const [lastBatch, setLastBatch] = useState(null); // { count, at } for the "just plucked N" toast

  const drain = useCallback(async () => {
    if (!PluckNative?.listBroadcastCaptures || busy.current) return;
    busy.current = true;
    let added = 0;
    try {
      // Loop: more can arrive while we're busy encoding.
      for (let captures = PluckNative.listBroadcastCaptures(); captures.length; captures = PluckNative.listBroadcastCaptures()) {
        setImporting(captures.length);
        for (const c of captures) {
          try {
            if (c.frames.length) {
              let uri = c.frames[0].uri;
              let animated = false;
              if (c.frames.length > 1) {
                try {
                  uri = await PluckNative.buildAnimatedSticker(c.frames.map((f) => f.uri), c.frames.map((f) => f.ms));
                  animated = true;
                } catch {
                  // Too big even after shrinking: keep the first frame as a still sticker rather than lose it.
                }
              }
              await addLocal({ uri, animated, sourcePlatform: c.source || 'tiktok' });
              added++;
            }
          } finally {
            PluckNative.removeBroadcastCapture(c.id);
          }
        }
      }
    } finally {
      busy.current = false;
      setImporting(0);
      if (added) setLastBatch({ count: added, at: Date.now() });
    }
  }, [addLocal]);

  useEffect(() => {
    if (!PluckNative?.listBroadcastCaptures) return;
    drain();
    const app = AppState.addEventListener('change', (s) => s === 'active' && drain());
    const sub = PluckNative.addListener?.('onBroadcastCapture', drain);
    return () => {
      app.remove();
      sub?.remove();
    };
  }, [drain]);

  const start = useCallback(() => PluckNative?.showBroadcastPicker?.(), []);

  return { available: Boolean(PluckNative?.showBroadcastPicker), start, importing, lastBatch };
}
