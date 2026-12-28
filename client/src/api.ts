import type { ServerReceipt, ServerTrip, ServerLocalPeriod, Stats, VersionInfo } from './types';

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, options);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export async function getReceipts(params?: {
  sort?: string;
  order?: 'asc' | 'desc';
  q?: string;
  currency?: string;
  status?: string;
  tripId?: number;
  localId?: number;
}): Promise<{ receipts: ServerReceipt[]; total: number }> {
  const qs = new URLSearchParams();
  if (params?.sort)     qs.set('sort',     params.sort);
  if (params?.order)    qs.set('order',    params.order);
  if (params?.q)        qs.set('q',        params.q);
  if (params?.currency) qs.set('currency', params.currency);
  if (params?.status)   qs.set('status',   params.status);
  if (params?.tripId)   qs.set('tripId',   String(params.tripId));
  if (params?.localId)  qs.set('localId',  String(params.localId));
  const query = qs.toString() ? `?${qs}` : '';
  return apiFetch(`/receipts${query}`);
}

export async function getTrips(): Promise<{ trips: ServerTrip[] }> {
  return apiFetch('/trips');
}

export async function getTripReceipts(id: number): Promise<{ trip: ServerTrip & { receipts: ServerReceipt[] } }> {
  return apiFetch(`/trips/${id}/receipts`);
}

export async function createTrip(data: { description: string; tripType: string; dateFrom: string; dateTo: string }): Promise<{ trip: ServerTrip }> {
  return apiFetch('/trips', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

export async function updateTrip(id: number, data: { description: string; tripType: string; dateFrom: string; dateTo: string }): Promise<{ trip: ServerTrip }> {
  return apiFetch(`/trips/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

export async function deleteTrip(id: number): Promise<void> {
  await apiFetch(`/trips/${id}`, { method: 'DELETE' });
}

export async function getLocalPeriods(): Promise<{ localPeriods: ServerLocalPeriod[] }> {
  return apiFetch('/local-periods');
}

export async function getLocalPeriodReceipts(id: number): Promise<{ localPeriod: ServerLocalPeriod & { receipts: ServerReceipt[] } }> {
  return apiFetch(`/local-periods/${id}/receipts`);
}

export async function createLocalPeriod(data: { description: string; periodType: string; dateFrom: string; dateTo: string }): Promise<{ localPeriod: ServerLocalPeriod }> {
  return apiFetch('/local-periods', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

export async function updateLocalPeriod(id: number, data: { description: string; periodType: string; dateFrom: string; dateTo: string }): Promise<{ localPeriod: ServerLocalPeriod }> {
  return apiFetch(`/local-periods/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

export async function deleteLocalPeriod(id: number): Promise<void> {
  await apiFetch(`/local-periods/${id}`, { method: 'DELETE' });
}

export async function assignReceipt(id: number, type: 'trip' | 'local' | 'unassigned', refId?: number): Promise<{ receipt: ServerReceipt }> {
  return apiFetch(`/receipts/${id}/assign`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type, refId }),
  });
}

export async function getReceiptById(id: number): Promise<ServerReceipt> {
  return apiFetch(`/receipts/${id}`);
}

export async function updateReceipt(id: number, data: { date?: string; merchantName?: string; description?: string; amount?: number; currency?: string }): Promise<{ receipt: ServerReceipt }> {
  return apiFetch(`/receipts/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
}

export async function deleteReceipt(id: number): Promise<void> {
  await apiFetch(`/receipts/${id}`, { method: 'DELETE' });
}

export async function deleteReceipts(ids: number[]): Promise<{ deleted: number }> {
  return apiFetch('/receipts', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
}

export async function getStats(): Promise<Stats> {
  return apiFetch('/stats');
}

export async function getVersion(): Promise<VersionInfo> {
  return apiFetch('/version');
}

export async function updateVersion(data: VersionInfo): Promise<void> {
  await apiFetch('/version', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
}

const CHUNK_SIZE = 5 * 1024 * 1024; // 5 MB chunks

export async function uploadApk(
  file: File,
  onProgress?: (pct: number) => void,
): Promise<{ filename: string; downloadUrl: string }> {
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const chunk = file.slice(start, start + CHUNK_SIZE);
    const form = new FormData();
    form.append('chunk', chunk, file.name);
    form.append('filename', file.name);
    form.append('chunkIndex', String(i));
    form.append('totalChunks', String(totalChunks));
    const res = await fetch('/api/downloads/upload-chunk', { method: 'POST', body: form });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(err.error || `HTTP ${res.status}`);
    }
    onProgress?.(Math.round(((i + 1) / totalChunks) * 90));
  }

  const res = await fetch('/api/downloads/upload-complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename: file.name, totalChunks }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  onProgress?.(100);
  return res.json();
}

export async function importReceiptFile(
  file: File,
  ocrApiKey?: string,
): Promise<{ receipt: ServerReceipt; ocrText: string; duplicate: ServerReceipt | null }> {
  const form = new FormData();
  form.append('file', file);
  const headers: Record<string, string> = {};
  if (ocrApiKey) headers['X-OCR-Key'] = ocrApiKey;
  const res = await fetch('/api/import', { method: 'POST', headers, body: form });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}
