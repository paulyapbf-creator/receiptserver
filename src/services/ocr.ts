import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseReceiptText, categorizeReceipt, todayIso } from '../utils/receiptParser';
import type { ParsedReceiptData } from '../types';

const SETTINGS_KEY = 'app_settings';

// Currencies where dots are thousand separators (no decimal places)
const DOT_THOUSAND_CURRENCIES = new Set(['VND', 'IDR', 'JPY', 'KRW', 'MMK']);

// Parse an amount string returned by the AI, handling dot-thousand formats (e.g. "170.000" for VND)
function parseAiAmount(raw: string | number, currency?: string): number {
  const s = String(raw).trim();
  // Multi-dot thousands: 17.067.200 → 17067200 (unambiguous regardless of currency)
  if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) {
    return parseFloat(s.replace(/\./g, '')) || 0;
  }
  // Single dot-group: 170.000 → 170000 only for dot-thousand currencies
  if (currency && DOT_THOUSAND_CURRENCIES.has(currency) && /^\d{1,3}\.\d{3}$/.test(s)) {
    return parseFloat(s.replace(/\./g, '')) || 0;
  }
  // Standard: strip commas then parse
  return parseFloat(s.replace(/,/g, '')) || 0;
}

export async function getSettings() {
  const raw = await AsyncStorage.getItem(SETTINGS_KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    // Backfill keys for existing installs
    if (!('geminiApiKey' in parsed)) parsed.geminiApiKey = '';
    if (!('ocrSpaceApiKey' in parsed)) parsed.ocrSpaceApiKey = 'K84881055288957';
    if (!('imgbbApiKey' in parsed)) parsed.imgbbApiKey = '';
    if (!parsed.imgbbApiKey) parsed.imgbbApiKey = 'ee929c9f30f2b7b21600fcb5df1f6b94';
    if (!parsed.ocrSpaceApiKey) parsed.ocrSpaceApiKey = 'K84881055288957';
    if (!parsed.googleVisionApiKey) parsed.googleVisionApiKey = 'AIzaSyAyn0jvAaZjp2TjiZ61_FwP2wzeLBH0utU';
    if (!parsed.claudeApiKey) parsed.claudeApiKey = 'CLAUDE_KEY_HERE';
    if (!parsed.geminiApiKey) parsed.geminiApiKey = 'AIzaSyAyn0jvAaZjp2TjiZ61_FwP2wzeLBH0utU';
    return parsed;
  }
  return { hostUrl: 'https://receiptserver-production.up.railway.app', googleVisionApiKey: 'AIzaSyAyn0jvAaZjp2TjiZ61_FwP2wzeLBH0utU', claudeApiKey: 'CLAUDE_KEY_HERE', geminiApiKey: 'AIzaSyAyn0jvAaZjp2TjiZ61_FwP2wzeLBH0utU', ocrSpaceApiKey: 'K84881055288957', selectedOcrProvider: 'google', imgbbApiKey: 'ee929c9f30f2b7b21600fcb5df1f6b94' };
}

export async function saveSettings(settings: { hostUrl: string; googleVisionApiKey: string; claudeApiKey: string; geminiApiKey: string; ocrSpaceApiKey: string; selectedOcrProvider: string; imgbbApiKey: string }) {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// Resize and compress image, return base64
export async function prepareImageForOcr(imageUri: string): Promise<string> {
  const result = await ImageManipulator.manipulateAsync(
    imageUri,
    [{ resize: { width: 1280 } }],
    {
      compress: 0.85,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    }
  );
  return result.base64 ?? '';
}

// Call Google Vision API — returns raw OCR text then parses it
export async function callGoogleVisionOcr(
  base64Image: string,
  apiKey: string
): Promise<{ ocrText: string; parsed: ParsedReceiptData }> {
  const response = await fetch(
    `https://vision.googleapis.com/v1/images:annotate?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        requests: [
          {
            image: { content: base64Image },
            features: [{ type: 'TEXT_DETECTION', maxResults: 1 }],
          },
        ],
      }),
    }
  );

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`Google Vision API error ${response.status}: ${err}`);
  }

  const data = await response.json();
  const ocrText: string = data?.responses?.[0]?.textAnnotations?.[0]?.description ?? '';

  if (!ocrText) throw new Error('NO_TEXT_DETECTED');

  const parsed = parseReceiptText(ocrText);
  return { ocrText, parsed };
}

const RECEIPT_PROMPT = `You are a receipt scanner. Analyze this receipt image and extract key information by reading the field LABELS on the receipt.

Return ONLY a valid JSON object — no explanation, no markdown, just the JSON:
{
  "date": "YYYY-MM-DD",
  "merchantName": "business name",
  "category": "Food & Beverages",
  "amount": 0.00,
  "currency": "MYR",
  "rawText": "full text from the receipt"
}

Rules:
- date: Find the field labelled "Date", "Tarikh", "Transaction Date", "Invoice Date", "Purchase Date", or similar. Use the value next to or below that label in YYYY-MM-DD format. Do NOT use expiry dates, membership dates, card expiry, or print dates. If no date label is found, use today's date.
- merchantName: the legal company or business name that issued the receipt. Rules:
  1. Look for the registered business name — it often contains suffixes like: Sdn Bhd, S/B, Bhd, Pte Ltd, Pte. Ltd., Ltd, Co, Inc, Corp, Enterprise, Trading, Holdings, Group, SDN BHD, (M) SDN BHD, Resources, Solutions, Services, Industries, Management
  2. It is usually the largest or most prominent text near the top, and may span 1–2 lines (e.g. "ABC Trading\nSdn Bhd" → "ABC Trading Sdn Bhd")
  3. If the receipt has a brand name AND a legal entity (e.g. "Grab\nMY Cab Sdn Bhd"), prefer the legal entity name
  4. Do NOT use the outlet address, branch name, cashier name, or tagline as the merchant name
  5. Brand overrides — always use these exact formats regardless of what else appears on the receipt:
     - If "Anthropic" appears → merchantName = "Anthropic " + the invoice/receipt number (e.g. "Anthropic INV-12345"). If no number found, use "Anthropic"
     - If "Railway" or "railway.app" appears → merchantName = "Railway " + the invoice/receipt number (e.g. "Railway INV-98765"). If no number found, use "Railway"
     - If "Grab" appears as the service/platform → merchantName = "Grab Receipt"
- category: classify the receipt into exactly one of these categories based on the merchant name and items:
    "Food & Beverages" — restaurants, cafes, food stalls, drinks
    "Hotel & Accommodation" — hotels, motels, hostels, lodging, room charges, receipts with arrival/departure/reservation/check-in/check-out/folio/room rate fields
    "Transport & Fuel" — taxi, grab, grab e-receipt, petrol, fuel, toll, parking, bus, train, flight, tire, tyre, battery, brake, wiper, engine oil, workshop, car service, mechanic, automotive, spare parts, car wash, windscreen
    "Groceries" — supermarkets, hypermarkets, convenience stores, grocery shops
    "Healthcare" — clinics, hospitals, pharmacies, dental, medical
    "Entertainment" — cinemas, events, concerts, games, sports, gym
    "Retail & Shopping" — clothing, electronics, gadgets, shoes, general retail
    "Utilities & Bills" — electricity, water, internet, phone bill, telco
    "Business & Services" — courier, printing, repair, bank, insurance, laundry
    "Other" — anything that does not fit the above
- amount: find the FINAL total the customer paid. Priority order:
  1. "Total Paid", "You Paid", "Charged To" — used in Grab, ride-hailing, and e-receipts
  2. "Grand Total", "Total Amount", "Amount Due", "Amount Payable", "Total Bill", "Net Amount Due" — English
  3. Malaysia/Indonesia: "Jumlah Bayar", "Jumlah Keseluruhan", "Amaun Bayar", "Total Bayar", "Total Pembayaran", "Total Harga"
  4. Vietnam: "Tổng Cộng", "Tổng Tiền", "Tổng Thanh Toán", "Thành Tiền", "Tiền Thanh Toán"
  5. Thailand: "ยอดรวม", "รวมทั้งสิ้น", "ยอดชำระ", "รวมเงิน", "จำนวนเงิน", "ยอดสุทธิ"
  6. Japan: "合計", "税込合計", "お支払い合計", "ご請求額", "お会計", "総額"
  7. China/HK/Singapore: "合计", "总计", "总金额", "应付金额", "實收金額", "結賬金額"
  8. Philippines: "Kabuuan", "Babayaran", "Total Amount Due"
  9. For hotel receipts: "Room Rate", "Room Charge", "Room Total"
  Use the value IMMEDIATELY AFTER the matching label. Do NOT use: Subtotal, Sub-total, individual item prices, tax alone, promo discount, or change given. Return as a plain decimal number with no currency symbol and no thousand separators (e.g. 12.50 not 12,50 or RM12.50).
- currency: the currency code (MYR, USD, SGD, THB, IDR, JPY, VND, MMK, KHR, PHP, CNY, HKD). Look for symbol next to total (RM=MYR, $=USD, ¥=JPY/CNY, ฿=THB, ₫=VND, K=MMK, ₭=KHR, ₱=PHP, HK$=HKD, S$=SGD). Default MYR.
- rawText: transcribe all visible text from the receipt verbatim.`;

// Call Claude API with receipt image — returns structured data directly
export async function callClaudeOcr(
  base64Image: string,
  apiKey: string
): Promise<{ ocrText: string; parsed: ParsedReceiptData }> {
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/jpeg',
                data: base64Image,
              },
            },
            {
              type: 'text',
              text: RECEIPT_PROMPT,
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`Claude API error ${response.status}: ${err}`);
  }

  const data = await response.json();
  const content: string = data?.content?.[0]?.text ?? '';

  if (!content) throw new Error('NO_TEXT_DETECTED');

  // Extract JSON from Claude's response
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const extracted = JSON.parse(jsonMatch[0]);
      const rawText = extracted.rawText || content;
      const parsed: ParsedReceiptData = {
        date:         extracted.date         || todayIso(),
        merchantName: extracted.merchantName || 'Unknown Merchant',
        description:  extracted.category     || categorizeReceipt(extracted.merchantName || '', rawText),
        currency:     extracted.currency     || 'MYR',
        amount:       parseAiAmount(extracted.amount, extracted.currency || 'MYR'),
      };
      return { ocrText: rawText, parsed };
    } catch {
      // JSON parse failed — fall through to text parser
    }
  }

  // Fallback: use regex-based parser on raw text
  const parsed = parseReceiptText(content);
  return { ocrText: content, parsed };
}

// Full pipeline: image URI → structured receipt fields
export async function performOcrOnImage(imageUri: string): Promise<{
  ocrText: string;
  parsed: ParsedReceiptData;
}> {
  const settings = await getSettings();
  const base64 = await prepareImageForOcr(imageUri);

  if (settings.selectedOcrProvider === 'google') {
    if (!settings.googleVisionApiKey) throw new Error('NO_GOOGLE_API_KEY');
    return callGoogleVisionOcr(base64, settings.googleVisionApiKey);
  }

  if (settings.selectedOcrProvider === 'gemini') {
    if (!settings.geminiApiKey) throw new Error('NO_GEMINI_API_KEY');
    return callGeminiOcr(base64, 'image/jpeg', settings.geminiApiKey);
  }

  if (settings.selectedOcrProvider === 'ocrspace') {
    if (!settings.ocrSpaceApiKey) throw new Error('NO_OCRSPACE_API_KEY');
    return callOcrSpaceOcr(base64, 'image/jpeg', settings.ocrSpaceApiKey);
  }

  if (!settings.claudeApiKey) throw new Error('NO_CLAUDE_API_KEY');
  return callClaudeOcr(base64, settings.claudeApiKey);
}

// ─── Google Gemini OCR (free tier — supports PDF + images) ───────────────────
// API key from https://aistudio.google.com/apikey  (different from Cloud Vision key)
// Free tier: 1 500 requests/day, 15 RPM, 1 M tokens/day

export async function callGeminiOcr(
  base64Data: string,
  mimeType: string,
  apiKey: string
): Promise<{ ocrText: string; parsed: ParsedReceiptData }> {
  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { inline_data: { mime_type: mimeType, data: base64Data } },
              { text: RECEIPT_PROMPT },
            ],
          },
        ],
        generationConfig: { temperature: 0, maxOutputTokens: 1024 },
      }),
    }
  );

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`Gemini API error ${response.status}: ${err}`);
  }

  const data = await response.json();
  const content: string = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  if (!content) throw new Error('NO_TEXT_DETECTED');

  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const extracted = JSON.parse(jsonMatch[0]);
      const rawText = extracted.rawText || content;
      const parsed: ParsedReceiptData = {
        date:         extracted.date         || todayIso(),
        merchantName: extracted.merchantName || 'Unknown Merchant',
        description:  extracted.category     || categorizeReceipt(extracted.merchantName || '', rawText),
        currency:     extracted.currency     || 'MYR',
        amount:       parseAiAmount(extracted.amount, extracted.currency || 'MYR'),
      };
      return { ocrText: rawText, parsed };
    } catch { /* fall through */ }
  }

  const parsed = parseReceiptText(content);
  return { ocrText: content, parsed };
}

// ─── OCR.space OCR (free tier — supports images + PDF) ───────────────────────
// API key from https://ocr.space/ocrapi  (free: 25 000 calls/month)

export async function callOcrSpaceOcr(
  base64Data: string,
  mimeType: string,
  apiKey: string
): Promise<{ ocrText: string; parsed: ParsedReceiptData }> {
  const dataUri = `data:${mimeType};base64,${base64Data}`;

  const body = new FormData();
  body.append('apikey', apiKey);
  body.append('base64Image', dataUri);
  body.append('language', 'eng');
  body.append('isOverlayRequired', 'false');
  body.append('detectOrientation', 'true');
  body.append('scale', 'true');
  body.append('OCREngine', '2');

  const response = await fetch('https://api.ocr.space/parse/image', {
    method: 'POST',
    body,
  });

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`OCR.space API error ${response.status}: ${err}`);
  }

  const data = await response.json();
  if (data.IsErroredOnOcr) {
    const msg = data.ErrorMessage?.[0] ?? data.ErrorDetails ?? 'OCR failed';
    throw new Error(`OCR.space error: ${msg}`);
  }

  const ocrText: string = (data.ParsedResults ?? [])
    .map((r: { ParsedText: string }) => r.ParsedText)
    .join('\n')
    .trim();

  if (!ocrText) throw new Error('NO_TEXT_DETECTED');

  const parsed = parseReceiptText(ocrText);
  return { ocrText, parsed };
}

// ─── PDF OCR pipeline ─────────────────────────────────────────────────────────
// Priority: Gemini (free) → Claude (paid) → error

export async function performOcrOnPdf(pdfUri: string): Promise<{
  ocrText: string;
  parsed: ParsedReceiptData;
}> {
  const settings = await getSettings();
  if (!settings.geminiApiKey && !settings.claudeApiKey && !settings.ocrSpaceApiKey) {
    throw new Error('PDF_NO_API_KEY');
  }

  const base64 = await FileSystem.readAsStringAsync(pdfUri, {
    encoding: FileSystem.EncodingType.Base64,
  });

  // If user selected OCR.space, use it for PDF too
  if (settings.selectedOcrProvider === 'ocrspace' && settings.ocrSpaceApiKey) {
    return callOcrSpaceOcr(base64, 'application/pdf', settings.ocrSpaceApiKey);
  }

  // Prefer Gemini — free tier, natively supports PDF
  if (settings.geminiApiKey) {
    return callGeminiOcr(base64, 'application/pdf', settings.geminiApiKey);
  }

  // Fallback: Claude document block
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': settings.claudeApiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 1024,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } },
            { type: 'text', text: RECEIPT_PROMPT },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const err = await response.text().catch(() => response.statusText);
    throw new Error(`Claude API error ${response.status}: ${err}`);
  }

  const data = await response.json();
  const content: string = data?.content?.[0]?.text ?? '';
  if (!content) throw new Error('NO_TEXT_DETECTED');

  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const extracted = JSON.parse(jsonMatch[0]);
      const rawText = extracted.rawText || content;
      const parsed: ParsedReceiptData = {
        date:         extracted.date         || todayIso(),
        merchantName: extracted.merchantName || 'Unknown Merchant',
        description:  extracted.category     || categorizeReceipt(extracted.merchantName || '', rawText),
        currency:     extracted.currency     || 'MYR',
        amount:       parseAiAmount(extracted.amount, extracted.currency || 'MYR'),
      };
      return { ocrText: rawText, parsed };
    } catch { /* fall through */ }
  }

  const parsed = parseReceiptText(content);
  return { ocrText: content, parsed };
}

// Generic entry point — routes to image or PDF OCR based on MIME type
export async function performOcrOnFile(fileUri: string, mimeType: string): Promise<{
  ocrText: string;
  parsed: ParsedReceiptData;
}> {
  if (mimeType === 'application/pdf') {
    return performOcrOnPdf(fileUri);
  }
  return performOcrOnImage(fileUri);
}
