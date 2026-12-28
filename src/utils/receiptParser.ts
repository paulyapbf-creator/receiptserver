// Ported from mobile app src/utils/receiptParser.ts
// Pure TypeScript — no React Native dependencies

export interface ParsedReceiptData {
  date: string;
  merchantName: string;
  description: string;
  amount: number;
  currency: string;
}

// ─── Date Parsing ────────────────────────────────────────────────────────────

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  january: '01', february: '02', march: '03', april: '04', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

function normalizeDate(raw: string): string {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const ymd = s.match(/^(\d{4})[\/\.\s](\d{1,2})[\/\.\s](\d{1,2})$/);
  if (ymd) {
    const [, y, m, d] = ymd;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const dmy = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    const year = y.length === 2 ? `20${y}` : y;
    return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    const [, y, m, d] = compact;
    return `${y}-${m}-${d}`;
  }
  const textDate = s.match(/^(\d{1,2})\s+([a-zA-Z]+)\s+(\d{2,4})$/);
  if (textDate) {
    const [, d, mon, y] = textDate;
    const m = MONTHS[mon.toLowerCase()];
    if (m) {
      const year = y.length === 2 ? `20${y}` : y;
      return `${year}-${m}-${d.padStart(2, '0')}`;
    }
  }
  const textDate2 = s.match(/^([a-zA-Z]+)\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if (textDate2) {
    const [, mon, d, y] = textDate2;
    const m = MONTHS[mon.toLowerCase()];
    if (m) {
      const year = y.length === 2 ? `20${y}` : y;
      return `${year}-${m}-${d.padStart(2, '0')}`;
    }
  }
  return new Date().toISOString().split('T')[0];
}

const DATE_VALUE_PATTERNS = [
  /\b(\d{4}-\d{2}-\d{2})\b/,
  /\b(\d{4}[\/\.]\d{1,2}[\/\.]\d{1,2})\b/,
  /\b(\d{4}\s+\d{1,2}\s+\d{1,2})\b/,
  /\b(\d{1,2}[-\/\.]\d{1,2}[-\/\.]\d{2,4})\b/,
  /\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{2,4})\b/i,
  /\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/i,
  /\b(\d{8})\b/,
];

const DATE_LABEL_PATTERN =
  /^(?:date|tarikh|dt\.?|invoice\s+date|transaction\s+date|receipt\s+date|purchase\s+date|order\s+date|sale\s+date|bill\s+date)\s*[:\-]?\s*/i;

function extractDate(lines: string[]): string {
  for (const line of lines) {
    if (DATE_LABEL_PATTERN.test(line)) {
      const valueStr = line.replace(DATE_LABEL_PATTERN, '').trim();
      for (const pat of DATE_VALUE_PATTERNS) {
        const m = valueStr.match(pat);
        if (m) {
          const normalized = normalizeDate(m[1]);
          const year = parseInt(normalized.slice(0, 4), 10);
          if (year >= 2000 && year <= 2099) return normalized;
        }
      }
    }
  }
  for (const line of lines) {
    if (/(?:no|ref|inv|receipt|transaction|id|num)\s*[:\-#]/i.test(line)) continue;
    for (const pattern of DATE_VALUE_PATTERNS) {
      const match = line.match(pattern);
      if (match) {
        const normalized = normalizeDate(match[1]);
        const year = parseInt(normalized.slice(0, 4), 10);
        if (year >= 2000 && year <= 2099) return normalized;
      }
    }
  }
  return new Date().toISOString().split('T')[0];
}

// ─── Currency Parsing ─────────────────────────────────────────────────────────

const CURRENCY_SYMBOLS: Record<string, string> = {
  rm: 'MYR', myr: 'MYR',
  usd: 'USD', '$': 'USD',
  sgd: 'SGD', 's$': 'SGD',
  thb: 'THB', '฿': 'THB',
  idr: 'IDR', 'rp': 'IDR',
  jpy: 'JPY', '¥': 'JPY',
  '€': 'EUR',
  '£': 'GBP',
  vnd: 'VND', '₫': 'VND',
  mmk: 'MMK',
  krw: 'KRW', '₩': 'KRW',
  php: 'PHP', '₱': 'PHP',
  khr: 'KHR', '₭': 'KHR',
  hkd: 'HKD', 'hk$': 'HKD',
  cny: 'CNY', 'cnh': 'CNY',
  aud: 'AUD', 'a$': 'AUD',
  bnd: 'BND', 'b$': 'BND',
};

const CURRENCY_RE = /(?:hk\$|s\$|a\$|b\$|rm|myr|vnd|thb|sgd|jpy|idr|usd|mmk|krw|php|khr|hkd|cny|aud|bnd|\$|€|£|¥|₫|฿|₩|₱|₭)/i;
const CURRENCY_AMOUNT_RE = /(?:hk\$|s\$|a\$|b\$|rm|myr|vnd|thb|sgd|jpy|idr|usd|mmk|krw|php|khr|hkd|cny|aud|bnd|\$|€|£|¥|₫|฿|₩|₱|₭)\s*([\d,]+\.?\d{0,2})/i;

function toCurrencyCode(symbol: string): string {
  return CURRENCY_SYMBOLS[symbol.toLowerCase()] || symbol.toUpperCase();
}

const LANGUAGE_CURRENCY_HINTS: { pattern: RegExp; currency: string }[] = [
  { pattern: /tổng|tiền|đồng|hóa\s*đơn|thanh\s*toán|thành\s*tiền|số\s*lượng|phở|bánh|bún|cơm/i, currency: 'VND' },
  { pattern: /[\u0E00-\u0E7F]{3,}/, currency: 'THB' },
  { pattern: /合計|税込|お支払|ご請求|お会計|円|[\u3040-\u30FF]{3,}/, currency: 'JPY' },
  { pattern: /[\uAC00-\uD7AF]{3,}|[\u1100-\u11FF]{3,}/, currency: 'KRW' },
  { pattern: /\b(?:rupiah|ribu|juta|lembar)\b/i, currency: 'IDR' },
  { pattern: /[\u1000-\u109F]{3,}/, currency: 'MMK' },
  { pattern: /[\u1780-\u17FF]{3,}/, currency: 'KHR' },
  { pattern: /\b(?:piso|pesos?)\b/i, currency: 'PHP' },
  { pattern: /[\u4E00-\u9FFF]{3,}/, currency: 'CNY' },
];

function detectCurrencyFromLanguage(fullText: string): string | null {
  for (const { pattern, currency } of LANGUAGE_CURRENCY_HINTS) {
    if (pattern.test(fullText)) return currency;
  }
  return null;
}

function extractCurrency(lines: string[], totalKeywords: RegExp[]): string {
  const fullText = lines.join('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (totalKeywords.some(kw => kw.test(line))) {
      const m = line.match(CURRENCY_RE);
      if (m) return toCurrencyCode(m[0]);
      if (i + 1 < lines.length) {
        const m2 = lines[i + 1].match(CURRENCY_RE);
        if (m2) return toCurrencyCode(m2[0]);
      }
    }
  }
  for (const line of lines) {
    const m = line.match(CURRENCY_RE);
    if (m) return toCurrencyCode(m[0]);
  }
  return detectCurrencyFromLanguage(fullText) ?? 'MYR';
}

// ─── Amount Parsing ───────────────────────────────────────────────────────────

const TOTAL_T1: RegExp[] = [
  /grand\s+total/i, /total\s+amount/i, /amount\s+due/i, /amount\s+payable/i,
  /amount\s+paid/i, /amt\s+due/i, /amt\s+payable/i, /amt\s+paid/i,
  /total\s+to\s+pay/i, /total\s+due/i, /total\s+bill/i, /bill\s+total/i,
  /net\s+total/i, /nett\s+total/i, /total\s+sales/i, /balance\s+due/i,
  /total\s+payable/i, /room\s+rate/i, /room\s+charge/i, /room\s+total/i,
  /room\s+amount/i, /total\s+paid/i, /total\s+fare/i, /fare\s+total/i,
  /trip\s+fare/i, /you\s+paid/i, /charged\s+to/i, /net\s+amount\s+due/i,
  /jumlah\s+keseluruhan/i, /jumlah\s+bayar/i, /jumlah\s+dibayar/i,
  /jumlah\s+total/i, /jumlah\s+harus\s+dibayar/i, /amaun\s+bayar/i,
  /amaun\s+terimaan/i, /bayaran\s+akhir/i, /total\s+bayar/i,
  /total\s+pembayaran/i, /total\s+harga/i,
  /tổng\s+cộng/i, /tổng\s+tiền/i, /tổng\s+thanh\s+toán/i,
  /thành\s+tiền/i, /tiền\s+thanh\s+toán/i, /số\s+tiền\s+thanh\s+toán/i,
  /ยอดรวม/, /รวมทั้งสิ้น/, /ยอดชำระ/, /รวมเงิน/, /จำนวนเงิน/, /ยอดสุทธิ/, /ยอดที่ต้องชำระ/,
  /合[計计]/, /税込合[計计]/, /お支払い?合[計计]/, /ご請求[額额]/, /お会計/, /総[額额]/,
  /总[計计額额金]/, /合[計计]金[額额]/, /应付金[額额]/, /應付款項/,
  /实[收付]金[額额]/, /實收金額/, /结账金[額额]/, /消费金[額额]/,
  /kabuuan/i, /babayaran/i,
  /စုစုပေါင်း/, /ကျသင့်ငွေ/,
  /សរុប/, /ទឹកប្រាក់សរុប/,
];

const TOTAL_KEYWORDS: RegExp[] = [
  ...TOTAL_T1,
  /\btotal\b/i,
  /sub\s*total/i,
];

function parseAmt(s: string): number {
  const n = parseFloat(s.replace(/,/g, ''));
  return isNaN(n) ? 0 : n;
}

function parseAmtDotThousand(s: string): number {
  const n = parseFloat(s.replace(/\./g, ''));
  return isNaN(n) ? 0 : n;
}

const DOT_THOUSAND_CURRENCIES = new Set(['VND', 'IDR', 'JPY', 'KRW', 'MMK']);
const CURRENCY_SUFFIX_RE = /([\d,.]+)\s*(?:hk\$|s\$|a\$|b\$|rm|myr|vnd|thb|sgd|jpy|idr|usd|mmk|krw|php|khr|hkd|cny|aud|bnd|\$|€|£|¥|₫|฿|₩|₱|₭)/i;
const MULTI_DOT_THOUSAND_RE = /\b(\d{1,3}(?:\.\d{3}){2,})\b/;
const SINGLE_DOT_THOUSAND_RE = /\b(\d{1,3}\.\d{3})\b/;

function amountFromLine(line: string, currency?: string): number {
  const isDotThousandCurrency = currency ? DOT_THOUSAND_CURRENCIES.has(currency) : false;
  const withCurrencyRaw = line.match(CURRENCY_AMOUNT_RE);
  if (withCurrencyRaw) {
    const raw = withCurrencyRaw[1];
    if (isDotThousandCurrency && /^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
      const a = parseAmtDotThousand(raw);
      if (a > 0) return a;
    }
    const a = parseAmt(raw);
    if (a > 0) return a;
  }
  const withSuffix = line.match(CURRENCY_SUFFIX_RE);
  if (withSuffix) {
    const raw = withSuffix[1];
    if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
      const a = parseAmtDotThousand(raw);
      if (a > 0) return a;
    }
    const a = parseAmt(raw);
    if (a > 0) return a;
  }
  const multiDot = line.match(MULTI_DOT_THOUSAND_RE);
  if (multiDot) {
    const a = parseAmtDotThousand(multiDot[1]);
    if (a > 0) return a;
  }
  if (isDotThousandCurrency) {
    const singleDot = line.match(SINGLE_DOT_THOUSAND_RE);
    if (singleDot) {
      const a = parseAmtDotThousand(singleDot[1]);
      if (a > 0) return a;
    }
  }
  if (!isDotThousandCurrency) {
    const bare = line.match(/\b([\d,]+\.\d{2})\b/);
    if (bare) {
      const a = parseAmt(bare[1]);
      if (a > 0) return a;
    }
  }
  const bareWhole = line.match(/\b(\d{1,3}(?:,\d{3})+)\b/);
  if (bareWhole) {
    const a = parseAmt(bareWhole[1]);
    if (a > 0) return a;
  }
  return 0;
}

function amountFromLineCurrencyTagged(line: string, currency?: string): number {
  const isDotThousandCurrency = currency ? DOT_THOUSAND_CURRENCIES.has(currency) : false;
  const withCurrency = line.match(CURRENCY_AMOUNT_RE);
  if (withCurrency) {
    const raw = withCurrency[1];
    if (isDotThousandCurrency && /^\d{1,3}(?:\.\d{3})+$/.test(raw)) return parseAmtDotThousand(raw);
    return parseAmt(raw) || 0;
  }
  const withSuffix = line.match(CURRENCY_SUFFIX_RE);
  if (withSuffix) {
    const raw = withSuffix[1];
    if (/^\d{1,3}(?:\.\d{3})+$/.test(raw)) return parseAmtDotThousand(raw);
    return parseAmt(raw) || 0;
  }
  return 0;
}

const isSubtotalLine = (l: string) => /\bsub[\s\-]?total\b/i.test(l);

function extractSubtotal(lines: string[], currency?: string): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!isSubtotalLine(lines[i])) continue;
    for (const c of [lines[i], i + 1 < lines.length ? lines[i + 1] : '', i > 0 ? lines[i - 1] : '']) {
      if (!c) continue;
      const a = amountFromLine(c, currency);
      if (a > 0) return a;
    }
  }
  return 0;
}

function scanForTotal(lines: string[], keywords: RegExp[], currency?: string): number {
  const getCandidates = (i: number) => [
    lines[i],
    i + 1 < lines.length && !isSubtotalLine(lines[i + 1]) ? lines[i + 1] : '',
    i > 0 && !isSubtotalLine(lines[i - 1]) ? lines[i - 1] : '',
  ];
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!keywords.some(kw => kw.test(lines[i]))) continue;
    for (const c of getCandidates(i)) {
      if (!c) continue;
      const a = amountFromLineCurrencyTagged(c, currency);
      if (a > 0) return a;
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!keywords.some(kw => kw.test(lines[i]))) continue;
    for (const c of getCandidates(i)) {
      if (!c) continue;
      const a = amountFromLine(c, currency);
      if (a > 0) return a;
    }
  }
  return 0;
}

function scanForTotalAbove(lines: string[], keywords: RegExp[], currency: string | undefined, min: number): number {
  const getCandidates = (i: number) => [
    lines[i],
    i + 1 < lines.length && !isSubtotalLine(lines[i + 1]) ? lines[i + 1] : '',
    i > 0 && !isSubtotalLine(lines[i - 1]) ? lines[i - 1] : '',
  ];
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!keywords.some(kw => kw.test(lines[i]))) continue;
    for (const c of getCandidates(i)) {
      if (!c) continue;
      const a = amountFromLineCurrencyTagged(c, currency);
      if (a > min) return a;
    }
  }
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!keywords.some(kw => kw.test(lines[i]))) continue;
    for (const c of getCandidates(i)) {
      if (!c) continue;
      const a = amountFromLine(c, currency);
      if (a > min) return a;
    }
  }
  return 0;
}

function extractAmount(lines: string[], currency?: string): number {
  const t1 = scanForTotal(lines, TOTAL_T1, currency);
  if (t1 > 0) return t1;

  const plainTotalLines = lines.map((line, i) => ({ line, i })).filter(({ line }) => {
    const l = line.toLowerCase();
    return /\btotal\b/.test(l) && !/\bsub/.test(l);
  });
  if (plainTotalLines.length > 0) {
    const { line, i } = plainTotalLines[plainTotalLines.length - 1];
    const nextLine = i + 1 < lines.length ? lines[i + 1] : '';
    const prevLine = i > 0 ? lines[i - 1] : '';
    const a = amountFromLine(line, currency)
      || (!(/\bsub[\s\-]?total\b/i.test(nextLine)) ? amountFromLine(nextLine, currency) : 0)
      || (!(/\bsub[\s\-]?total\b/i.test(prevLine)) ? amountFromLine(prevLine, currency) : 0);
    if (a > 0) return a;
  }

  const isNoiseLine = (l: string) =>
    /\bsub[\s\-]?total\b/i.test(l) ||
    /\b(change|kembalian|baki|qty|quantity)\b/i.test(l) ||
    /\b\d+(\.\d+)?\s*km\b/i.test(l) ||
    /\b\d+\s*min(s|utes?)?\b/i.test(l) ||
    /\b\d{1,2}:\d{2}\s*(am|pm)\b/i.test(l) ||
    /^(jalan|no\.|lorong|persiaran|section|blok|block|floor|tingkat|level)\b/i.test(l);

  const tailLines = lines.slice(-15);
  for (let i = tailLines.length - 1; i >= 0; i--) {
    const line = tailLines[i];
    if (isNoiseLine(line)) continue;
    const a = amountFromLine(line, currency);
    if (a > 0) return a;
  }

  const isDotThousand = currency ? DOT_THOUSAND_CURRENCIES.has(currency) : false;
  const tailLines2 = lines.slice(-25);
  for (let i = tailLines2.length - 1; i >= 0; i--) {
    const line = tailLines2[i];
    if (isNoiseLine(line)) continue;
    if (isDotThousand) {
      for (const hit of line.matchAll(/\b(\d{1,3}(?:\.\d{3}){2,})\b/g)) {
        const a = parseAmtDotThousand(hit[1]);
        if (a > 0) return a;
      }
      for (const hit of line.matchAll(/\b(\d{1,3}\.\d{3})\b/g)) {
        const a = parseAmtDotThousand(hit[1]);
        if (a > 0) return a;
      }
    }
    for (const hit of line.matchAll(/([\d,]+\.\d{2})\b/g)) {
      const a = parseAmt(hit[1]);
      if (a > 0) return a;
    }
    for (const hit of line.matchAll(/\b(\d{1,3}(?:,\d{3})+)\b/g)) {
      const a = parseAmt(hit[1]);
      if (a > 0) return a;
    }
  }

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (isNoiseLine(line)) continue;
    const withCurrency = line.match(CURRENCY_AMOUNT_RE);
    if (withCurrency) {
      const raw = withCurrency[1];
      const a = (isDotThousand && /^\d{1,3}(?:\.\d{3})+$/.test(raw))
        ? parseAmtDotThousand(raw)
        : parseAmt(raw);
      if (a > 0) return a;
    }
  }
  return 0;
}

function extractAmountValidated(lines: string[], currency?: string): number {
  const amount = extractAmount(lines, currency);
  if (amount <= 0) return 0;
  const subtotal = extractSubtotal(lines, currency);
  if (subtotal <= 0 || amount > subtotal) return amount;
  const larger = scanForTotalAbove(lines, TOTAL_T1, currency, subtotal);
  if (larger > subtotal) return larger;
  const plainTotalLines = lines.map((line, i) => ({ line, i })).filter(({ line }) => {
    const l = line.toLowerCase();
    return /\btotal\b/.test(l) && !/\bsub/.test(l);
  });
  for (const { line, i } of plainTotalLines) {
    const nextLine = i + 1 < lines.length && !isSubtotalLine(lines[i + 1]) ? lines[i + 1] : '';
    const prevLine = i > 0 && !isSubtotalLine(lines[i - 1]) ? lines[i - 1] : '';
    for (const c of [line, nextLine, prevLine]) {
      if (!c) continue;
      const a = amountFromLine(c, currency);
      if (a > subtotal) return a;
    }
  }
  return amount;
}

// ─── Merchant Name ────────────────────────────────────────────────────────────

const SKIP_PATTERNS = [
  /^\d+$/,
  /^(\+?6?0?\d[\s\-\d]{7,})$/,
  /^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}/,
  /^(receipt|invoice|bill|tax invoice|cashier|cashier\s+no|operator|terminal)/i,
  /^(tel|phone|fax|email|website|www|http)/i,
  /^(thank you|thank\s+u|please come again|have a nice day)/i,
  /^(gst|sst|reg|registration|no\.|ref|ref\.|reference)/i,
  /^[*\-=_]{3,}$/,
  /^\s*$/,
];

const COMPANY_SUFFIX_RE = /\b(sdn\.?\s*bhd\.?|s\/b|bhd\.?|pte\.?\s*ltd\.?|ltd\.?|co\.?\s*ltd\.?|inc\.?|corp\.?|llc|llp|plc|gmbh|enterprise|trading|holdings?|group|resources|solutions|services|industries|management|technology|technologies|international|berhad)\b/i;

function isMeaningfulLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 2) return false;
  for (const pattern of SKIP_PATTERNS) {
    if (pattern.test(trimmed)) return false;
  }
  return true;
}

function extractMerchantName(lines: string[]): string {
  const searchLines = lines.slice(0, Math.min(12, lines.length));
  for (let i = 0; i < searchLines.length; i++) {
    const trimmed = searchLines[i].trim();
    if (!isMeaningfulLine(trimmed)) continue;
    if (COMPANY_SUFFIX_RE.test(trimmed)) {
      if (i > 0) {
        const prev = searchLines[i - 1].trim();
        if (isMeaningfulLine(prev) && !COMPANY_SUFFIX_RE.test(prev) && prev.length <= 60) {
          return `${prev} ${trimmed}`.trim();
        }
      }
      return trimmed;
    }
  }
  const candidates: string[] = [];
  for (const line of searchLines) {
    const trimmed = line.trim();
    if (isMeaningfulLine(trimmed)) {
      candidates.push(trimmed);
      if (candidates.length >= 2) break;
    }
  }
  return candidates.join(' ').trim() || 'Unknown Merchant';
}

// ─── Transaction Category ─────────────────────────────────────────────────────

const RECEIPT_CATEGORIES = [
  'Food & Beverages',
  'Hotel & Accommodation',
  'Transport & Fuel',
  'Groceries',
  'Healthcare',
  'Entertainment',
  'Retail & Shopping',
  'Utilities & Bills',
  'Business & Services',
  'Other',
] as const;

type ReceiptCategory = typeof RECEIPT_CATEGORIES[number];

const CATEGORY_RULES: { category: ReceiptCategory; pattern: RegExp }[] = [
  {
    category: 'Food & Beverages',
    pattern: /restaurant|cafe|coffee|bakery|pizza|burger|sushi|mamak|warung|kedai\s*makan|food|drink|beverage|bar|pub|bistro|diner|eatery|kopitiam|teh\s*tarik|nasi|mee|roti|ayam|seafood|steamboat|bbq|grill|kitchen|canteen|hawker|food\s*court|meal|lunch|dinner|breakfast|snack|dessert|ice\s*cream|boba|bubble\s*tea/i,
  },
  {
    category: 'Hotel & Accommodation',
    pattern: /hotel|motel|hostel|accommodation|room|lodge|inn|resort|chalet|suite|airbnb|penginapan|bilik|homestay|villa|apartment\s*stay|serviced\s*apartment|arrival|departure|reservation|check[\s\-]?in|check[\s\-]?out|night\s*stay|room\s*rate|room\s*charge|folio|guest\s*name|guest\s*room|overnight|bed\s*&\s*breakfast|b&b|lodging/i,
  },
  {
    category: 'Transport & Fuel',
    pattern: /grab|gojek|taxi|uber|lyft|bus|train|ktm|lrt|mrt|flight|airline|petrol|fuel|diesel|toll|parking|car\s*park|car\s*rental|car|ride|fare|airport|grab\s*car|grab\s*e[\s\-]?receipt|e[\s\-]?hailing|myrapid|petronas|shell|petron|bhp\s*petrol|caltex|tyre|tire|battery|brake|wiper|engine\s*oil|motor\s*oil|lubricant|fluid|workshop|auto\s*service|car\s*service|service\s*centre|service\s*center|mechanic|automotive|spare\s*part|spare\s*parts|tinted|car\s*wash|carwash|windscreen|absorber|alignment|balancing|transmission|radiator|alternator|timing\s*belt|exhaust|muffler|rim|alloy/i,
  },
  {
    category: 'Groceries',
    pattern: /supermarket|hypermarket|giant|tesco|mydin|aeon|99\s*speedmart|speedmart|econsave|jaya\s*grocer|cold\s*storage|village\s*grocer|fresh\s*mart|grocery|pasaraya|pasar\s*raya|convenience\s*store|7[\-\s]?eleven|7eleven|watson|guardian|farm\s*fresh/i,
  },
  {
    category: 'Healthcare',
    pattern: /clinic|hospital|pharmacy|farmasi|doctor|dr\.|medicine|dental|dentist|medical|health|klinik|ubat|optician|optical|lab|laboratory|physiotherapy|specialist/i,
  },
  {
    category: 'Entertainment',
    pattern: /cinema|movie|film|gsc|tgv|mbo|ticket|concert|event|game|bowling|karaoke|sport|gym|fitness|theme\s*park|waterpark|escape|museum|zoo|aquarium|arcade/i,
  },
  {
    category: 'Retail & Shopping',
    pattern: /shop|boutique|fashion|clothing|clothes|apparel|shoes|footwear|electronic|gadget|hardware|book|stationery|toy|gift|jewelry|watch|bag|cosmetic|beauty|salon|barbershop/i,
  },
  {
    category: 'Utilities & Bills',
    pattern: /water|electricity|electric|tenaga|gas|internet|broadband|telco|celcom|maxis|digi|unifi|streamyx|yes\s*4g|phone\s*bill|utility|utilities|sewerage|indah\s*water/i,
  },
  {
    category: 'Business & Services',
    pattern: /printing|courier|pos\s*laju|postage|service|repair|maintenance|cleaning|laundry|insurance|bank|atm|photostat|photocopy|document|legal|accounting|consultancy/i,
  },
];

export function categorizeReceipt(merchantName: string, ocrText: string): ReceiptCategory {
  // Grab e-receipts: distinguish GrabFood (food delivery) from GrabCar/GrabBike (transport)
  if (/grab/i.test(merchantName)) {
    if (/grabfood|enjoyed\s+your\s+food|food\s+delivery|pick[\s\-]?up\s+time/i.test(ocrText)) {
      return 'Food & Beverages';
    }
    return 'Transport & Fuel';
  }

  const searchText = `${merchantName} ${ocrText}`;
  // Check Transport & Fuel first — its keywords are specific and should not be
  // overridden by incidental food/accommodation words in receipt body text
  const transportRule = CATEGORY_RULES.find(r => r.category === 'Transport & Fuel')!;
  if (transportRule.pattern.test(searchText)) return 'Transport & Fuel';

  for (const rule of CATEGORY_RULES) {
    if (rule.category === 'Transport & Fuel') continue; // already checked
    if (rule.pattern.test(searchText)) return rule.category;
  }
  return 'Other';
}

// ─── Invoice Number ───────────────────────────────────────────────────────────

const INVOICE_LABEL_WORDS = /^(number|no|ref|receipt|invoice|order|reference)$/i;

function extractInvoiceNumber(ocrText: string): string {
  const sameLinePatterns = [
    /(?:invoice|inv)[\s]+(?:number|no\.?|#)?[\s#:\-\.]*([A-Z0-9][\w\-]{3,})/i,
    /(?:receipt|rcpt)[\s]+(?:number|no\.?|#)?[\s#:\-\.]*([A-Z0-9][\w\-]{3,})/i,
    /(?:order|ref(?:erence)?)[\s]+(?:number|no\.?|#)?[\s#:\-\.]*([A-Z0-9][\w\-]{3,})/i,
    /(?:no\.|#)\s*([A-Z0-9][\w\-]{4,})/i,
  ];
  for (const re of sameLinePatterns) {
    const m = ocrText.match(re);
    if (m && !INVOICE_LABEL_WORDS.test(m[1])) return m[1].trim();
  }
  const lines = ocrText.split('\n').map(l => l.trim()).filter(Boolean);
  for (let i = 0; i < lines.length - 1; i++) {
    if (/^(?:invoice|receipt|inv|rcpt|order|ref(?:erence)?)[\s]*(?:number|no\.?|#)?$/i.test(lines[i])) {
      const next = lines[i + 1];
      if (/^[A-Z0-9][\w\-]{3,}$/i.test(next) && !INVOICE_LABEL_WORDS.test(next)) {
        return next;
      }
    }
  }
  return '';
}

// ─── Brand Overrides ──────────────────────────────────────────────────────────

const BRAND_OVERRIDES: { pattern: RegExp; brand: string }[] = [
  { pattern: /\banthropicr?\b/i, brand: 'Anthropic' },
  { pattern: /\railway\.app\b|\brailway\b/i, brand: 'Railway' },
];

const BRAND_FIXED: { pattern: RegExp; name: string }[] = [
  { pattern: /\bgrab\b/i, name: 'Grab Receipt' },
];

// ─── Main Parser ─────────────────────────────────────────────────────────────

export function parseReceiptText(ocrText: string): ParsedReceiptData {
  const lines = ocrText
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0);

  const date     = extractDate(lines);
  let merchantName = extractMerchantName(lines);
  const currency = extractCurrency(lines, TOTAL_KEYWORDS);
  const amount   = extractAmountValidated(lines, currency);

  let overrideApplied = false;
  for (const override of BRAND_OVERRIDES) {
    if (override.pattern.test(ocrText)) {
      const invoiceNum = extractInvoiceNumber(ocrText);
      merchantName = invoiceNum ? `${override.brand} ${invoiceNum}` : override.brand;
      overrideApplied = true;
      break;
    }
  }
  if (!overrideApplied) {
    for (const fixed of BRAND_FIXED) {
      if (fixed.pattern.test(ocrText)) {
        merchantName = fixed.name;
        break;
      }
    }
  }

  const description = categorizeReceipt(merchantName, ocrText);
  return { date, merchantName, description, amount, currency };
}
