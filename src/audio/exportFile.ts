import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { uint8ArrayToBase64 } from './androidBundle';

/**
 * Exports a rendered audio file (.mp3, .wav) or portable project (.dharmi)
 * using Android native Filesystem + Share sheet inside the Capacitor APK,
 * and standard browser download everywhere else.
 */
export async function exportBlobToDevice(blob: Blob, filename: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const arrayBuffer = await blob.arrayBuffer();
    const base64Data = uint8ArrayToBase64(new Uint8Array(arrayBuffer));

    // Persist a copy in Documents/Dharmi Audio Editor when permitted, and stage in Cache for Share sheet
    await Filesystem.writeFile({
      path: `Dharmi Audio Editor/${filename}`,
      data: base64Data,
      directory: Directory.Documents,
      recursive: true,
    }).catch(() => undefined);

    const cached = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
    });

    await Share.share({
      title: filename,
      text: `Exported from Dharmi Audio Editor: ${filename}`,
      url: cached.uri,
      dialogTitle: `Save or Share ${filename}`,
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}
