import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as ScreenCapture from 'expo-screen-capture';

// While `active` is true: screenshots and screen recordings are blocked (Android: FLAG_SECURE, iOS: secure layer),
// the app switcher preview is hidden, and any screenshot that still gets through is reported to `onShot`.
// On the web browsers do not allow any of this, so the watermark is the only protection there.
export function useScreenGuard(active: boolean, onShot: () => void) {
  useEffect(() => {
    if (!active || Platform.OS === 'web') return;
    let sub: { remove: () => void } | null = null;
    let cancelled = false;
    (async () => {
      try {
        await ScreenCapture.preventScreenCaptureAsync('contest');
        if (Platform.OS === 'ios') await ScreenCapture.enableAppSwitcherProtectionAsync(0.9);
        if (!cancelled) sub = ScreenCapture.addScreenshotListener(onShot);
      } catch {
        /* capture protection is best effort: keep playing */
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
      ScreenCapture.allowScreenCaptureAsync('contest').catch(() => {});
      if (Platform.OS === 'ios') ScreenCapture.disableAppSwitcherProtectionAsync().catch(() => {});
    };
  }, [active, onShot]);
}
