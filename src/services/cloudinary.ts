import { getSettings } from './ocr';

export async function uploadToCloudinary(imageUri: string): Promise<string> {
  const settings = await getSettings();
  if (!settings.cloudinaryCloudName || !settings.cloudinaryUploadPreset) {
    throw new Error('NO_CLOUDINARY_CONFIG');
  }

  // React Native requires { uri, type, name } in FormData — not base64 strings
  const body = new FormData();
  body.append('file', { uri: imageUri, type: 'image/jpeg', name: 'receipt.jpg' } as unknown as Blob);
  body.append('upload_preset', settings.cloudinaryUploadPreset);

  const response = await fetch(
    `https://api.cloudinary.com/v1_1/${settings.cloudinaryCloudName}/image/upload`,
    { method: 'POST', body }
  );

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`Cloudinary upload failed ${response.status}: ${err}`);
  }

  const data = await response.json();
  return data.secure_url as string;
}
