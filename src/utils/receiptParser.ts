import type { ParsedReceiptData } from '../types';

// ─── Date Parsing ────────────────────────────────────────────────────────────

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
  january: '01', february: '02', march: '03', april: '04', june: '06',
  july: '07', august: '08', september: '09', october: '10', november: '11', december: '12',
};

function normalizeDate(raw: string): string {
  const s = raw.trim();

  // Already ISO
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    const year = y.length === 2 ? `20${y}` : y;
    return `${year}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  // YYYYMMDD
  const compact = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (compact) {
    const [, y, m, d] = compact;
    return `${y}-${m}-${d}`;
  }

  // DD Mon YYYY or D Mon YY (e.g., 15 Jan 2024)
  const textDate = s.match(/^(\d{1,2})\s+([a-zA-Z]+)\s+(\d{2,4})$/);
  if (textDate) {
    const [, d, mon, y] = textDate;
    const m = MONTHS[mon.toLowerCase()];
    if (m) {
      const year = y.length === 2 ? `20${y}` : y;
      return `${year}-${m}-${d.padStart(2, '0')}`;
    }
  }

  // Mon DD, YYYY (e.g., Jan 15, 2024)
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

// Patterns that match date values within a string
const DATE_VALUE_PATTERNS = [
  /\b(\d{4}[-\/]\d{2}[-\/]\d{2})\b/,                                          // YYYY-MM-DD
  /\b(\d{1,2}[-\/\.]\d{1,2}[-\/\.]\d{2,4})\b/,                                // DD/MM/YYYY etc.
  /\b(\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{2,4})\b/i,  // 15 Jan 2024
  /\b((?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b/i, // Jan 15 2024
  /\b(\d{8})\b/,                                                               // YYYYMMDD
];

// Labels that indicate a date field — checked first (label-aware extraction)
const DATE_LABEL_PATTERN =
  /^(?:date|tarikh|dt\.?|invoice\s+date|transaction\s+date|receipt\s+date|purchase\s+date|order\s+date|sale\s+date|bill\s+date)\s*[:\-]?\s*/i;

function extractDate(lines: string[]): string {
  // 1. Label-aware: find a line starting with a date label and extract the date from it
  for (const line of lines) {
    if (DATE_LABEL_PATTERN.test(line)) {
      const valueStr = line.replace(DATE_LABEL_PATTERN, '').trim();
      for (const pat of DATE_VALUE_PATTERNS) {
        const m = valueStr.match(pat);
        if (m) {
          const normalized = normalizeDate(m[1]);
          // Sanity-check: year must be between 2000 and 2099
          const year = parseInt(normalized.slice(0, 4), 10);
          if (year >= 2000 && year <= 2099) return normalized;
        }
      }
    }
  }

  // 2. Fallback: scan all lines for date patterns (skip lines that look like receipt numbers)
  for (const line of lines) {
    // Skip lines that are clearly not dates (e.g., "NO.: 123456", "REF: ABC123")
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
  sgd: 'SGD',
  thb: 'THB', '฿': 'THB',
  idr: 'IDR',
  jpy: 'JPY', '¥': 'JPY',
  '€': 'EUR',
  '£': 'GBP',
  vnd: 'VND', '₫': 'VND',
  mmk: 'MMK',
};

// Matches any currency prefix (e.g. "RM", "USD", "$")
const CURRENCY_RE = /(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|mmk|\$|€|£|¥|₫|฿)/i;

// Matches currency prefix immediately followed by an amount
const CURRENCY_AMOUNT_RE = /(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|mmk|\$|€|£|¥|₫|฿)\s*([\d,]+\.?\d{0,2})/i;

function toCurrencyCode(symbol: string): string {
  return CURRENCY_SYMBOLS[symbol.toLowerCase()] || symbol.toUpperCase();
}

function extractCurrency(lines: string[], totalKeywords: RegExp[]): string {
  // Prefer currency found on a total/amount label line
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (totalKeywords.some(kw => kw.test(line))) {
      const m = line.match(CURRENCY_RE);
      if (m) return toCurrencyCode(m[0]);
      // Check adjacent lines
      if (i + 1 < lines.length) {
        const m2 = lines[i + 1].match(CURRENCY_RE);
        if (m2) return toCurrencyCode(m2[0]);
      }
    }
  }
  // Any currency symbol anywhere in the doc
  for (const line of lines) {
    const m = line.match(CURRENCY_RE);
    if (m) return toCurrencyCode(m[0]);
  }
  return 'MYR';
}

// ─── Amount Parsing ───────────────────────────────────────────────────────────

// Tier 1 — unambiguous "final total" labels (highest priority)
const TOTAL_T1: RegExp[] = [
  /grand\s+total/i,
  /total\s+amount/i,
  /amount\s+due/i,
  /amount\s+payable/i,
  /amount\s+paid/i,
  /amt\s+due/i,
  /amt\s+payable/i,
  /amt\s+paid/i,
  /total\s+to\s+pay/i,
  /total\s+due/i,
  /total\s+bill/i,
  /bill\s+total/i,
  /net\s+total/i,
  /nett\s+total/i,
  /total\s+sales/i,
  /balance\s+due/i,
  /total\s+payable/i,
  /room\s+rate/i,
  /room\s+charge/i,
  /room\s+total/i,
  /room\s+amount/i,
  /total\s+paid/i,
  /total\s+fare/i,
  /fare\s+total/i,
  /trip\s+fare/i,
  /you\s+paid/i,
  /charged\s+to/i,
  /net\s+amount\s+due/i,

  // Malaysia / Indonesia
  /jumlah\s+keseluruhan/i,
  /jumlah\s+bayar/i,
  /jumlah\s+dibayar/i,
  /jumlah\s+total/i,
  /jumlah\s+harus\s+dibayar/i,
  /amaun\s+bayar/i,
  /amaun\s+terimaan/i,
  /bayaran\s+akhir/i,
  /total\s+bayar/i,
  /total\s+pembayaran/i,
  /total\s+harga/i,

  // Vietnam
  /tổng\s+cộng/i,
  /tổng\s+tiền/i,
  /tổng\s+thanh\s+toán/i,
  /thành\s+tiền/i,
  /tiền\s+thanh\s+toán/i,
  /số\s+tiền\s+thanh\s+toán/i,

  // Thailand
  /ยอดรวม/,
  /รวมทั้งสิ้น/,
  /ยอดชำระ/,
  /รวมเงิน/,
  /จำนวนเงิน/,
  /ยอดสุทธิ/,
  /ยอดที่ต้องชำระ/,

  // Japan
  /合[計计]/,          // 合計 — covers JP 計 and CN 计
  /税込合[計计]/,      // tax-inclusive total
  /お支払い?合[計计]/, // payment total
  /ご請求[額额]/,      // amount billed
  /お会計/,            // "the bill" (restaurant)
  /総[額额]/,          // total amount

  // China / Hong Kong / Singapore (Chinese)
  /总[計计額额金]/,    // 总计 / 总额 / 总金额
  /合[計计]金[額额]/, // 合计金额
  /应付金[額额]/,      // amount payable (simplified)
  /應付款項/,          // HK amount payable (traditional)
  /实[收付]金[額额]/, // 实收金额 / 实付金额 (simplified)
  /實收金額/,          // HK actual received (traditional)
  /结账金[額额]/,      // checkout amount
  /消费金[額额]/,      // consumption amount

  // Philippines
  /kabuuan/i,          // Tagalog: total
  /babayaran/i,        // Tagalog: to be paid

  // Myanmar
  /စုစုပေါင်း/,      // total
  /ကျသင့်ငွေ/,       // amount due

  // Cambodia
  /សរុប/,             // total (Khmer)
  /ទឹកប្រាក់សរុប/,   // total amount (Khmer)
];

// For extractCurrency — combined list (all tiers)
const TOTAL_KEYWORDS: RegExp[] = [
  ...TOTAL_T1,
  /\btotal\b/i,
  /sub\s*total/i,
];

function parseAmt(s: string): number {
  const n = parseFloat(s.replace(/,/g, ''));
  return isNaN(n) ? 0 : n;
}

// Parse a number where dots are used as thousand separators: "170.000" → 170000, "17.067.200" → 17067200
function parseAmtDotThousand(s: string): number {
  const n = parseFloat(s.replace(/\./g, ''));
  return isNaN(n) ? 0 : n;
}

// Zero-decimal currencies where dots are thousand separators, not decimal points
const DOT_THOUSAND_CURRENCIES = new Set(['VND', 'IDR', 'JPY', 'KRW', 'MMK']);

// Matches currency symbol AFTER the number: "850,000 VND" | "1,200,000₫" | "170.000₫"
const CURRENCY_SUFFIX_RE = /([\d,.]+)\s*(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|mmk|\$|€|£|¥|₫|฿)/i;

// Multiple dot-groups: definitely dot-thousand (e.g. 17.067.200)
const MULTI_DOT_THOUSAND_RE = /\b(\d{1,3}(?:\.\d{3}){2,})\b/;
// Single dot-group: ambiguous — only treat as thousands for DOT_THOUSAND_CURRENCIES
const SINGLE_DOT_THOUSAND_RE = /\b(\d{1,3}\.\d{3})\b/;

// Extract an amount from a single line with optional currency context
function amountFromLine(line: string, currency?: string): number {
  const isDotThousandCurrency = currency ? DOT_THOUSAND_CURRENCIES.has(currency) : false;

  // Currency-prefixed with dot-thousand: ₫170.000  |  VND 17.067.200
  const withCurrencyRaw = line.match(CURRENCY_AMOUNT_RE);
  if (withCurrencyRaw) {
    const raw = withCurrencyRaw[1];
    // Check if the captured number itself uses dot-thousands
    if (isDotThousandCurrency && /^\d{1,3}(?:\.\d{3})+$/.test(raw)) {
      const a = parseAmtDotThousand(raw);
      if (a > 0) return a;
    }
    const a = parseAmt(raw);
    if (a > 0) return a;
  }

  // Currency-suffixed: 850,000 VND  |  170.000₫  |  17.067.200 VND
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

  // Multi-dot thousand: 17.067.200 (unambiguous — multiple dot-groups)
  const multiDot = line.match(MULTI_DOT_THOUSAND_RE);
  if (multiDot) {
    const a = parseAmtDotThousand(multiDot[1]);
    if (a > 0) return a;
  }

  // Single dot-group (VND/IDR/JPY context only): 170.000 → 170000
  if (isDotThousandCurrency) {
    const singleDot = line.match(SINGLE_DOT_THOUSAND_RE);
    if (singleDot) {
      const a = parseAmtDotThousand(singleDot[1]);
      if (a > 0) return a;
    }
  }

  // Bare decimal (exactly 2 d.p.): 45.50
  if (!isDotThousandCurrency) {
    const bare = line.match(/\b([\d,]+\.\d{2})\b/);
    if (bare) {
      const a = parseAmt(bare[1]);
      if (a > 0) return a;
    }
  }

  // Bare whole number with comma-thousand separators: 850,000
  const bareWhole = line.match(/\b(\d{1,3}(?:,\d{3})+)\b/);
  if (bareWhole) {
    const a = parseAmt(bareWhole[1]);
    if (a > 0) return a;
  }
  return 0;
}

// Returns amount only if line has a currency symbol (prefix or suffix) — more reliable than bare numbers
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

// Search bottom-to-top for a keyword match and return its associated amount.
// Two-pass: first prefer currency-tagged amounts (e.g. "49.920 đ"), then fall back to bare numbers.
// This prevents picking up a breakdown line (e.g. "1.920") when the real total has a currency symbol.
function scanForTotal(lines: string[], keywords: RegExp[], currency?: string): number {
  const getCandidates = (i: number) => [
    lines[i],
    i + 1 < lines.length ? lines[i + 1] : '',
    i > 0 ? lines[i - 1] : '',
  ];

  // Pass 1: currency-tagged amounts only
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!keywords.some(kw => kw.test(lines[i]))) continue;
    for (const c of getCandidates(i)) {
      if (!c) continue;
      const a = amountFromLineCurrencyTagged(c, currency);
      if (a > 0) return a;
    }
  }

  // Pass 2: bare amounts (no currency symbol required)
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

function extractAmount(lines: string[], currency?: string): number {
  // Tier 1: explicit grand/final total labels
  const t1 = scanForTotal(lines, TOTAL_T1, currency);
  if (t1 > 0) return t1;

  // Tier 2: plain "total" — but NOT subtotal lines
  const plainTotalLines = lines.map((line, i) => ({ line, i })).filter(({ line }) => {
    const l = line.toLowerCase();
    return /\btotal\b/.test(l) && !/\bsub/.test(l);
  });
  if (plainTotalLines.length > 0) {
    const { line, i } = plainTotalLines[plainTotalLines.length - 1];
    const a = amountFromLine(line, currency)
      || (i + 1 < lines.length ? amountFromLine(lines[i + 1], currency) : 0)
      || (i > 0 ? amountFromLine(lines[i - 1], currency) : 0);
    if (a > 0) return a;
  }

  // Lines to skip in fallback scans: change, qty, distance, time-of-day, address noise
  const isNoiseLine = (l: string) =>
    /\b(change|kembalian|baki|qty|quantity)\b/i.test(l) ||
    /\b\d+(\.\d+)?\s*km\b/i.test(l) ||        // "12.17 km"
    /\b\d+\s*min(s|utes?)?\b/i.test(l) ||      // "14 mins"
    /\b\d{1,2}:\d{2}\s*(am|pm)\b/i.test(l) ||  // "12:23AM"
    /^(jalan|no\.|lorong|persiaran|section|blok|block|floor|tingkat|level)\b/i.test(l);

  // Fallback 1: bottom 15 rows (skipping noise lines)
  const tailLines = lines.slice(-15);
  for (let i = tailLines.length - 1; i >= 0; i--) {
    const line = tailLines[i];
    if (isNoiseLine(line)) continue;
    const a = amountFromLine(line, currency);
    if (a > 0) return a;
  }

  // Fallback 2: bottom 25 rows — dot-thousand aware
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

  // Fallback 3: full document scan — find any currency-prefixed amount (e.g. "RM 18.00" in Grab receipts)
  // Scan bottom-to-top so the last currency-amount in the doc is preferred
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

// ─── Merchant Name ────────────────────────────────────────────────────────────

const SKIP_PATTERNS = [
  /^\d+$/,                                            // pure numbers
  /^(\+?6?0?\d[\s\-\d]{7,})$/,                       // phone numbers
  /^\d{1,2}[\/\-\.]\d{1,2}[\/\-\.]\d{2,4}/,         // dates
  /^(receipt|invoice|bill|tax invoice|cashier|cashier\s+no|operator|terminal)/i,
  /^(tel|phone|fax|email|website|www|http)/i,
  /^(thank you|thank\s+u|please come again|have a nice day)/i,
  /^(gst|sst|reg|registration|no\.|ref|ref\.|reference)/i,
  /^[*\-=_]{3,}$/,                                   // separator lines
  /^\s*$/,                                            // empty
];

// Regex to detect a line that looks like a registered company name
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

  // Pass 1: look for a line containing a company suffix — highest confidence
  for (let i = 0; i < searchLines.length; i++) {
    const trimmed = searchLines[i].trim();
    if (!isMeaningfulLine(trimmed)) continue;
    if (COMPANY_SUFFIX_RE.test(trimmed)) {
      // Try to prepend the previous meaningful line as the company's trade name
      // e.g. "ABC Trading\nSdn Bhd" → "ABC Trading Sdn Bhd"
      if (i > 0) {
        const prev = searchLines[i - 1].trim();
        if (isMeaningfulLine(prev) && !COMPANY_SUFFIX_RE.test(prev) && prev.length <= 60) {
          return `${prev} ${trimmed}`.trim();
        }
      }
      return trimmed;
    }
  }

  // Pass 2: fall back to first 1–2 meaningful lines from the top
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

// ─── Currency Table ───────────────────────────────────────────────────────────

export const CURRENCIES = [
  { code: 'MYR', symbol: 'RM',  name: 'Malaysian Ringgit' },
  { code: 'USD', symbol: '$',   name: 'US Dollar' },
  { code: 'SGD', symbol: 'S$',  name: 'Singapore Dollar' },
  { code: 'THB', symbol: '฿',   name: 'Thai Baht' },
  { code: 'IDR', symbol: 'Rp',  name: 'Indonesian Rupiah' },
  { code: 'JPY', symbol: '¥',   name: 'Japanese Yen' },
  { code: 'EUR', symbol: '€',   name: 'Euro' },
  { code: 'GBP', symbol: '£',   name: 'British Pound' },
  { code: 'VND', symbol: '₫',   name: 'Vietnamese Dong' },
  { code: 'AUD', symbol: 'A$',  name: 'Australian Dollar' },
  { code: 'CNY', symbol: '¥',   name: 'Chinese Yuan' },
  { code: 'BND', symbol: 'B$',  name: 'Brunei Dollar' },
  { code: 'PHP', symbol: '₱',   name: 'Philippine Peso' },
  { code: 'KRW', symbol: '₩',   name: 'South Korean Won' },
  { code: 'MMK', symbol: 'K',   name: 'Myanmar Kyat' },
] as const;

export type CurrencyCode = typeof CURRENCIES[number]['code'];

export function currencySymbol(code: string): string {
  return CURRENCIES.find(c => c.code === code)?.symbol ?? code;
}

// ─── Transaction Category ─────────────────────────────────────────────────────

export const RECEIPT_CATEGORIES = [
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

export type ReceiptCategory = typeof RECEIPT_CATEGORIES[number];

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
    pattern: /grab|gojek|taxi|uber|lyft|bus|train|ktm|lrt|mrt|flight|airline|petrol|fuel|diesel|toll|parking|car\s*park|car\s*rental|airport|grab\s*car|grab\s*e[\s\-]?receipt|e[\s\-]?hailing|myrapid|petronas|shell|petron|bhp\s*petrol|caltex|tyre|tire|battery|brake|wiper|engine\s*oil|motor\s*oil|lubricant|fluid|workshop|auto\s*service|car\s*service|service\s*centre|service\s*center|mechanic|automotive|spare\s*part|spare\s*parts|tinted|car\s*wash|carwash|windscreen|absorber|alignment|balancing|transmission|radiator|alternator|timing\s*belt|exhaust|muffler|rim|alloy/i,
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
  const searchText = `${merchantName} ${ocrText}`;
  for (const rule of CATEGORY_RULES) {
    if (rule.pattern.test(searchText)) return rule.category;
  }
  return 'Other';
}

// ─── OCR Hash ─────────────────────────────────────────────────────────────────

// Compute a stable fingerprint from OCR text to detect duplicate receipts
export function computeOcrHash(rawOcrText: string): string {
  if (!rawOcrText || rawOcrText.trim().length < 10) return '';
  const normalized = rawOcrText.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 600);
  let h = 0;
  for (let i = 0; i < normalized.length; i++) {
    h = Math.imul(31, h) + normalized.charCodeAt(i) | 0;
  }
  return Math.abs(h).toString(36);
}

// ─── Invoice / Receipt Number Extractor ──────────────────────────────────────

// Words that look like a captured value but are actually labels — skip them
const INVOICE_LABEL_WORDS = /^(number|no|ref|receipt|invoice|order|reference)$/i;

// Extracts the invoice or receipt number from OCR text.
// Handles both "Invoice number JQRYSTCH-0010" (same line) and label-then-value on next line.
function extractInvoiceNumber(ocrText: string): string {
  // Same-line patterns: optional "number/no/#/:" between label and value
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

  // Multi-line: label alone on one line, value on the next line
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

// ─── Brand Name Overrides ─────────────────────────────────────────────────────

// Brands whose merchant name should be "BrandName [InvoiceNumber]"
const BRAND_OVERRIDES: { pattern: RegExp; brand: string }[] = [
  { pattern: /\banthropicr?\b/i, brand: 'Anthropic' },
  { pattern: /\railway\.app\b|\brailway\b/i, brand: 'Railway' },
];

// Brands with a fixed merchant name (no invoice suffix)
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
  const amount   = extractAmount(lines, currency);

  // Apply brand overrides — check full OCR text for known brand keywords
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

// ─── Display Helpers ──────────────────────────────────────────────────────────

function addThousandSeparators(numStr: string): string {
  const [integer, decimal] = numStr.split('.');
  const formatted = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimal !== undefined ? `${formatted}.${decimal}` : formatted;
}

export function formatCurrency(amount: number, currency = 'MYR'): string {
  const prefix = currencySymbol(currency);
  return `${prefix} ${addThousandSeparators(amount.toFixed(2))}`;
}

/**
 * Group an array of receipts by currency and return a display string
 * e.g. "₫ 37,965,782.00 · RM 18.00"
 */
export function formatReceiptTotals(receipts: { amount: number; currency: string }[]): string {
  const totals: Record<string, number> = {};
  for (const r of receipts) {
    totals[r.currency] = (totals[r.currency] ?? 0) + r.amount;
  }
  return Object.entries(totals)
    .map(([currency, amount]) => formatCurrency(amount, currency))
    .join(' · ');
}

/** Format a number for display in an amount input field: 999,999,999.00 */
export function formatAmountInput(amount: number): string {
  return addThousandSeparators(amount.toFixed(2));
}

export function formatDate(isoDate: string): string {
  if (!isoDate) return '-';
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}-${m}-${y}`;
}

/** Convert YYYY-MM-DD → DD-MM-YYYY for display in form inputs */
export function isoToDisplay(isoDate: string): string {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-');
  if (!y || !m || !d) return isoDate;
  return `${d}-${m}-${y}`;
}

/** Convert DD-MM-YYYY (user input) → YYYY-MM-DD for storage */
export function displayToIso(displayDate: string): string {
  if (!displayDate) return '';
  const parts = displayDate.trim().split('-');
  if (parts.length !== 3) return displayDate;
  const [d, m, y] = parts;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

export function todayIso(): string {
  return new Date().toISOString().split('T')[0];
}

export function todayDisplay(): string {
  return isoToDisplay(todayIso());
}

const MONTH_NAMES = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];
const MONTH_SHORT = [
  'Jan','Feb','Mar','Apr','May','Jun',
  'Jul','Aug','Sep','Oct','Nov','Dec',
];

export function getMonthRange(year: number, month: number): { dateFrom: string; dateTo: string; label: string } {
  const mm = String(month).padStart(2, '0');
  const dateFrom = `${year}-${mm}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const dateTo = `${year}-${mm}-${String(lastDay).padStart(2, '0')}`;
  return { dateFrom, dateTo, label: `${MONTH_NAMES[month - 1]} ${year}` };
}

export function getWeekRange(isoDate: string): { dateFrom: string; dateTo: string; label: string } {
  const d = new Date(isoDate + 'T00:00:00');
  const dow = d.getDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(d);
  monday.setDate(d.getDate() + diffToMon);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);

  const fmt = (dt: Date): string => dt.toISOString().split('T')[0];
  const short = (dt: Date): string => `${dt.getDate()} ${MONTH_SHORT[dt.getMonth()]}`;

  const jan1 = new Date(monday.getFullYear(), 0, 1);
  const weekNum = Math.ceil(((monday.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);

  const label = `Week ${weekNum} · ${short(monday)}–${short(sunday)} ${sunday.getFullYear()}`;
  return { dateFrom: fmt(monday), dateTo: fmt(sunday), label };
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
