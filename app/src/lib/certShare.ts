import { Platform } from 'react-native';
import type { RefObject } from 'react';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
// The legacy entry point still has saveToLibraryAsync; the root export of expo-media-library is deprecated in SDK 58.
import * as MediaLibrary from 'expo-media-library/legacy';
import { APP_NAME } from './brand';

// 1080 x 1350 px (4:5), the size social apps like for feed posts.
const OUT = { format: 'png' as const, quality: 1, width: 1080, height: 1350 };

// Native: path of a PNG file in the cache. Web: a data: URL.
export async function renderCertificate(ref: RefObject<any>): Promise<string> {
  if (!ref.current) throw new Error('Certificate is not ready yet');
  return captureRef(ref, { ...OUT, result: Platform.OS === 'web' ? 'data-uri' : 'tmpfile' });
}

function webDownload(dataUri: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUri;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

const asFile = async (dataUri: string, filename: string) => new File([await (await fetch(dataUri)).blob()], filename, { type: 'image/png' });

// Opens the phone's share sheet, which lists WhatsApp, Instagram, Facebook, TikTok, X and the rest.
export async function shareCertificate(uri: string, caption: string, filename: string): Promise<'shared' | 'downloaded'> {
  if (Platform.OS === 'web') {
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    const file = await asFile(uri, filename);
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], text: caption, title: `My ${APP_NAME} certificate` });
        return 'shared';
      } catch (e) {
        if ((e as Error).name === 'AbortError') return 'shared';
      }
    }
    webDownload(uri, filename); // this browser cannot share files: save it so it can be posted by hand
    return 'downloaded';
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device');
  // The phone share sheet carries the image only, so put the caption on the clipboard: paste it into the post.
  try {
    await Clipboard.setStringAsync(caption);
  } catch {
    /* clipboard is a convenience only */
  }
  await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: caption });
  return 'shared';
}

// Saves the image to the Photos / Gallery on a phone, or downloads the file in a browser.
export async function downloadCertificate(uri: string, filename: string): Promise<void> {
  if (Platform.OS === 'web') return webDownload(uri, filename);
  try {
    const perm = await MediaLibrary.requestPermissionsAsync(true);
    if (!perm.granted) throw new Error('Allow photo access to save your certificate');
    await MediaLibrary.saveToLibraryAsync(uri);
  } catch (e) {
    if (e instanceof Error && /Allow photo access/.test(e.message)) throw e;
    // Expo Go on some phones cannot write to the gallery: fall back to the share sheet, which has "Save image".
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: 'Save image' });
      return;
    }
    throw new Error('Could not save the image. Use Share and choose "Save image" instead.');
  }
}
