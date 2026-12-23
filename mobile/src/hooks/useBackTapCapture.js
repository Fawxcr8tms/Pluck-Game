import { useEffect } from 'react';
import { AppState } from 'react-native';
import StyxNative from '../../modules/styx-native';

/**
 * Back Tap: double-tap the back of the iPhone -> Shortcuts takes a screenshot -> "Cut Sticker with STYX"
 * hands it to the app. Here we pick it up and open the cut-out screen in instant mode.
 */
export function useBackTapCapture(navigationRef, navReady) {
  useEffect(() => {
    if (!StyxNative || !navReady) return;
    const check = () => {
      const uri = StyxNative.takePendingCapture();
      if (uri) navigationRef.navigate('Cutout', { uri, instant: true });
    };
    check();
    const app = AppState.addEventListener('change', (s) => s === 'active' && check());
    const sub = StyxNative.addListener?.('onPendingCapture', check);
    return () => {
      app.remove();
      sub?.remove();
    };
  }, [navigationRef, navReady]);
}
