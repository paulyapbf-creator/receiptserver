import { useState, useMemo, useCallback, useEffect } from 'react';
import type { ServerReceipt, SortField, SortOrder, ServerTrip, ServerLocalPeriod } from '../types';
import { deleteReceipts, updateReceipt, assignReceipt, getTrips, getLocalPeriods } from '../api';
import { RECEIPT_CATEGORIES } from '../constants';

const CURRENCIES = ['MYR','USD','SGD','THB','IDR','JPY','EUR','GBP','VND','AUD','CNY','BND','PHP','KRW','MMK'];

// ─── Weekend & Malaysia Public Holiday Detection ───────────────────────────────
const DAY_NAMES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const MY_PUBLIC_HOLIDAYS = new Set<string>([
  // 2023
  '2023-01-01','2023-01-02','2023-01-22','2023-01-23','2023-01-24',
  '2023-04-21','2023-04-22','2023-05-01','2023-05-04','2023-05-18',
  '2023-06-05','2023-06-28','2023-06-29','2023-07-19',
  '2023-08-31','2023-09-16','2023-09-27','2023-09-28',
  '2023-11-13','2023-12-25',
  // 2024
  '2024-01-01','2024-02-10','2024-02-11','2024-02-12','2024-03-28',
  '2024-04-10','2024-04-11','2024-05-01','2024-05-22','2024-06-03',
  '2024-06-17','2024-07-07','2024-07-08','2024-08-31','2024-09-15',
  '2024-09-16','2024-10-31','2024-12-25',
  // 2025
  '2025-01-01','2025-01-29','2025-01-30','2025-03-28',
  '2025-03-31','2025-04-01','2025-05-01','2025-05-12','2025-06-02',
  '2025-06-07','2025-06-27','2025-08-31','2025-09-16','2025-09-05',
  '2025-10-20','2025-12-25',
  // 2026
  '2026-01-01','2026-02-17','2026-02-18','2026-03-18',
  '2026-03-20','2026-03-21','2026-05-01','2026-05-23','2026-05-27',
  '2026-06-01','2026-06-16','2026-08-31','2026-09-07','2026-09-16',
  '2026-11-08','2026-12-25',
]);

function getDateFlags(isoDate: string) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const d = new Date(isoDate + 'T00:00:00');
  const dayIndex = d.getDay();
  return {
    dayName: DAY_NAMES[dayIndex],
    weekend: dayIndex === 0 || dayIndex === 6,
    holiday: MY_PUBLIC_HOLIDAYS.has(isoDate),
  };
}

const STATUS_BADGE: Record<string, string> = {
  trip:       'bg-blue-100 text-blue-700',
  local:      'bg-green-100 text-green-700',
  unassigned: 'bg-gray-100 text-gray-500',
};

interface Props {
  receipts: ServerReceipt[];
  selected: ServerReceipt | null;
  onSelect: (r: ServerReceipt | null) => void;
  onRefresh: () => void;
  onUpdated: (r: ServerReceipt) => void;
}

interface EditState {
  id: number;
  date: string;
  merchantName: string;
  description: string;
  amount: string;
  currency: string;
  assignType: 'trip' | 'local' | 'unassigned';
  assignRefId: number | '';
  saving: boolean;
}

function formatCurrency(n: number, currency = 'MYR') {
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(iso: string) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

const COLS: { key: SortField; label: string; align?: string }[] = [
  { key: 'date',        label: 'Date' },
  { key: 'merchantName',label: 'Merchant' },
  { key: 'description', label: 'Category' },
  { key: 'amount',      label: 'Amount', align: 'right' },
  { key: 'syncedAt',    label: 'Synced At' },
];

export default function ReceiptTable({ receipts, selected, onSelect, onRefresh, onUpdated }: Props) {
  const [sortField, setSortField]   = useState<SortField>('date');
  const [sortOrder, setSortOrder]   = useState<SortOrder>('desc');
  const [search, setSearch]         = useState('');
  const [filterCurrency, setFilterCurrency] = useState('');
  const [filterStatus, setFilterStatus]     = useState('');
  const [page, setPage]             = useState(1);
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set());
  const [deleting, setDeleting]     = useState(false);
  const [editState, setEditState]   = useState<EditState | null>(null);
  const [trips, setTrips]           = useState<ServerTrip[]>([]);
  const [locals, setLocals]         = useState<ServerLocalPeriod[]>([]);
  const PAGE_SIZE = 25;

  // Load trips & locals once when any edit is opened
  useEffect(() => {
    if (editState && trips.length === 0 && locals.length === 0) {
      Promise.all([getTrips(), getLocalPeriods()])
        .then(([t, l]) => { setTrips(t.trips); setLocals(l.localPeriods); });
    }
  }, [editState]);

  // Distinct currency list from loaded receipts
  const currencies = useMemo(() => {
    const s = new Set(receipts.map(r => r.currency).filter(Boolean));
    return Array.from(s).sort();
  }, [receipts]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(o => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
    setPage(1);
  };

  const filtered = useMemo(() => {
    return receipts.filter(r => {
      const q = search.toLowerCase();
      if (q && !r.merchantName.toLowerCase().includes(q) && !r.description.toLowerCase().includes(q) && !r.date.includes(q)) return false;
      if (filterCurrency && r.currency !== filterCurrency) return false;
      if (filterStatus   && (r.status || 'unassigned') !== filterStatus) return false;
      return true;
    });
  }, [receipts, search, filterCurrency, filterStatus]);

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortField) {
        case 'date':         cmp = a.date.localeCompare(b.date); break;
        case 'merchantName': cmp = a.merchantName.localeCompare(b.merchantName); break;
        case 'description':  cmp = a.description.localeCompare(b.description); break;
        case 'amount':       cmp = a.amount - b.amount; break;
        case 'syncedAt':     cmp = a.syncedAt.localeCompare(b.syncedAt); break;
      }
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [filtered, sortField, sortOrder]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const paginated = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const totalsByCurrency = useMemo(() => {
    const m: Record<string, number> = {};
    for (const r of filtered) m[r.currency] = (m[r.currency] || 0) + r.amount;
    return m;
  }, [filtered]);

  // Detect duplicates across ALL receipts (same date+merchant+amount+currency)
  const duplicateIds = useMemo(() => {
    const seen = new Map<string, number[]>();
    for (const r of receipts) {
      const key = `${r.date}|${r.merchantName.toLowerCase()}|${r.amount}|${r.currency}`;
      const group = seen.get(key) ?? [];
      group.push(r.id);
      seen.set(key, group);
    }
    const ids = new Set<number>();
    for (const group of seen.values()) {
      if (group.length > 1) group.forEach(id => ids.add(id));
    }
    return ids;
  }, [receipts]);

  const exportCsv = useCallback(() => {
    const header = 'ID,Date,Merchant,Category,Currency,Amount,Status,Assignment,Synced At\n';
    const rows = sorted.map(r => {
      const assign = r.trip?.description || r.localPeriod?.description || '';
      return [r.id, r.date, `"${r.merchantName}"`, `"${r.description}"`, r.currency, r.amount.toFixed(2), r.status || 'unassigned', `"${assign}"`, r.syncedAt].join(',');
    });
    const blob = new Blob([header + rows.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `receipts_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
  }, [sorted]);

  const pageIds = useMemo(() => paginated.map(r => r.id), [paginated]);
  const allPageChecked = pageIds.length > 0 && pageIds.every(id => checkedIds.has(id));
  const somePageChecked = pageIds.some(id => checkedIds.has(id));

  const toggleRow = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setCheckedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setCheckedIds(prev => {
      const next = new Set(prev);
      if (allPageChecked) {
        pageIds.forEach(id => next.delete(id));
      } else {
        pageIds.forEach(id => next.add(id));
      }
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    if (checkedIds.size === 0) return;
    if (!confirm(`Delete ${checkedIds.size} receipt${checkedIds.size !== 1 ? 's' : ''}? This cannot be undone.`)) return;
    setDeleting(true);
    try {
      await deleteReceipts(Array.from(checkedIds));
      setCheckedIds(new Set());
      onRefresh();
    } finally {
      setDeleting(false);
    }
  };

  const startEdit = (r: ServerReceipt, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditState({
      id: r.id,
      date: r.date,
      merchantName: r.merchantName,
      description: r.description || '',
      amount: r.amount.toFixed(2),
      currency: r.currency,
      assignType: (r.status as 'trip' | 'local' | 'unassigned') || 'unassigned',
      assignRefId: r.tripId ?? r.localId ?? '',
      saving: false,
    });
  };

  const handleSaveEdit = async () => {
    if (!editState) return;
    setEditState(s => s ? { ...s, saving: true } : s);
    try {
      const { receipt: updated } = await updateReceipt(editState.id, {
        date:         editState.date,
        merchantName: editState.merchantName,
        description:  editState.description,
        amount:       parseFloat(editState.amount) || 0,
        currency:     editState.currency,
      });
      // Save assignment if changed
      const { receipt: final } = await assignReceipt(
        editState.id,
        editState.assignType,
        editState.assignRefId || undefined,
      );
      onUpdated(final ?? updated);
      setEditState(null);
    } catch {
      setEditState(s => s ? { ...s, saving: false } : s);
    }
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <span className="text-gray-300 ml-1">↕</span>;
    return <span className="text-primary-700 ml-1">{sortOrder === 'asc' ? '↑' : '↓'}</span>;
  };

  return (
    <div className="card overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-3 border-b border-gray-200 flex flex-wrap gap-3 items-center">
        <input
          type="search"
          placeholder="Search merchant, category, date..."
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          className="input flex-1 min-w-48"
        />
        <select value={filterCurrency} onChange={e => { setFilterCurrency(e.target.value); setPage(1); }} className="input w-auto">
          <option value="">All currencies</option>
          {currencies.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setPage(1); }} className="input w-auto">
          <option value="">All status</option>
          <option value="trip">Trip</option>
          <option value="local">Local</option>
          <option value="unassigned">Unassigned</option>
        </select>
        <div className="flex items-center gap-2 text-sm text-gray-500 flex-wrap">
          <span>{filtered.length} receipts</span>
          {Object.entries(totalsByCurrency).map(([cur, total]) => (
            <span key={cur} className="font-medium text-primary-800">{cur} {total.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          ))}
        </div>
        {checkedIds.size > 0 && (
          <button
            onClick={handleDeleteSelected}
            disabled={deleting}
            className="btn-secondary text-red-600 border-red-300 hover:bg-red-50 disabled:opacity-50"
          >
            {deleting ? 'Deleting…' : `Delete ${checkedIds.size}`}
          </button>
        )}
        <button onClick={exportCsv} className="btn-secondary">↓ CSV</button>
        <a href="/api/receipts/export/csv" download className="btn-secondary">↓ Full CSV</a>
        <button onClick={onRefresh} className="btn-secondary" title="Refresh">↺</button>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="th w-8">
                <input
                  type="checkbox"
                  checked={allPageChecked}
                  ref={el => { if (el) el.indeterminate = somePageChecked && !allPageChecked; }}
                  onChange={toggleAll}
                  className="cursor-pointer"
                />
              </th>
              {COLS.map(col => (
                <th
                  key={col.key}
                  onClick={() => handleSort(col.key)}
                  className={`th cursor-pointer hover:bg-gray-100 transition-colors ${
                    col.align === 'right' ? 'text-right' : ''
                  }`}
                >
                  {col.label}<SortIcon field={col.key} />
                </th>
              ))}
              <th className="th w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {paginated.length === 0 ? (
              <tr>
                <td colSpan={7} className="td text-center text-gray-400 py-12">
                  {search ? 'No receipts match your search.' : 'No receipts yet. Sync from the mobile app.'}
                </td>
              </tr>
            ) : (
              paginated.map(r => {
                const isEditing = editState?.id === r.id;
                return isEditing ? (
                  <tr key={r.id} className="bg-blue-50 border-l-2 border-l-blue-500">
                    <td className="td w-8" />
                    <td className="td" colSpan={5}>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 items-end">
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Date</label>
                          <input type="date" className="input text-xs py-1" value={editState.date}
                            onChange={e => setEditState(s => s ? { ...s, date: e.target.value } : s)} />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Merchant</label>
                          <input type="text" className="input text-xs py-1" value={editState.merchantName}
                            onChange={e => setEditState(s => s ? { ...s, merchantName: e.target.value } : s)} />
                        </div>
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Category</label>
                          <select className="input text-xs py-1" value={editState.description}
                            onChange={e => setEditState(s => s ? { ...s, description: e.target.value } : s)}>
                            <option value="">— None —</option>
                            {RECEIPT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </div>
                        <div className="flex gap-1">
                          <div className="flex-1">
                            <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Amount</label>
                            <input type="number" step="0.01" min="0" className="input text-xs py-1" value={editState.amount}
                              onChange={e => setEditState(s => s ? { ...s, amount: e.target.value } : s)} />
                          </div>
                          <div className="w-20">
                            <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Currency</label>
                            <select className="input text-xs py-1" value={editState.currency}
                              onChange={e => setEditState(s => s ? { ...s, currency: e.target.value } : s)}>
                              {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                          </div>
                        </div>
                      </div>
                      {/* Assignment row */}
                      <div className="mt-2 flex flex-wrap gap-2 items-end">
                        <div>
                          <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Assignment</label>
                          <div className="flex gap-1">
                            {(['unassigned', 'trip', 'local'] as const).map(t => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => setEditState(s => s ? { ...s, assignType: t, assignRefId: '' } : s)}
                                className={`px-2 py-1 rounded text-xs font-medium border transition-colors ${
                                  editState.assignType === t
                                    ? 'bg-primary-700 text-white border-primary-700'
                                    : 'bg-white text-gray-600 border-gray-300 hover:border-primary-400'
                                }`}
                              >
                                {t === 'unassigned' ? 'Other' : t === 'trip' ? 'Oversea' : 'Local'}
                              </button>
                            ))}
                          </div>
                        </div>
                        {editState.assignType === 'trip' && (
                          <div className="flex-1 min-w-48">
                            <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Trip</label>
                            <select className="input text-xs py-1"
                              value={editState.assignRefId}
                              onChange={e => setEditState(s => s ? { ...s, assignRefId: e.target.value ? Number(e.target.value) : '' } : s)}>
                              <option value="">— Select trip —</option>
                              {trips.map(t => <option key={t.id} value={t.id}>{t.description}{t.dateFrom ? ` (${t.dateFrom})` : ''}</option>)}
                            </select>
                          </div>
                        )}
                        {editState.assignType === 'local' && (
                          <div className="flex-1 min-w-48">
                            <label className="text-[10px] text-gray-500 font-medium block mb-0.5">Local Period</label>
                            <select className="input text-xs py-1"
                              value={editState.assignRefId}
                              onChange={e => setEditState(s => s ? { ...s, assignRefId: e.target.value ? Number(e.target.value) : '' } : s)}>
                              <option value="">— Select period —</option>
                              {locals.map(l => <option key={l.id} value={l.id}>{l.description}{l.dateFrom ? ` (${l.dateFrom})` : ''}</option>)}
                            </select>
                          </div>
                        )}
                      </div>

                      <div className="flex gap-2 mt-2">
                        <button onClick={handleSaveEdit} disabled={editState.saving} className="btn-primary text-xs py-1 px-3">
                          {editState.saving ? 'Saving…' : 'Save'}
                        </button>
                        <button onClick={() => setEditState(null)} className="btn-secondary text-xs py-1 px-3">Cancel</button>
                      </div>
                    </td>
                    <td className="td w-8" />
                  </tr>
                ) : (
                  <tr
                    key={r.id}
                    onClick={() => onSelect(selected?.id === r.id ? null : r)}
                    className={`cursor-pointer transition-colors ${
                      checkedIds.has(r.id)
                        ? 'bg-red-50'
                        : selected?.id === r.id
                          ? 'bg-primary-50 border-l-2 border-l-primary-700'
                          : 'hover:bg-gray-50'
                    }`}
                  >
                    <td className="td w-8" onClick={e => toggleRow(r.id, e)}>
                      <input type="checkbox" checked={checkedIds.has(r.id)} onChange={() => {}} className="cursor-pointer" />
                    </td>
                    <td className="td font-mono text-xs whitespace-nowrap">
                      <div className="flex items-center gap-1 flex-wrap">
                        <span>{formatDate(r.date)}</span>
                        {(() => {
                          const f = getDateFlags(r.date);
                          if (!f) return null;
                          if (f.holiday) return <span className="px-1 py-0.5 rounded text-[10px] font-bold bg-red-500 text-white">{f.dayName}</span>;
                          if (f.weekend) return <span className="px-1 py-0.5 rounded text-[10px] font-bold bg-orange-500 text-white">{f.dayName}</span>;
                          return null;
                        })()}
                        {duplicateIds.has(r.id) && (
                          <span className="px-1 py-0.5 rounded text-[10px] font-bold bg-yellow-400 text-yellow-900">DUP</span>
                        )}
                      </div>
                    </td>
                    <td className="td font-medium max-w-48">
                      <span className="truncate block">{r.merchantName}</span>
                      <span className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium ${STATUS_BADGE[r.status || 'unassigned'] || STATUS_BADGE.unassigned}`}>
                        {r.status || 'unassigned'}
                      </span>
                    </td>
                    <td className="td text-gray-500 max-w-64">
                      <span className="truncate block">{r.description || '-'}</span>
                      {(r.trip || r.localPeriod) && (
                        <span className="truncate block text-xs text-gray-400">{r.trip?.description || r.localPeriod?.description}</span>
                      )}
                    </td>
                    <td className="td text-right font-semibold text-primary-800 whitespace-nowrap">
                      {formatCurrency(r.amount, r.currency)}
                    </td>
                    <td className="td text-gray-400 text-xs whitespace-nowrap">
                      {new Date(r.syncedAt).toLocaleDateString()}
                    </td>
                    <td className="td w-8 text-center" onClick={e => startEdit(r, e)}>
                      <button className="text-gray-300 hover:text-blue-500 transition-colors" title="Edit">✏️</button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="px-4 py-3 border-t border-gray-200 flex items-center justify-between text-sm">
          <span className="text-gray-500">
            Page {page} of {totalPages} ({sorted.length} total)
          </span>
          <div className="flex gap-1">
            <button
              onClick={() => setPage(1)}
              disabled={page === 1}
              className="btn-secondary px-2 py-1 text-xs disabled:opacity-40"
            >«</button>
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="btn-secondary px-2 py-1 text-xs disabled:opacity-40"
            >‹</button>
            <button
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page === totalPages}
              className="btn-secondary px-2 py-1 text-xs disabled:opacity-40"
            >›</button>
            <button
              onClick={() => setPage(totalPages)}
              disabled={page === totalPages}
              className="btn-secondary px-2 py-1 text-xs disabled:opacity-40"
            >»</button>
          </div>
        </div>
      )}
    </div>
  );
}
