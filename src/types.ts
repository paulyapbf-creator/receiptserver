export interface MobileReceipt {
  id: number;
  date: string;
  merchantName: string;
  description: string;
  amount: number;
  currency: string;
  imageUri: string;
  cloudinaryUrl?: string;
  ocrHash?: string;
  rawOcrText: string;
  createdAt: string;
  updatedAt: string;
  tripId?: number | null;
  localId?: number | null;
  status?: string;
  assignment?: {
    id: number;
    description: string;
    dateFrom?: string;
    dateTo?: string;
    periodType?: string;
  } | null;
}

export interface MobileTrip {
  id: number;
  description: string;
  dateFrom: string;
  dateTo: string;
  createdAt?: string;
}

export interface MobileLocalPeriod {
  id: number;
  description: string;
  periodType: string;
  dateFrom: string;
  dateTo: string;
  createdAt?: string;
}

export interface SyncPayload {
  receipts: MobileReceipt[];
  trips?: MobileTrip[];
  localPeriods?: MobileLocalPeriod[];
  exportedAt: string;
}

export interface SyncLog {
  id: number;
  syncedAt: string;
  count: number;
  clientVersion: string;
}
