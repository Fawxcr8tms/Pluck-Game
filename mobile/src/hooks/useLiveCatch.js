import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { liveCaptures, onLiveCapture } from '../native/stickerCatcher';

/**
 * How many stickers Live capture (the screen broadcast in targets/broadcast) has caught that are still
 * waiting to be sorted on the Catch screen. Checked when STYX opens, comes back, or gets pinged.
 */
export function useLiveCatch() {
  const [waiting, setWaiting] = useState(0);
  const refresh = useCallback(() => setWaiting(liveCaptures().length), []);
  useFocusEffect(refresh);
  useEffect(() => {
    const app = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    const sub = onLiveCapture(refresh);
    return () => {
      app.remove();
      sub?.remove();
    };
  }, [refresh]);
  return waiting;
}
