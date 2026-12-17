import * as FileSystem from 'expo-file-system';
import { getSettings } from './ocr';

export async function uploadToImgbb(imageUri: string): Promise<string> {
  const settings = await getSettings();
  if (!settings.imgbbApiKey) {
    throw new Error('NO_IMGBB_API_KEY');
  }

  const base64 = await FileSystem.readAsStringAsync(imageUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  const body = new FormData();
  body.append('key', settings.imgbbApiKey);
  body.append('image', base64);

  const response = await fetch('https://api.imgbb.com/1/upload', {
    method: 'POST',
    body,
  });

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`ImgBB upload failed ${response.status}: ${err}`);
  }

  const data = await response.json();
  if (!data.success) {
    throw new Error(`ImgBB error: ${data.error?.message ?? 'Unknown error'}`);
  }

  return data.data.url as string;
}
