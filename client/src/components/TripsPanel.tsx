import { useState, useEffect, useCallback } from 'react';
import {
  getTrips, getLocalPeriods, getTripReceipts, getLocalPeriodReceipts,
  createTrip, updateTrip, deleteTrip,
  createLocalPeriod, updateLocalPeriod, deleteLocalPeriod,
  getReceipts, assignReceipt,
} from '../api';
import type { ServerTrip, ServerLocalPeriod, ServerReceipt } from '../types';

function formatDate(iso: string) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatCurrency(n: number, currency = 'MYR') {
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function TotalsDisplay({ totals }: { totals: Record<string, number> }) {
  const entries = Object.entries(totals);
  if (entries.length === 0) return <span className="text-gray-400 text-xs">No receipts</span>;
  return (
    <div className="flex flex-wrap gap-2">
      {entries.map(([cur, total]) => (
        <span key={cur} className="font-semibold text-primary-800 text-sm">{formatCurrency(total, cur)}</span>
      ))}
    </div>
  );
}

// ── Receipt editor panel: view, assign, unassign ─────────────────────────────

interface ReceiptEditorProps {
  assignedIds: Set<number>;
  onSave: (toAssign: number[], toUnassign: number[]) => Promise<void>;
  onClose: () => void;
}

function ReceiptEditor({ assignedIds, onSave, onClose }: ReceiptEditorProps) {
  const [receipts, setReceipts] = useState<ServerReceipt[]>([]);
  const [loading, setLoading]   = useState(true);
  const [saving, setSaving]     = useState(false);
  const [q, setQ]               = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set(assignedIds));

  useEffect(() => {
    getReceipts()
      .then(r => setReceipts(r.receipts))
      .finally(() => setLoading(false));
  }, []);

  const filtered = receipts.filter(r => {
    if (!q) return true;
    const lq = q.toLowerCase();
    return r.merchantName.toLowerCase().includes(lq) || r.description.toLowerCase().includes(lq) || r.date.includes(lq);
  });

  // Selectable = already in this group OR unassigned
  const selectable = filtered.filter(r => assignedIds.has(r.id) || r.status === 'unassigned');

  const toggleOne = (id: number) => {
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  };

  const toggleAll = () => {
    const allIds = new Set(selectable.map(r => r.id));
    const allSelected = selectable.every(r => selected.has(r.id));
    setSelected(allSelected ? new Set() : allIds);
  };

  const handleSave = async () => {
    const toAssign   = [...selected].filter(id => !assignedIds.has(id));
    const toUnassign = [...assignedIds].filter(id => !selected.has(id));
    setSaving(true);
    await onSave(toAssign, toUnassign);
    setSaving(false);
  };

  const allChecked  = selectable.length > 0 && selectable.every(r => selected.has(r.id));
  const someChecked = selectable.some(r => selected.has(r.id)) && !allChecked;

  const toAssignCount   = [...selected].filter(id => !assignedIds.has(id)).length;
  const toUnassignCount = [...assignedIds].filter(id => !selected.has(id)).length;
  const hasChanges = toAssignCount > 0 || toUnassignCount > 0;

  return (
    <div className="border border-primary-200 rounded-lg bg-white mt-3 overflow-hidden shadow-sm">
      <div className="flex items-center justify-between px-3 py-2 bg-primary-50 border-b border-primary-100">
        <span className="text-xs font-semibold text-primary-800">Edit Receipts</span>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-sm">✕</button>
      </div>
      <div className="p-2 border-b border-gray-100">
        <input
          className="input text-sm py-1"
          placeholder="Search merchant, category, date..."
          value={q}
          onChange={e => setQ(e.target.value)}
          autoFocus
        />
      </div>
      <div className="max-h-72 overflow-y-auto divide-y divide-gray-50">
        {loading && <p className="text-gray-400 text-sm p-3 text-center">Loading...</p>}
        {!loading && filtered.length === 0 && <p className="text-gray-400 text-sm p-3 text-center">No receipts found</p>}
        {!loading && selectable.length > 0 && (
          <div className="flex items-center gap-3 px-3 py-2 bg-gray-50 border-b border-gray-100 cursor-pointer" onClick={toggleAll}>
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-gray-300 text-primary-700"
              checked={allChecked}
              ref={el => { if (el) el.indeterminate = someChecked; }}
              onChange={toggleAll}
              onClick={e => e.stopPropagation()}
            />
            <span className="text-xs text-gray-500 flex-1">Select all ({selectable.length})</span>
          </div>
        )}
        {filtered.map(r => {
          const isHere    = assignedIds.has(r.id);
          const isOther   = !isHere && r.status !== 'unassigned';
          const canToggle = !isOther;
          return (
            <div
              key={r.id}
              className={`flex items-center gap-3 px-3 py-2 ${isOther ? 'opacity-40 cursor-not-allowed bg-gray-50' : `cursor-pointer hover:bg-gray-50 ${selected.has(r.id) ? 'bg-primary-50' : ''}`}`}
              onClick={() => { if (canToggle) toggleOne(r.id); }}
            >
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-300 text-primary-700 shrink-0"
                checked={selected.has(r.id)}
                disabled={isOther}
                onChange={() => toggleOne(r.id)}
                onClick={e => e.stopPropagation()}
              />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{r.merchantName || '(no merchant)'}</p>
                <p className="text-xs text-gray-400">{formatDate(r.date)} · {r.description || '-'}</p>
                {isOther && (
                  <p className="text-xs text-amber-600">
                    Assigned to: {r.status === 'trip' ? (r.trip?.description || 'a trip') : (r.localPeriod?.description || 'a local period')}
                  </p>
                )}
              </div>
              <span className="text-sm font-semibold text-primary-800 whitespace-nowrap shrink-0">
                {formatCurrency(r.amount, r.currency)}
              </span>
            </div>
          );
        })}
      </div>
      <div className="px-3 py-2 border-t border-gray-100 bg-gray-50 flex items-center justify-between gap-3">
        <span className="text-xs text-gray-500">
          {hasChanges
            ? [toAssignCount > 0 && `+${toAssignCount} to add`, toUnassignCount > 0 && `−${toUnassignCount} to remove`].filter(Boolean).join(', ')
            : `${selected.size} assigned`}
        </span>
        <div className="flex gap-2">
          <button onClick={onClose} className="btn-secondary text-xs py-1">Cancel</button>
          <button
            onClick={handleSave}
            disabled={saving || !hasChanges}
            className="text-xs px-3 py-1.5 bg-primary-700 text-white rounded hover:bg-primary-800 transition-colors font-medium disabled:opacity-40"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Receipt list (view-only) ─────────────────────────────────────────────────

function ReceiptMiniList({ receipts }: { receipts: ServerReceipt[] }) {
  if (receipts.length === 0) return <p className="text-gray-400 text-sm py-4 text-center">No receipts</p>;
  return (
    <table className="w-full text-sm mt-2">
      <thead>
        <tr className="border-b border-gray-100">
          <th className="text-left py-1 text-gray-500 font-medium text-xs">Date</th>
          <th className="text-left py-1 text-gray-500 font-medium text-xs">Merchant</th>
          <th className="text-left py-1 text-gray-500 font-medium text-xs">Category</th>
          <th className="text-right py-1 text-gray-500 font-medium text-xs">Amount</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-50">
        {receipts.map(r => (
          <tr key={r.id}>
            <td className="py-1.5 text-xs text-gray-500 whitespace-nowrap">{formatDate(r.date)}</td>
            <td className="py-1.5 text-xs font-medium max-w-48 truncate">{r.merchantName}</td>
            <td className="py-1.5 text-xs text-gray-400 truncate">{r.description || '-'}</td>
            <td className="py-1.5 text-xs text-right font-semibold text-primary-800 whitespace-nowrap">{formatCurrency(r.amount, r.currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type TripForm = { description: string; dateFrom: string; dateTo: string };
type LocalForm = { description: string; periodType: string; dateFrom: string; dateTo: string };

const EMPTY_TRIP: TripForm = { description: '', dateFrom: '', dateTo: '' };
const EMPTY_LOCAL: LocalForm = { description: '', periodType: 'monthly', dateFrom: '', dateTo: '' };

export default function TripsPanel({ onRefresh }: { onRefresh?: () => void }) {
  const [trips, setTrips]           = useState<ServerTrip[]>([]);
  const [locals, setLocals]         = useState<ServerLocalPeriod[]>([]);
  const [loading, setLoading]       = useState(true);
  const [expandedTrip, setExpandedTrip]   = useState<number | null>(null);
  const [expandedLocal, setExpandedLocal] = useState<number | null>(null);
  const [tripReceipts, setTripReceipts]   = useState<Record<number, ServerReceipt[]>>({});
  const [localReceipts, setLocalReceipts] = useState<Record<number, ServerReceipt[]>>({});
  const [activeSection, setActiveSection] = useState<'trips' | 'local'>('trips');

  // Receipt editor state
  const [editorTripId, setEditorTripId]   = useState<number | null>(null);
  const [editorLocalId, setEditorLocalId] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const [showPrintOptions, setShowPrintOptions] = useState(false);
  const [printTripIds, setPrintTripIds]   = useState<Set<number>>(new Set());
  const [printLocalIds, setPrintLocalIds] = useState<Set<number>>(new Set());
  const [printMode, setPrintMode] = useState<'detailed' | 'summary'>('detailed');

  // Trip form state
  const [tripForm, setTripForm]       = useState<TripForm>(EMPTY_TRIP);
  const [editingTripId, setEditingTripId] = useState<number | null>(null);
  const [showTripForm, setShowTripForm]   = useState(false);
  const [tripSaving, setTripSaving]       = useState(false);
  const [tripError, setTripError]         = useState('');
  const [deletingTripId, setDeletingTripId] = useState<number | null>(null);

  // Local form state
  const [localForm, setLocalForm]       = useState<LocalForm>(EMPTY_LOCAL);
  const [editingLocalId, setEditingLocalId] = useState<number | null>(null);
  const [showLocalForm, setShowLocalForm]   = useState(false);
  const [localSaving, setLocalSaving]       = useState(false);
  const [localError, setLocalError]         = useState('');
  const [deletingLocalId, setDeletingLocalId] = useState<number | null>(null);

  const loadAll = useCallback(() => {
    return Promise.all([getTrips(), getLocalPeriods()])
      .then(([t, l]) => { setTrips(t.trips); setLocals(l.localPeriods); })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  const loadTripReceipts = async (id: number) => {
    const { trip } = await getTripReceipts(id);
    setTripReceipts(m => ({ ...m, [id]: trip.receipts }));
  };

  const loadLocalReceipts = async (id: number) => {
    const { localPeriod } = await getLocalPeriodReceipts(id);
    setLocalReceipts(m => ({ ...m, [id]: localPeriod.receipts }));
  };

  const toggleTrip = async (id: number) => {
    if (expandedTrip === id) { setExpandedTrip(null); setEditorTripId(null); return; }
    setExpandedTrip(id);
    if (!tripReceipts[id]) await loadTripReceipts(id);
  };

  const toggleLocal = async (id: number) => {
    if (expandedLocal === id) { setExpandedLocal(null); setEditorLocalId(null); return; }
    setExpandedLocal(id);
    if (!localReceipts[id]) await loadLocalReceipts(id);
  };

  // ── Save receipt edits ─────────────────────────────────────────────────────

  const handleSaveTripReceipts = async (tripId: number, toAssign: number[], toUnassign: number[]) => {
    await Promise.all([
      ...toAssign.map(id => assignReceipt(id, 'trip', tripId)),
      ...toUnassign.map(id => assignReceipt(id, 'unassigned')),
    ]);
    setEditorTripId(null);
    await Promise.all([loadTripReceipts(tripId), loadAll()]);
    onRefresh?.();
  };

  const handleSaveLocalReceipts = async (localId: number, toAssign: number[], toUnassign: number[]) => {
    await Promise.all([
      ...toAssign.map(id => assignReceipt(id, 'local', localId)),
      ...toUnassign.map(id => assignReceipt(id, 'unassigned')),
    ]);
    setEditorLocalId(null);
    await Promise.all([loadLocalReceipts(localId), loadAll()]);
    onRefresh?.();
  };

  // ── Trip CRUD ───────────────────────────────────────────────────────────────

  const openNewTrip = () => {
    setEditingTripId(null);
    setTripForm(EMPTY_TRIP);
    setTripError('');
    setShowTripForm(true);
  };

  const openEditTrip = (t: ServerTrip) => {
    setEditingTripId(t.id);
    setTripForm({ description: t.description, dateFrom: t.dateFrom, dateTo: t.dateTo });
    setTripError('');
    setShowTripForm(true);
  };

  const cancelTripForm = () => { setShowTripForm(false); setEditingTripId(null); setTripError(''); };

  const saveTripForm = async () => {
    if (!tripForm.description.trim()) { setTripError('Description is required'); return; }
    setTripSaving(true); setTripError('');
    try {
      if (editingTripId !== null) {
        await updateTrip(editingTripId, tripForm);
      } else {
        await createTrip(tripForm);
      }
      setShowTripForm(false);
      setEditingTripId(null);
      if (editingTripId !== null) {
        setTripReceipts(m => { const n = { ...m }; delete n[editingTripId]; return n; });
      }
      await loadAll();
    } catch (e: unknown) {
      setTripError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setTripSaving(false);
    }
  };

  const confirmDeleteTrip = async (id: number) => {
    try {
      await deleteTrip(id);
      setDeletingTripId(null);
      setTripReceipts(m => { const n = { ...m }; delete n[id]; return n; });
      if (expandedTrip === id) setExpandedTrip(null);
      await loadAll();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  // ── Local Period CRUD ───────────────────────────────────────────────────────

  const openNewLocal = () => {
    setEditingLocalId(null);
    setLocalForm(EMPTY_LOCAL);
    setLocalError('');
    setShowLocalForm(true);
  };

  const openEditLocal = (lp: ServerLocalPeriod) => {
    setEditingLocalId(lp.id);
    setLocalForm({ description: lp.description, periodType: lp.periodType, dateFrom: lp.dateFrom, dateTo: lp.dateTo });
    setLocalError('');
    setShowLocalForm(true);
  };

  const cancelLocalForm = () => { setShowLocalForm(false); setEditingLocalId(null); setLocalError(''); };

  const saveLocalForm = async () => {
    if (!localForm.description.trim()) { setLocalError('Description is required'); return; }
    setLocalSaving(true); setLocalError('');
    try {
      if (editingLocalId !== null) {
        await updateLocalPeriod(editingLocalId, localForm);
      } else {
        await createLocalPeriod(localForm);
      }
      setShowLocalForm(false);
      setEditingLocalId(null);
      if (editingLocalId !== null) {
        setLocalReceipts(m => { const n = { ...m }; delete n[editingLocalId]; return n; });
      }
      await loadAll();
    } catch (e: unknown) {
      setLocalError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setLocalSaving(false);
    }
  };

  const confirmDeleteLocal = async (id: number) => {
    try {
      await deleteLocalPeriod(id);
      setDeletingLocalId(null);
      setLocalReceipts(m => { const n = { ...m }; delete n[id]; return n; });
      if (expandedLocal === id) setExpandedLocal(null);
      await loadAll();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  const openPrintOptions = () => {
    setPrintTripIds(new Set(trips.map(t => t.id)));
    setPrintLocalIds(new Set(locals.map(lp => lp.id)));
    setShowPrintOptions(true);
  };

  const printReport = async () => {
    setPrinting(true);
    const selectedTrips  = trips.filter(t  => printTripIds.has(t.id));
    const selectedLocals = locals.filter(lp => printLocalIds.has(lp.id));
    const fmt = (n: number, cur: string) => `${cur} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const fmtTotalsHtml = (totals: Record<string, number>) =>
      Object.entries(totals).length === 0
        ? '<span style="color:#999">No receipts</span>'
        : Object.entries(totals).map(([c, n]) => `<div style="color:#1a56db;font-weight:700">${fmt(n, c)}</div>`).join('');
    const now = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const commonStyles = `
      body { font-family: Arial, sans-serif; font-size: 12px; margin: 24px; color: #111; }
      h1 { font-size: 18px; margin-bottom: 2px; }
      .generated { color: #888; font-size: 11px; margin-bottom: 20px; }
      h2 { font-size: 14px; margin: 20px 0 8px; border-bottom: 2px solid #333; padding-bottom: 4px; }
      table { width: 100%; border-collapse: collapse; font-size: 11px; margin-bottom: 16px; }
      th { text-align: left; border-bottom: 1px solid #ddd; padding: 5px 7px; color: #555; font-weight: 600; background: #f9fafb; }
      td { padding: 5px 7px; border-bottom: 1px solid #f0f0f0; vertical-align: top; }
      .grand { background: #f3f4f6; font-weight: 700; }
      @media print { body { margin: 10px; } }`;

    try {
      let html = '';

      if (printMode === 'summary') {
        // ── Summary: no receipt fetch needed, use existing totals ──────────
        // Compute grand totals across all selected
        const grandTotals: Record<string, number> = {};
        [...selectedTrips, ...selectedLocals].forEach(item => {
          Object.entries(item.totals).forEach(([c, n]) => { grandTotals[c] = (grandTotals[c] || 0) + n; });
        });

        const tripRows = selectedTrips.map(t => `
          <tr>
            <td><strong>${t.description}</strong></td>
            <td style="color:#666">${formatDate(t.dateFrom)} – ${formatDate(t.dateTo)}</td>
            <td style="text-align:center">${t.receiptCount}</td>
            <td>${fmtTotalsHtml(t.totals)}</td>
          </tr>`).join('');

        const localRows = selectedLocals.map(lp => `
          <tr>
            <td><strong>${lp.description}</strong><div style="font-size:10px;color:#888;text-transform:capitalize">${lp.periodType}</div></td>
            <td style="color:#666">${formatDate(lp.dateFrom)} – ${formatDate(lp.dateTo)}</td>
            <td style="text-align:center">${lp.receiptCount}</td>
            <td>${fmtTotalsHtml(lp.totals)}</td>
          </tr>`).join('');

        const grandRow = `
          <tr class="grand">
            <td colspan="2">Grand Total (${selectedTrips.length + selectedLocals.length} item${selectedTrips.length + selectedLocals.length !== 1 ? 's' : ''})</td>
            <td style="text-align:center">${selectedTrips.reduce((s, t) => s + t.receiptCount, 0) + selectedLocals.reduce((s, lp) => s + lp.receiptCount, 0)}</td>
            <td>${fmtTotalsHtml(grandTotals)}</td>
          </tr>`;

        html = `<!DOCTYPE html><html><head><title>Expense Summary</title><style>${commonStyles}</style></head><body>
          <h1>Expense Summary Report</h1>
          <div class="generated">Generated: ${now}</div>
          <table>
            <thead><tr><th>Description</th><th>Period</th><th style="text-align:center">Receipts</th><th>Total</th></tr></thead>
            <tbody>
              ${selectedTrips.length > 0 ? `<tr><td colspan="4" style="background:#e8f0fe;font-weight:700;padding:4px 7px;font-size:11px">OVERSEA TRIPS</td></tr>${tripRows}` : ''}
              ${selectedLocals.length > 0 ? `<tr><td colspan="4" style="background:#e8f0fe;font-weight:700;padding:4px 7px;font-size:11px">LOCAL PERIODS</td></tr>${localRows}` : ''}
              ${grandRow}
            </tbody>
          </table>
          </body></html>`;

      } else {
        // ── Detailed: fetch receipts ───────────────────────────────────────
        const [allTripReceipts, allLocalReceipts] = await Promise.all([
          Promise.all(selectedTrips.map(t => getTripReceipts(t.id).then(r => ({ id: t.id, receipts: r.trip.receipts })))),
          Promise.all(selectedLocals.map(lp => getLocalPeriodReceipts(lp.id).then(r => ({ id: lp.id, receipts: r.localPeriod.receipts })))),
        ]);
        const tripReceiptsMap: Record<number, ServerReceipt[]> = {};
        allTripReceipts.forEach(x => { tripReceiptsMap[x.id] = x.receipts; });
        const localReceiptsMap: Record<number, ServerReceipt[]> = {};
        allLocalReceipts.forEach(x => { localReceiptsMap[x.id] = x.receipts; });

        const receiptRows = (recs: ServerReceipt[]) => {
          if (recs.length === 0) return '<tr><td colspan="4" style="color:#999;text-align:center;padding:8px">No receipts</td></tr>';
          return recs.map(r => `
            <tr>
              <td>${formatDate(r.date)}</td>
              <td>${r.merchantName || '-'}</td>
              <td>${r.description || '-'}</td>
              <td style="text-align:right;font-weight:600">${fmt(r.amount, r.currency)}</td>
            </tr>`).join('');
        };

        const tripSections = selectedTrips.map(t => {
          const recs = tripReceiptsMap[t.id] || [];
          return `
            <div style="margin-bottom:20px">
              <div style="display:flex;justify-content:space-between;font-weight:700;font-size:13px;background:#f3f4f6;padding:6px 8px;border-radius:4px">
                <span>${t.description}</span><span style="color:#1a56db">${Object.entries(t.totals).map(([c,n])=>fmt(n,c)).join(' | ') || '-'}</span>
              </div>
              <div style="font-size:11px;color:#666;margin:3px 8px 6px">${formatDate(t.dateFrom)} – ${formatDate(t.dateTo)} · ${recs.length} receipt${recs.length !== 1 ? 's' : ''}</div>
              <table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th style="text-align:right">Amount</th></tr></thead>
              <tbody>${receiptRows(recs)}</tbody></table>
            </div>`;
        }).join('');

        const localSections = selectedLocals.map(lp => {
          const recs = localReceiptsMap[lp.id] || [];
          return `
            <div style="margin-bottom:20px">
              <div style="display:flex;justify-content:space-between;font-weight:700;font-size:13px;background:#f3f4f6;padding:6px 8px;border-radius:4px">
                <span>${lp.description}</span><span style="color:#1a56db">${Object.entries(lp.totals).map(([c,n])=>fmt(n,c)).join(' | ') || '-'}</span>
              </div>
              <div style="font-size:11px;color:#666;margin:3px 8px 6px;text-transform:capitalize">${lp.periodType} · ${formatDate(lp.dateFrom)} – ${formatDate(lp.dateTo)} · ${recs.length} receipt${recs.length !== 1 ? 's' : ''}</div>
              <table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th style="text-align:right">Amount</th></tr></thead>
              <tbody>${receiptRows(recs)}</tbody></table>
            </div>`;
        }).join('');

        html = `<!DOCTYPE html><html><head><title>Expense Report</title><style>${commonStyles}</style></head><body>
          <h1>Expense Report</h1>
          <div class="generated">Generated: ${now}</div>
          ${selectedTrips.length > 0 ? `<h2>Oversea Trips (${selectedTrips.length})</h2>${tripSections}` : ''}
          ${selectedLocals.length > 0 ? `<h2>Local Periods (${selectedLocals.length})</h2>${localSections}` : ''}
          </body></html>`;
      }

      const w = window.open('', '_blank', 'width=900,height=700');
      if (w) {
        w.document.write(html);
        w.document.close();
        setTimeout(() => w.print(), 400);
      }
    } finally {
      setPrinting(false);
    }
  };

  if (loading) return <div className="card p-8 text-center text-gray-400">Loading...</div>;

  return (
    <div className="space-y-4">
      {/* Section toggle */}
      <div className="flex gap-2 items-center">
        <button
          onClick={() => setActiveSection('trips')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeSection === 'trips' ? 'bg-primary-700 text-white' : 'btn-secondary'}`}
        >
          Oversea ({trips.length})
        </button>
        <button
          onClick={() => setActiveSection('local')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeSection === 'local' ? 'bg-primary-700 text-white' : 'btn-secondary'}`}
        >
          Local ({locals.length})
        </button>
        <button
          onClick={openPrintOptions}
          disabled={trips.length === 0 && locals.length === 0}
          className="ml-auto btn-secondary text-sm px-3 py-2 disabled:opacity-40"
        >
          Print Report
        </button>
      </div>

      {/* ── Print options panel ──────────────────────────────────────────── */}
      {showPrintOptions && (
        <div className="card p-4 border border-primary-200 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-gray-800">Select items to print</span>
            <button onClick={() => setShowPrintOptions(false)} className="text-gray-400 hover:text-gray-600 text-sm">✕</button>
          </div>

          {/* Report type */}
          <div className="flex gap-1 p-1 bg-gray-100 rounded-lg w-fit">
            <button
              onClick={() => setPrintMode('summary')}
              className={`px-3 py-1 rounded text-xs font-medium transition-colors ${printMode === 'summary' ? 'bg-white shadow text-primary-800' : 'text-gray-500 hover:text-gray-700'}`}
            >
              Summary
            </button>
            <button
              onClick={() => setPrintMode('detailed')}
              className={`px-3 py-1 rounded text-xs font-medium transition-colors ${printMode === 'detailed' ? 'bg-white shadow text-primary-800' : 'text-gray-500 hover:text-gray-700'}`}
            >
              Detailed
            </button>
          </div>

          {trips.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <input
                  type="checkbox"
                  id="all-trips"
                  className="h-4 w-4 rounded border-gray-300 text-primary-700"
                  checked={trips.every(t => printTripIds.has(t.id))}
                  ref={el => { if (el) el.indeterminate = trips.some(t => printTripIds.has(t.id)) && !trips.every(t => printTripIds.has(t.id)); }}
                  onChange={e => setPrintTripIds(e.target.checked ? new Set(trips.map(t => t.id)) : new Set())}
                />
                <label htmlFor="all-trips" className="text-xs font-semibold text-gray-700 cursor-pointer">Oversea Trips</label>
              </div>
              <div className="ml-6 space-y-1.5">
                {trips.map(t => (
                  <div key={t.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id={`trip-${t.id}`}
                      className="h-4 w-4 rounded border-gray-300 text-primary-700"
                      checked={printTripIds.has(t.id)}
                      onChange={e => setPrintTripIds(s => { const n = new Set(s); e.target.checked ? n.add(t.id) : n.delete(t.id); return n; })}
                    />
                    <label htmlFor={`trip-${t.id}`} className="text-xs text-gray-700 cursor-pointer flex-1">
                      {t.description}
                      <span className="text-gray-400 ml-1">({formatDate(t.dateFrom)} – {formatDate(t.dateTo)})</span>
                    </label>
                    <span className="text-xs text-primary-700 font-medium">{t.receiptCount} receipt{t.receiptCount !== 1 ? 's' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {locals.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <input
                  type="checkbox"
                  id="all-locals"
                  className="h-4 w-4 rounded border-gray-300 text-primary-700"
                  checked={locals.every(lp => printLocalIds.has(lp.id))}
                  ref={el => { if (el) el.indeterminate = locals.some(lp => printLocalIds.has(lp.id)) && !locals.every(lp => printLocalIds.has(lp.id)); }}
                  onChange={e => setPrintLocalIds(e.target.checked ? new Set(locals.map(lp => lp.id)) : new Set())}
                />
                <label htmlFor="all-locals" className="text-xs font-semibold text-gray-700 cursor-pointer">Local Periods</label>
              </div>
              <div className="ml-6 space-y-1.5">
                {locals.map(lp => (
                  <div key={lp.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id={`local-${lp.id}`}
                      className="h-4 w-4 rounded border-gray-300 text-primary-700"
                      checked={printLocalIds.has(lp.id)}
                      onChange={e => setPrintLocalIds(s => { const n = new Set(s); e.target.checked ? n.add(lp.id) : n.delete(lp.id); return n; })}
                    />
                    <label htmlFor={`local-${lp.id}`} className="text-xs text-gray-700 cursor-pointer flex-1">
                      {lp.description}
                      <span className="text-gray-400 ml-1 capitalize">({lp.periodType})</span>
                    </label>
                    <span className="text-xs text-primary-700 font-medium">{lp.receiptCount} receipt{lp.receiptCount !== 1 ? 's' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2 pt-1 border-t border-gray-100">
            <button onClick={() => setShowPrintOptions(false)} className="btn-secondary text-sm">Cancel</button>
            <button
              onClick={async () => { await printReport(); setShowPrintOptions(false); }}
              disabled={printing || (printTripIds.size === 0 && printLocalIds.size === 0)}
              className="btn-primary text-sm disabled:opacity-40"
            >
              {printing ? 'Preparing...' : `Print (${printTripIds.size + printLocalIds.size} selected)`}
            </button>
          </div>
        </div>
      )}

      {/* ── Trips section ─────────────────────────────────────────────────── */}
      {activeSection === 'trips' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={openNewTrip} className="btn-primary text-sm">+ New Oversea</button>
          </div>

          {showTripForm && (
            <div className="card p-5 space-y-3 border border-primary-200">
              <h3 className="font-semibold text-gray-800 text-sm">{editingTripId ? 'Edit Oversea' : 'New Oversea'}</h3>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Description *</label>
                <input
                  className="input"
                  value={tripForm.description}
                  onChange={e => setTripForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. Business trip to Singapore"
                />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Date From</label>
                  <input type="date" className="input" value={tripForm.dateFrom} onChange={e => setTripForm(f => ({ ...f, dateFrom: e.target.value }))} />
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Date To</label>
                  <input type="date" className="input" value={tripForm.dateTo} onChange={e => setTripForm(f => ({ ...f, dateTo: e.target.value }))} />
                </div>
              </div>
              {tripError && <p className="text-sm text-red-600">{tripError}</p>}
              <div className="flex gap-2 pt-1">
                <button onClick={saveTripForm} disabled={tripSaving} className="btn-primary text-sm">
                  {tripSaving ? 'Saving...' : editingTripId ? 'Update' : 'Create'}
                </button>
                <button onClick={cancelTripForm} className="btn-secondary text-sm">Cancel</button>
              </div>
            </div>
          )}

          {trips.length === 0 && !showTripForm && (
            <div className="card p-8 text-center text-gray-400">No oversea trips yet. Create one above.</div>
          )}

          {trips.map(t => (
            <div key={t.id} className="card overflow-hidden">
              <div className="px-4 py-3 flex items-center gap-2">
                <button
                  className="flex-1 flex items-center justify-between hover:bg-gray-50 transition-colors text-left min-w-0"
                  onClick={() => toggleTrip(t.id)}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{t.description}</p>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {formatDate(t.dateFrom)} – {formatDate(t.dateTo)} · {t.receiptCount} receipt{t.receiptCount !== 1 ? 's' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 ml-4">
                    <TotalsDisplay totals={t.totals} />
                    <span className="text-gray-400">{expandedTrip === t.id ? '▲' : '▼'}</span>
                  </div>
                </button>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => openEditTrip(t)} className="p-1.5 text-gray-400 hover:text-primary-700 hover:bg-gray-100 rounded transition-colors text-xs">Edit</button>
                  <button onClick={() => setDeletingTripId(t.id)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors text-xs">Delete</button>
                </div>
              </div>

              {expandedTrip === t.id && (
                <div className="px-4 pb-4 border-t border-gray-100">
                  {editorTripId === t.id ? (
                    <ReceiptEditor
                      assignedIds={new Set((tripReceipts[t.id] || []).map(r => r.id))}
                      onSave={(toAssign, toUnassign) => handleSaveTripReceipts(t.id, toAssign, toUnassign)}
                      onClose={() => setEditorTripId(null)}
                    />
                  ) : (
                    <>
                      <ReceiptMiniList receipts={tripReceipts[t.id] || []} />
                      <button
                        onClick={() => setEditorTripId(t.id)}
                        className="mt-3 text-xs text-primary-700 hover:text-primary-900 font-medium hover:underline"
                      >
                        Edit Receipts
                      </button>
                    </>
                  )}
                </div>
              )}

              {deletingTripId === t.id && (
                <div className="px-4 py-3 bg-red-50 border-t border-red-100 flex items-center gap-3">
                  <p className="text-sm text-red-700 flex-1">Delete "{t.description}"? Receipts will be unassigned.</p>
                  <button onClick={() => confirmDeleteTrip(t.id)} className="text-sm px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 transition-colors">Delete</button>
                  <button onClick={() => setDeletingTripId(null)} className="text-sm px-3 py-1 btn-secondary">Cancel</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ── Local Periods section ──────────────────────────────────────────── */}
      {activeSection === 'local' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button onClick={openNewLocal} className="btn-primary text-sm">+ New Local</button>
          </div>

          {showLocalForm && (
            <div className="card p-5 space-y-3 border border-primary-200">
              <h3 className="font-semibold text-gray-800 text-sm">{editingLocalId ? 'Edit Local' : 'New Local'}</h3>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Description *</label>
                <input
                  className="input"
                  value={localForm.description}
                  onChange={e => setLocalForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. January 2025"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Period Type</label>
                <select className="input" value={localForm.periodType} onChange={e => setLocalForm(f => ({ ...f, periodType: e.target.value }))}>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="yearly">Yearly</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Date From</label>
                  <input type="date" className="input" value={localForm.dateFrom} onChange={e => setLocalForm(f => ({ ...f, dateFrom: e.target.value }))} />
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-medium text-gray-600 mb-1">Date To</label>
                  <input type="date" className="input" value={localForm.dateTo} onChange={e => setLocalForm(f => ({ ...f, dateTo: e.target.value }))} />
                </div>
              </div>
              {localError && <p className="text-sm text-red-600">{localError}</p>}
              <div className="flex gap-2 pt-1">
                <button onClick={saveLocalForm} disabled={localSaving} className="btn-primary text-sm">
                  {localSaving ? 'Saving...' : editingLocalId ? 'Update' : 'Create'}
                </button>
                <button onClick={cancelLocalForm} className="btn-secondary text-sm">Cancel</button>
              </div>
            </div>
          )}

          {locals.length === 0 && !showLocalForm && (
            <div className="card p-8 text-center text-gray-400">No local periods yet. Create one above.</div>
          )}


          {locals.map(lp => (
            <div key={lp.id} className="card overflow-hidden">
              <div className="px-4 py-3 flex items-center gap-2">
                <button
                  className="flex-1 flex items-center justify-between hover:bg-gray-50 transition-colors text-left min-w-0"
                  onClick={() => toggleLocal(lp.id)}
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-gray-900 truncate">{lp.description}</p>
                    <p className="text-xs text-gray-400 mt-0.5 capitalize">
                      {lp.periodType} · {formatDate(lp.dateFrom)} – {formatDate(lp.dateTo)} · {lp.receiptCount} receipt{lp.receiptCount !== 1 ? 's' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 ml-4">
                    <TotalsDisplay totals={lp.totals} />
                    <span className="text-gray-400">{expandedLocal === lp.id ? '▲' : '▼'}</span>
                  </div>
                </button>
                <div className="flex gap-1 shrink-0">
                  <button onClick={() => openEditLocal(lp)} className="p-1.5 text-gray-400 hover:text-primary-700 hover:bg-gray-100 rounded transition-colors text-xs">Edit</button>
                  <button onClick={() => setDeletingLocalId(lp.id)} className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors text-xs">Delete</button>
                </div>
              </div>

              {expandedLocal === lp.id && (
                <div className="px-4 pb-4 border-t border-gray-100">
                  {editorLocalId === lp.id ? (
                    <ReceiptEditor
                      assignedIds={new Set((localReceipts[lp.id] || []).map(r => r.id))}
                      onSave={(toAssign, toUnassign) => handleSaveLocalReceipts(lp.id, toAssign, toUnassign)}
                      onClose={() => setEditorLocalId(null)}
                    />
                  ) : (
                    <>
                      <ReceiptMiniList receipts={localReceipts[lp.id] || []} />
                      <button
                        onClick={() => setEditorLocalId(lp.id)}
                        className="mt-3 text-xs text-primary-700 hover:text-primary-900 font-medium hover:underline"
                      >
                        Edit Receipts
                      </button>
                    </>
                  )}
                </div>
              )}

              {deletingLocalId === lp.id && (
                <div className="px-4 py-3 bg-red-50 border-t border-red-100 flex items-center gap-3">
                  <p className="text-sm text-red-700 flex-1">Delete "{lp.description}"? Receipts will be unassigned.</p>
                  <button onClick={() => confirmDeleteLocal(lp.id)} className="text-sm px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 transition-colors">Delete</button>
                  <button onClick={() => setDeletingLocalId(null)} className="text-sm px-3 py-1 btn-secondary">Cancel</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
