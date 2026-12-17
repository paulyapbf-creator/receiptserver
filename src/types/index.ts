export interface Receipt {
  id: number;
  date: string;           // ISO date string YYYY-MM-DD
  merchantName: string;
  description: string;
  amount: number;
  currency: string;       // ISO currency code e.g. "MYR", "USD"
  imageUri: string;
  cloudinaryUrl: string;  // remote image URL after ImgBB upload
  ocrHash: string;        // fingerprint of rawOcrText for duplicate detection
  rawOcrText: string;
  createdAt: string;
  updatedAt: string;
  tripId: number | null;
  localId: number | null;
  customerId: number | null;
  customerName: string;   // denormalised for display without joins
}

export interface Customer {
  id: number;
  name: string;
  createdAt: string;
}

export interface Trip {
  id: number;
  description: string;
  dateFrom: string;   // YYYY-MM-DD
  dateTo: string;     // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export type LocalPeriodType = 'month' | 'week' | 'adhoc';

export interface LocalPeriod {
  id: number;
  description: string;
  periodType: LocalPeriodType;
  dateFrom: string;   // YYYY-MM-DD
  dateTo: string;     // YYYY-MM-DD
  createdAt: string;
  updatedAt: string;
}

export type SortField = 'date' | 'merchantName' | 'description' | 'amount';
export type SortOrder = 'asc' | 'desc';

export interface SortConfig {
  field: SortField;
  order: SortOrder;
}

export type { ReceiptCategory, CurrencyCode } from '../utils/receiptParser';
export type OcrProvider = 'google' | 'claude' | 'gemini' | 'ocrspace';

export interface AppSettings {
  hostUrl: string;
  googleVisionApiKey: string;
  claudeApiKey: string;
  geminiApiKey: string;
  ocrSpaceApiKey: string;
  selectedOcrProvider: OcrProvider;
  imgbbApiKey: string;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  currentVersion: string;
  latestVersion?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  mandatory?: boolean;
  error?: string;
}

export interface ParsedReceiptData {
  date: string;
  merchantName: string;
  description: string;
  amount: number;
  currency?: string;   // e.g. "MYR", "USD", "SGD"
}

export type RootStackParamList = {
  MainTabs: undefined;
  ReceiptForm: {
    receiptId?: number;
    preFilledData?: Partial<ParsedReceiptData & { imageUri?: string; rawOcrText?: string }>;
  };
  TripForm: { tripId?: number };
  TripReceiptSelector: { tripId: number };
  LocalForm: { localId?: number };
  LocalReceiptSelector: { localId: number };
};

export type MainTabParamList = {
  Home: undefined;
  Trips: undefined;
  Local: undefined;
  Scan: undefined;
  Import: undefined;
  Settings: undefined;
};
