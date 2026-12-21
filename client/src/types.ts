export interface ServerReceipt {
  id: number;
  sourceId: number;
  date: string;
  merchantName: string;
  description: string;
  amount: number;
  currency: string;
  imageUri: string;
  cloudinaryUrl: string;
  ocrHash: string;
  rawOcrText: string;
  status: string;
  syncedAt: string;
  deviceCreatedAt: string;
  tripId: number | null;
  localId: number | null;
  trip?: { id: number; description: string; dateFrom: string; dateTo: string } | null;
  localPeriod?: { id: number; description: string; periodType: string; dateFrom: string; dateTo: string } | null;
}

export interface ServerTrip {
  id: number;
  sourceId: number;
  description: string;
  tripType: string; // "oversea" | "others"
  dateFrom: string;
  dateTo: string;
  receiptCount: number;
  totals: Record<string, number>;
}

export interface ServerLocalPeriod {
  id: number;
  sourceId: number;
  description: string;
  periodType: string;
  dateFrom: string;
  dateTo: string;
  receiptCount: number;
  totals: Record<string, number>;
}

export interface Stats {
  totalCount: number;
  totalAmount: number;
  thisMonthCount: number;
  thisMonthAmount: number;
  avgAmount: number;
  byCurrency: Record<string, number>;
  byStatus: Record<string, number>;
  byMonth: { month: string; count: number; total: number }[];
  topMerchants: { merchant_name: string; count: number; total: number }[];
  syncLog: { id: number; syncedAt: string; count: number; clientVersion: string }[];
}

export interface VersionInfo {
  version: string;
  releaseNotes: string;
  downloadUrl: string;
  mandatory: boolean;
}

export type SortField = 'date' | 'merchantName' | 'description' | 'amount' | 'syncedAt';
export type SortOrder = 'asc' | 'desc';
