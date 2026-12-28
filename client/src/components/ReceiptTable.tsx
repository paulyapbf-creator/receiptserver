import { useState, useMemo, useCallback } from 'react';
import type { ServerReceipt, SortField, SortOrder } from '../types';
import { deleteReceipts } from '../api';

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

export default function ReceiptTable({ receipts, selected, onSelect, onRefresh }: Props) {
  const [sortField, setSortField]   = useState<SortField>('date');
  const [sortOrder, setSortOrder]   = useState<SortOrder>('desc');
  const [search, setSearch]         = useState('');
  const [filterCurrency, setFilterCurrency] = useState('');
  const [filterStatus, setFilterStatus]     = useState('');
  const [page, setPage]             = useState(1);
  const [checkedIds, setCheckedIds] = useState<Set<number>>(new Set());
  const [deleting, setDeleting]     = useState(false);
  const PAGE_SIZE = 25;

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
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {paginated.length === 0 ? (
              <tr>
                <td colSpan={6} className="td text-center text-gray-400 py-12">
                  {search ? 'No receipts match your search.' : 'No receipts yet. Sync from the mobile app.'}
                </td>
              </tr>
            ) : (
              paginated.map(r => (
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
                    <input
                      type="checkbox"
                      checked={checkedIds.has(r.id)}
                      onChange={() => {}}
                      className="cursor-pointer"
                    />
                  </td>
                  <td className="td font-mono text-xs whitespace-nowrap">{formatDate(r.date)}</td>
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
                </tr>
              ))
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
