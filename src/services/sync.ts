import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as ImageManipulator from 'expo-image-manipulator';
import { getAllReceiptsAsJson, getAllReceiptsAsCsv, getReceiptsWithImages, clearAllReceiptImages, getAllReceipts, updateReceipt } from './database';
import { getSettings } from './ocr';

export type ExportFormat = 'json' | 'csv';

// Export receipts as file and open share sheet
export async function exportReceiptsToFile(format: ExportFormat = 'json'): Promise<void> {
  const content = format === 'csv'
    ? await getAllReceiptsAsCsv()
    : await getAllReceiptsAsJson();

  const ext = format === 'csv' ? 'csv' : 'json';
  const fileName = `receipts_${new Date().toISOString().split('T')[0]}.${ext}`;
  const fileUri = FileSystem.documentDirectory + fileName;

  await FileSystem.writeAsStringAsync(fileUri, content, {
    encoding: FileSystem.EncodingType.UTF8,
  });

  const canShare = await Sharing.isAvailableAsync();
  if (!canShare) {
    throw new Error('Sharing is not available on this device');
  }

  await Sharing.shareAsync(fileUri, {
    mimeType: format === 'csv' ? 'text/csv' : 'application/json',
    dialogTitle: `Export Receipts (${format.toUpperCase()})`,
  });
}

// Export all receipt images to a user-chosen folder via StorageAccessFramework
export async function exportReceiptImages(
  onProgress: (current: number, total: number) => void
): Promise<{ exported: number; skipped: number }> {
  const receipts = await getReceiptsWithImages();
  if (receipts.length === 0) return { exported: 0, skipped: 0 };

  const saf = FileSystem.StorageAccessFramework;
  const perm = await saf.requestDirectoryPermissionsAsync();
  if (!perm.granted) throw new Error('Storage permission denied');

  const dirUri = perm.directoryUri;
  let exported = 0;
  let skipped = 0;

  for (let i = 0; i < receipts.length; i++) {
    const { imageUri, merchantName, date } = receipts[i];
    onProgress(i + 1, receipts.length);
    try {
      // Attempt to read directly — works for both file:// and content:// URIs.
      // Skipping getInfoAsync as it may return exists:false for content:// URIs.
      const base64 = await FileSystem.readAsStringAsync(imageUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const rawExt = imageUri.split('?')[0].split('.').pop()?.toLowerCase() ?? 'jpg';
      const ext = ['jpg', 'jpeg', 'png'].includes(rawExt) ? rawExt : 'jpg';
      const mimeType = ext === 'png' ? 'image/png' : 'image/jpeg';
      const safeName = merchantName.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 24);
      const fileName = `receipt_${String(i + 1).padStart(3, '0')}_${safeName}_${date}.${ext}`;
      const destUri = await saf.createFileAsync(dirUri, fileName, mimeType);
      await saf.writeAsStringAsync(destUri, base64, { encoding: FileSystem.EncodingType.Base64 });
      exported++;
    } catch {
      skipped++;
    }
  }

  return { exported, skipped };
}

// Delete all local receipt image files and clear their URIs from the database
export async function deleteLocalReceiptImages(): Promise<number> {
  const receipts = await getReceiptsWithImages();
  let deleted = 0;
  for (const { imageUri } of receipts) {
    try {
      const info = await FileSystem.getInfoAsync(imageUri);
      if (info.exists) await FileSystem.deleteAsync(imageUri, { idempotent: true });
      deleted++;
    } catch { /* ignore individual failures */ }
  }
  await clearAllReceiptImages();
  return deleted;
}

// Compress images / encode PDFs and store as data URIs in cloudinaryUrl
export async function uploadPendingImages(): Promise<{ uploaded: number; failed: number }> {
  const receipts = await getAllReceipts();
  const pending = receipts.filter(r => r.imageUri && !r.cloudinaryUrl);
  let uploaded = 0;
  let failed = 0;
  for (const r of pending) {
    try {
      if (r.imageUri.endsWith('.pdf')) {
        // Read PDF as base64 and store as data URI
        const base64 = await FileSystem.readAsStringAsync(r.imageUri, {
          encoding: FileSystem.EncodingType.Base64,
        });
        await updateReceipt(r.id, { cloudinaryUrl: `data:application/pdf;base64,${base64}` });
      } else {
        // Compress image and store as data URI
        const result = await ImageManipulator.manipulateAsync(
          r.imageUri,
          [{ resize: { width: 800 } }],
          { compress: 0.65, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );
        if (result.base64) {
          await updateReceipt(r.id, { cloudinaryUrl: `data:image/jpeg;base64,${result.base64}` });
        }
      }
      uploaded++;
    } catch {
      failed++;
    }
  }
  return { uploaded, failed };
}

// Send receipts to the configured host
export async function syncReceiptsToHost(): Promise<{ success: boolean; message: string }> {
  const settings = await getSettings();
  if (!settings.hostUrl) {
    return { success: false, message: 'Host URL not configured. Please set it in Settings.' };
  }

  // Upload any pending images to imgbb before syncing (best-effort, non-blocking failures)
  await uploadPendingImages().catch(() => {});

  const url = settings.hostUrl.replace(/\/$/, '') + '/api/receipts/sync';
  // forSync=true: includes trips, localPeriods arrays and replaces imageUri with cloudinaryUrl
  const jsonData = await getAllReceiptsAsJson(true);

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Version': '1.0.61',
      },
      body: jsonData,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { success: false, message: `Network error: ${message}` };
  }

  if (!response.ok) {
    return { success: false, message: `Server returned ${response.status}: ${response.statusText}` };
  }

  const result = await response.json().catch(() => ({}));
  return {
    success: true,
    message: result.message || `Successfully synced to host.`,
  };
}
