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
};

// Matches any currency prefix (e.g. "RM", "USD", "$")
const CURRENCY_RE = /(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|\$|€|£|¥|₫|฿)/i;

// Matches currency prefix immediately followed by an amount
const CURRENCY_AMOUNT_RE = /(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|\$|€|£|¥|₫|฿)\s*([\d,]+\.?\d{0,2})/i;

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
  /total\s+to\s+pay/i,
  /total\s+due/i,
  /total\s+bill/i,
  /bill\s+total/i,
  /net\s+total/i,
  /nett\s+total/i,
  /jumlah\s+keseluruhan/i,
  /jumlah\s+bayar/i,
  /jumlah\s+dibayar/i,
  /amaun\s+bayar/i,
  /amaun\s+terimaan/i,
  /bayaran\s+akhir/i,
  /total\s+sales/i,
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

// Matches currency symbol AFTER the number: "850,000 VND" | "1,200,000₫"
const CURRENCY_SUFFIX_RE = /([\d,]+(?:\.\d{1,2})?)\s*(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|\$|€|£|¥|₫|฿)/i;

// Extract an amount from a single line — tries currency-prefixed, then suffix, then bare decimal, then whole numbers
function amountFromLine(line: string): number {
  // Currency-prefixed: RM 45.50  |  $ 100.00
  const withCurrency = line.match(CURRENCY_AMOUNT_RE);
  if (withCurrency) {
    const a = parseAmt(withCurrency[1]);
    if (a > 0) return a;
  }
  // Currency-suffixed: 850,000 VND  |  1,200,000₫
  const withSuffix = line.match(CURRENCY_SUFFIX_RE);
  if (withSuffix) {
    const a = parseAmt(withSuffix[1]);
    if (a > 0) return a;
  }
  // Bare decimal (exactly 2 d.p.): 45.50
  const bare = line.match(/\b([\d,]+\.\d{2})\b/);
  if (bare) {
    const a = parseAmt(bare[1]);
    if (a > 0) return a;
  }
  // Bare whole number with comma-thousand separators: 850,000 (VND/IDR style)
  const bareWhole = line.match(/\b(\d{1,3}(?:,\d{3})+)\b/);
  if (bareWhole) {
    const a = parseAmt(bareWhole[1]);
    if (a > 0) return a;
  }
  return 0;
}

// Search bottom-to-top for a keyword match and return its associated amount
function scanForTotal(lines: string[], keywords: RegExp[]): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!keywords.some(kw => kw.test(line))) continue;

    // Amount on the same line (e.g., "TOTAL    RM 45.50")
    const sameLineAmt = amountFromLine(line);
    if (sameLineAmt > 0) return sameLineAmt;

    // Amount on the next line below
    if (i + 1 < lines.length) {
      const a = amountFromLine(lines[i + 1]);
      if (a > 0) return a;
    }

    // Amount on the line above (uncommon)
    if (i > 0) {
      const a = amountFromLine(lines[i - 1]);
      if (a > 0) return a;
    }
  }
  return 0;
}

function extractAmount(lines: string[]): number {
  // Tier 1: explicit grand/final total labels
  const t1 = scanForTotal(lines, TOTAL_T1);
  if (t1 > 0) return t1;

  // Tier 2: plain "total" — but NOT subtotal lines
  const plainTotalLines = lines.map((line, i) => ({ line, i })).filter(({ line }) => {
    const l = line.toLowerCase();
    return /\btotal\b/.test(l) && !/\bsub/.test(l);
  });
  if (plainTotalLines.length > 0) {
    // Pick the bottommost plain-total line
    const { line, i } = plainTotalLines[plainTotalLines.length - 1];
    const a = amountFromLine(line)
      || (i + 1 < lines.length ? amountFromLine(lines[i + 1]) : 0)
      || (i > 0 ? amountFromLine(lines[i - 1]) : 0);
    if (a > 0) return a;
  }

  // Tier 3: subtotal (last resort before fallback)
  const t3 = scanForTotal(lines, [/sub\s*total/i, /subtotal/i]);
  if (t3 > 0) return t3;

  // Fallback 1: largest currency-associated amount in the document (prefix or suffix)
  let maxAmount = 0;
  for (const line of lines) {
    // Currency prefix: RM/$ etc. before number
    for (const hit of line.matchAll(
      /(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|\$|€|£|¥|₫|฿)\s*([\d,]+(?:\.\d{1,2})?)/gi
    )) {
      const a = parseAmt(hit[1]);
      if (a > maxAmount) maxAmount = a;
    }
    // Currency suffix: number before VND/₫ etc.
    for (const hit of line.matchAll(
      /([\d,]+(?:\.\d{1,2})?)\s*(?:rm|myr|vnd|thb|sgd|jpy|idr|usd|\$|€|£|¥|₫|฿)/gi
    )) {
      const a = parseAmt(hit[1]);
      if (a > maxAmount) maxAmount = a;
    }
  }
  if (maxAmount > 0) return maxAmount;

  // Fallback 2: largest bare decimal (2 d.p.) or comma-thousand whole number
  for (const line of lines) {
    for (const hit of line.matchAll(/([\d,]+\.\d{2})\b/g)) {
      const a = parseAmt(hit[1]);
      if (a > maxAmount) maxAmount = a;
    }
    for (const hit of line.matchAll(/\b(\d{1,3}(?:,\d{3})+)\b/g)) {
      const a = parseAmt(hit[1]);
      if (a > maxAmount) maxAmount = a;
    }
  }
  return maxAmount;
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

function isMeaningfulLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length < 2) return false;
  for (const pattern of SKIP_PATTERNS) {
    if (pattern.test(trimmed)) return false;
  }
  return true;
}

function extractMerchantName(lines: string[]): string {
  const candidates: string[] = [];
  for (const line of lines.slice(0, Math.min(8, lines.length))) {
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
    pattern: /hotel|motel|hostel|accommodation|room|lodge|inn|resort|chalet|suite|airbnb|penginapan|bilik|homestay|villa|apartment\s*stay|serviced\s*apartment/i,
  },
  {
    category: 'Transport & Fuel',
    pattern: /grab|taxi|uber|lyft|bus|train|ktm|lrt|mrt|flight|airline|petrol|fuel|diesel|toll|parking|car\s*park|car\s*rental|airport|grab\s*car|e-hailing|myrapid|petronas|shell|petron|bhp\s*petrol|caltex/i,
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

// ─── Main Parser ─────────────────────────────────────────────────────────────

export function parseReceiptText(ocrText: string): ParsedReceiptData {
  const lines = ocrText
    .split('\n')
    .map(l => l.trim())
    .filter(l => l.length > 0);

  const date         = extractDate(lines);
  const merchantName = extractMerchantName(lines);
  const amount       = extractAmount(lines);
  const currency     = extractCurrency(lines, TOTAL_KEYWORDS);
  const description  = categorizeReceipt(merchantName, ocrText);

  return { date, merchantName, description, amount, currency };
}

// ─── Display Helpers ──────────────────────────────────────────────────────────

function addThousandSeparators(numStr: string): string {
  const [integer, decimal] = numStr.split('.');
  const formatted = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return decimal !== undefined ? `${formatted}.${decimal}` : formatted;
}

export function formatCurrency(amount: number, currency = 'MYR'): string {
  const prefix = currency === 'MYR' ? 'RM' : currency;
  return `${prefix} ${addThousandSeparators(amount.toFixed(2))}`;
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

export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}
