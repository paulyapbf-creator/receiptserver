import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  getTrips, getLocalPeriods, getTripReceipts, getLocalPeriodReceipts,
  createTrip, updateTrip, deleteTrip,
  createLocalPeriod, updateLocalPeriod, deleteLocalPeriod,
  getReceipts, assignReceipt, updateReceipt,
} from '../api';
import type { ServerTrip, ServerLocalPeriod, ServerReceipt } from '../types';
import { RECEIPT_CATEGORIES } from '../constants';

function formatDate(iso: string) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatCurrency(n: number, currency = 'MYR') {
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function truncate(s: string, max: number) {
  return s.length > max ? s.slice(0, max) + '…' : s;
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

// ── Receipt editor panel ──────────────────────────────────────────────────────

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

  // Selectable = already in this group OR unassigned; others are view-only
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
          const otherName = isOther
            ? (r.status === 'trip' ? (r.trip?.description || 'a trip') : (r.localPeriod?.description || 'a local period'))
            : null;
          return (
            <div
              key={r.id}
              className={`flex items-center gap-3 px-3 py-2 ${isOther ? 'opacity-50 cursor-not-allowed bg-gray-50' : `cursor-pointer hover:bg-gray-50 ${selected.has(r.id) ? 'bg-primary-50' : ''}`}`}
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
                {otherName && (
                  <p className="text-xs text-amber-600">In: {otherName}</p>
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

// ── Receipt list with inline editing ─────────────────────────────────────────

type ReceiptEditForm = { date: string; merchantName: string; description: string; amount: string; currency: string };

function ReceiptMiniList({ receipts, onUpdated }: { receipts: ServerReceipt[]; onUpdated: (r: ServerReceipt) => void }) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm]           = useState<ReceiptEditForm>({ date: '', merchantName: '', description: '', amount: '', currency: '' });
  const [saving, setSaving]       = useState(false);
  const [error, setError]         = useState('');

  const startEdit = (r: ServerReceipt) => {
    setEditingId(r.id);
    setForm({ date: r.date, merchantName: r.merchantName, description: r.description || '', amount: String(r.amount), currency: r.currency || 'MYR' });
    setError('');
  };

  const handleSave = async () => {
    if (!editingId) return;
    const amt = parseFloat(form.amount);
    if (!form.merchantName.trim()) { setError('Merchant name is required'); return; }
    if (isNaN(amt) || amt < 0)     { setError('Invalid amount'); return; }
    setSaving(true); setError('');
    try {
      const { receipt } = await updateReceipt(editingId, { date: form.date, merchantName: form.merchantName.trim(), description: form.description.trim(), amount: amt, currency: form.currency.trim().toUpperCase() });
      onUpdated(receipt);
      setEditingId(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const setF = (k: keyof ReceiptEditForm, v: string) => setForm(f => ({ ...f, [k]: v }));

  if (receipts.length === 0) return <p className="text-gray-400 text-sm py-4 text-center">No receipts</p>;

  return (
    <table className="w-full text-sm mt-2">
      <thead>
        <tr className="border-b border-gray-100">
          <th className="text-left py-1 text-gray-500 font-medium text-xs">Date</th>
          <th className="text-left py-1 text-gray-500 font-medium text-xs">Merchant</th>
          <th className="text-left py-1 text-gray-500 font-medium text-xs">Category</th>
          <th className="text-right py-1 text-gray-500 font-medium text-xs">Amount</th>
          <th className="w-10"/>
        </tr>
      </thead>
      <tbody className="divide-y divide-gray-50">
        {receipts.map(r => (
          editingId === r.id ? (
            <tr key={r.id} className="bg-primary-50">
              <td colSpan={5} className="py-2 px-1">
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <div>
                    <label className="text-[10px] text-gray-500 block mb-0.5">Date</label>
                    <input type="date" className="input text-xs py-1" value={form.date} onChange={e => setF('date', e.target.value)} />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-500 block mb-0.5">Currency</label>
                    <input className="input text-xs py-1" value={form.currency} onChange={e => setF('currency', e.target.value)} maxLength={5} />
                  </div>
                  <div className="col-span-2">
                    <label className="text-[10px] text-gray-500 block mb-0.5">Merchant *</label>
                    <input className="input text-xs py-1" value={form.merchantName} onChange={e => setF('merchantName', e.target.value)} />
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-500 block mb-0.5">Category</label>
                    <select className="input text-xs py-1" value={form.description} onChange={e => setF('description', e.target.value)}>
                      <option value="">— Select —</option>
                      {RECEIPT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] text-gray-500 block mb-0.5">Amount *</label>
                    <input type="number" step="0.01" min="0" className="input text-xs py-1" value={form.amount} onChange={e => setF('amount', e.target.value)} />
                  </div>
                </div>
                {error && <p className="text-xs text-red-600 mb-1">{error}</p>}
                <div className="flex gap-2">
                  <button onClick={handleSave} disabled={saving} className="btn-primary text-xs py-1 px-3">{saving ? 'Saving…' : 'Save'}</button>
                  <button onClick={() => setEditingId(null)} className="btn-secondary text-xs py-1 px-3">Cancel</button>
                </div>
              </td>
            </tr>
          ) : (
            <tr key={r.id} className="hover:bg-gray-50 group">
              <td className="py-1.5 text-xs text-gray-500 whitespace-nowrap">{formatDate(r.date)}</td>
              <td className="py-1.5 text-xs font-medium max-w-48 truncate">{r.merchantName}</td>
              <td className="py-1.5 text-xs text-gray-400 truncate">{r.description || '-'}</td>
              <td className="py-1.5 text-xs text-right font-semibold text-primary-800 whitespace-nowrap">{formatCurrency(r.amount, r.currency)}</td>
              <td className="py-1.5 text-right">
                <button onClick={() => startEdit(r)} className="text-[10px] text-gray-300 group-hover:text-primary-600 hover:underline transition-colors">Edit</button>
              </td>
            </tr>
          )
        ))}
      </tbody>
    </table>
  );
}

// ── Types ─────────────────────────────────────────────────────────────────────

type TripForm  = { description: string; tripType: string; dateFrom: string; dateTo: string };
type LocalForm = { description: string; periodType: string; dateFrom: string; dateTo: string };
type ListItem  = (ServerTrip & { kind: 'trip' }) | (ServerLocalPeriod & { kind: 'local' });
type FilterType = 'all' | 'oversea' | 'others' | 'local';

const EMPTY_TRIP: TripForm  = { description: '', tripType: 'oversea', dateFrom: '', dateTo: '' };
const EMPTY_LOCAL: LocalForm = { description: '', periodType: 'monthly', dateFrom: '', dateTo: '' };

function itemKey(item: ListItem) { return `${item.kind}-${item.id}`; }

// ── Main component ────────────────────────────────────────────────────────────

export default function TripsPanel({ onRefresh }: { onRefresh?: () => void }) {
  const [trips, setTrips]     = useState<ServerTrip[]>([]);
  const [locals, setLocals]   = useState<ServerLocalPeriod[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter]   = useState<FilterType>('all');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [tripReceipts, setTripReceipts]   = useState<Record<number, ServerReceipt[]>>({});
  const [localReceipts, setLocalReceipts] = useState<Record<number, ServerReceipt[]>>({});

  const [editorTripId, setEditorTripId]   = useState<number | null>(null);
  const [editorLocalId, setEditorLocalId] = useState<number | null>(null);
  const [printing, setPrinting]           = useState(false);
  const [showPrintOptions, setShowPrintOptions] = useState(false);
  const [printTripIds, setPrintTripIds]   = useState<Set<number>>(new Set());
  const [printLocalIds, setPrintLocalIds] = useState<Set<number>>(new Set());
  const [printMode, setPrintMode]         = useState<'detailed' | 'summary'>('detailed');

  const [tripForm, setTripForm]             = useState<TripForm>(EMPTY_TRIP);
  const [editingTripId, setEditingTripId]   = useState<number | null>(null);
  const [showTripForm, setShowTripForm]     = useState(false);
  const [tripSaving, setTripSaving]         = useState(false);
  const [tripError, setTripError]           = useState('');
  const [deletingTripId, setDeletingTripId] = useState<number | null>(null);

  const [localForm, setLocalForm]               = useState<LocalForm>(EMPTY_LOCAL);
  const [editingLocalId, setEditingLocalId]     = useState<number | null>(null);
  const [showLocalForm, setShowLocalForm]       = useState(false);
  const [localSaving, setLocalSaving]           = useState(false);
  const [localError, setLocalError]             = useState('');
  const [deletingLocalId, setDeletingLocalId]   = useState<number | null>(null);

  const loadAll = useCallback(() => {
    return Promise.all([getTrips(), getLocalPeriods()])
      .then(([t, l]) => { setTrips(t.trips); setLocals(l.localPeriods); })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  // ── Unified sorted list ───────────────────────────────────────────────────

  const allItems = useMemo<ListItem[]>(() => {
    const tripItems  = trips.map(t  => ({ ...t,  kind: 'trip'  as const }));
    const localItems = locals.map(lp => ({ ...lp, kind: 'local' as const }));
    return [...tripItems, ...localItems].sort((a, b) => (b.dateFrom || '').localeCompare(a.dateFrom || ''));
  }, [trips, locals]);

  const filteredItems = useMemo(() => {
    switch (filter) {
      case 'oversea': return allItems.filter(i => i.kind === 'trip' && (i as ServerTrip).tripType === 'oversea');
      case 'others':  return allItems.filter(i => i.kind === 'trip' && (i as ServerTrip).tripType === 'others');
      case 'local':   return allItems.filter(i => i.kind === 'local');
      default:        return allItems;
    }
  }, [allItems, filter]);

  const currentIndex = expandedKey ? filteredItems.findIndex(i => itemKey(i) === expandedKey) : -1;
  const prevItem = currentIndex > 0 ? filteredItems[currentIndex - 1] : null;
  const nextItem = currentIndex >= 0 && currentIndex < filteredItems.length - 1 ? filteredItems[currentIndex + 1] : null;

  // ── Load receipts ─────────────────────────────────────────────────────────

  const loadTripReceipts = async (id: number) => {
    const { trip } = await getTripReceipts(id);
    setTripReceipts(m => ({ ...m, [id]: trip.receipts }));
  };

  const loadLocalReceipts = async (id: number) => {
    const { localPeriod } = await getLocalPeriodReceipts(id);
    setLocalReceipts(m => ({ ...m, [id]: localPeriod.receipts }));
  };

  const ensureLoaded = async (item: ListItem) => {
    if (item.kind === 'trip'  && !tripReceipts[item.id])  await loadTripReceipts(item.id);
    if (item.kind === 'local' && !localReceipts[item.id]) await loadLocalReceipts(item.id);
  };

  const expandItem = async (item: ListItem) => {
    const key = itemKey(item);
    if (expandedKey === key) { setExpandedKey(null); setEditorTripId(null); setEditorLocalId(null); return; }
    setExpandedKey(key);
    setEditorTripId(null);
    setEditorLocalId(null);
    await ensureLoaded(item);
  };

  const navigateTo = async (item: ListItem) => {
    setExpandedKey(itemKey(item));
    setEditorTripId(null);
    setEditorLocalId(null);
    await ensureLoaded(item);
  };

  // ── Save receipt edits ────────────────────────────────────────────────────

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

  // ── Trip CRUD ─────────────────────────────────────────────────────────────

  const openNewTrip = (preType = 'oversea') => {
    setEditingTripId(null);
    setTripForm({ ...EMPTY_TRIP, tripType: preType });
    setTripError('');
    setShowTripForm(true);
    setShowLocalForm(false);
  };

  const openEditTrip = (t: ServerTrip) => {
    setEditingTripId(t.id);
    setTripForm({ description: t.description, tripType: t.tripType || 'oversea', dateFrom: t.dateFrom, dateTo: t.dateTo });
    setTripError('');
    setShowTripForm(true);
    setShowLocalForm(false);
  };

  const cancelTripForm = () => { setShowTripForm(false); setEditingTripId(null); setTripError(''); };

  const saveTripForm = async () => {
    if (!tripForm.description.trim()) { setTripError('Description is required'); return; }
    setTripSaving(true); setTripError('');
    try {
      if (editingTripId !== null) {
        await updateTrip(editingTripId, tripForm);
        setTripReceipts(m => { const n = { ...m }; delete n[editingTripId]; return n; });
      } else {
        await createTrip(tripForm);
      }
      setShowTripForm(false);
      setEditingTripId(null);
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
      if (expandedKey === `trip-${id}`) setExpandedKey(null);
      await loadAll();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  // ── Local Period CRUD ─────────────────────────────────────────────────────

  const openNewLocal = () => {
    setEditingLocalId(null);
    setLocalForm(EMPTY_LOCAL);
    setLocalError('');
    setShowLocalForm(true);
    setShowTripForm(false);
  };

  const openEditLocal = (lp: ServerLocalPeriod) => {
    setEditingLocalId(lp.id);
    setLocalForm({ description: lp.description, periodType: lp.periodType, dateFrom: lp.dateFrom, dateTo: lp.dateTo });
    setLocalError('');
    setShowLocalForm(true);
    setShowTripForm(false);
  };

  const cancelLocalForm = () => { setShowLocalForm(false); setEditingLocalId(null); setLocalError(''); };

  const saveLocalForm = async () => {
    if (!localForm.description.trim()) { setLocalError('Description is required'); return; }
    setLocalSaving(true); setLocalError('');
    try {
      if (editingLocalId !== null) {
        await updateLocalPeriod(editingLocalId, localForm);
        setLocalReceipts(m => { const n = { ...m }; delete n[editingLocalId]; return n; });
      } else {
        await createLocalPeriod(localForm);
      }
      setShowLocalForm(false);
      setEditingLocalId(null);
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
      if (expandedKey === `local-${id}`) setExpandedKey(null);
      await loadAll();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Delete failed');
    }
  };

  // ── Convert between types ─────────────────────────────────────────────────

  const convertToTrip = async (local: ServerLocalPeriod, tripType: string) => {
    if (!window.confirm(`Convert "${local.description}" to a ${tripType} trip? All receipts will be moved.`)) return;
    try {
      const { trip } = await createTrip({ description: local.description, tripType, dateFrom: local.dateFrom, dateTo: local.dateTo });
      const { localPeriod } = await getLocalPeriodReceipts(local.id);
      await Promise.all(localPeriod.receipts.map(r => assignReceipt(r.id, 'trip', trip.id)));
      await deleteLocalPeriod(local.id);
      if (expandedKey === `local-${local.id}`) setExpandedKey(null);
      await loadAll();
      onRefresh?.();
    } catch { alert('Failed to convert.'); }
  };

  const convertToLocal = async (trip: ServerTrip) => {
    if (!window.confirm(`Convert "${trip.description}" to a local period? All receipts will be moved.`)) return;
    try {
      const { localPeriod } = await createLocalPeriod({ description: trip.description, periodType: 'monthly', dateFrom: trip.dateFrom, dateTo: trip.dateTo });
      const { trip: tripWithReceipts } = await getTripReceipts(trip.id);
      await Promise.all(tripWithReceipts.receipts.map(r => assignReceipt(r.id, 'local', localPeriod.id)));
      await deleteTrip(trip.id);
      if (expandedKey === `trip-${trip.id}`) setExpandedKey(null);
      await loadAll();
      onRefresh?.();
    } catch { alert('Failed to convert.'); }
  };

  // ── New button ────────────────────────────────────────────────────────────

  const handleNew = () => {
    if (filter === 'local')  openNewLocal();
    else if (filter === 'others') openNewTrip('others');
    else openNewTrip('oversea');
  };

  const newLabel = filter === 'local' ? '+ New Local' : filter === 'others' ? '+ New Others' : '+ New Trip';

  // ── Print ─────────────────────────────────────────────────────────────────

  const openPrintOptions = () => {
    setPrintTripIds(new Set(trips.map(t => t.id)));
    setPrintLocalIds(new Set(locals.map(lp => lp.id)));
    setShowPrintOptions(true);
  };

  const printReport = async () => {
    setPrinting(true);
    const selectedTrips  = trips.filter(t  => printTripIds.has(t.id));
    const selectedLocals = locals.filter(lp => printLocalIds.has(lp.id));
    const overseaTrips   = selectedTrips.filter(t => t.tripType !== 'others');
    const othersTrips    = selectedTrips.filter(t => t.tripType === 'others');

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
        const grandTotals: Record<string, number> = {};
        [...selectedTrips, ...selectedLocals].forEach(item => {
          Object.entries(item.totals).forEach(([c, n]) => { grandTotals[c] = (grandTotals[c] || 0) + n; });
        });

        const makeRows = (items: (ServerTrip | ServerLocalPeriod)[], isLocal = false) =>
          items.map(item => {
            const lp = item as ServerLocalPeriod;
            return `<tr>
              <td><strong>${item.description}</strong>${isLocal ? `<div style="font-size:10px;color:#888;text-transform:capitalize">${lp.periodType}</div>` : ''}</td>
              <td style="color:#666">${formatDate(item.dateFrom)} – ${formatDate(item.dateTo)}</td>
              <td style="text-align:center">${item.receiptCount}</td>
              <td>${fmtTotalsHtml(item.totals)}</td>
            </tr>`;
          }).join('');

        const grandRow = `<tr class="grand">
          <td colspan="2">Grand Total (${selectedTrips.length + selectedLocals.length} item${selectedTrips.length + selectedLocals.length !== 1 ? 's' : ''})</td>
          <td style="text-align:center">${selectedTrips.reduce((s, t) => s + t.receiptCount, 0) + selectedLocals.reduce((s, lp) => s + lp.receiptCount, 0)}</td>
          <td>${fmtTotalsHtml(grandTotals)}</td>
        </tr>`;

        const sectionHeader = (label: string, color: string) =>
          `<tr><td colspan="4" style="background:${color};font-weight:700;padding:4px 7px;font-size:11px">${label}</td></tr>`;

        html = `<!DOCTYPE html><html><head><title>Expense Summary</title><style>${commonStyles}</style></head><body>
          <h1>Expense Summary Report</h1>
          <div class="generated">Generated: ${now}</div>
          <table>
            <thead><tr><th>Description</th><th>Period</th><th style="text-align:center">Receipts</th><th>Total</th></tr></thead>
            <tbody>
              ${overseaTrips.length > 0  ? sectionHeader('OVERSEA TRIPS', '#e8f0fe') + makeRows(overseaTrips) : ''}
              ${othersTrips.length  > 0  ? sectionHeader('OTHERS', '#fff3e0') + makeRows(othersTrips) : ''}
              ${selectedLocals.length > 0 ? sectionHeader('LOCAL PERIODS', '#e8f4e8') + makeRows(selectedLocals, true) : ''}
              ${grandRow}
            </tbody>
          </table>
          </body></html>`;

      } else {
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
          return recs.map(r => `<tr>
            <td>${formatDate(r.date)}</td>
            <td>${r.merchantName || '-'}</td>
            <td>${r.description || '-'}</td>
            <td style="text-align:right;font-weight:600">${fmt(r.amount, r.currency)}</td>
          </tr>`).join('');
        };

        const makeSections = (items: ServerTrip[], receiptMap: Record<number, ServerReceipt[]>, isLocal = false) =>
          items.map(item => {
            const recs = receiptMap[item.id] || [];
            const lp = item as unknown as ServerLocalPeriod;
            const subtitle = isLocal
              ? `<div style="font-size:11px;color:#666;margin:3px 8px 6px;text-transform:capitalize">${lp.periodType} · ${formatDate(item.dateFrom)} – ${formatDate(item.dateTo)} · ${recs.length} receipt${recs.length !== 1 ? 's' : ''}</div>`
              : `<div style="font-size:11px;color:#666;margin:3px 8px 6px">${formatDate(item.dateFrom)} – ${formatDate(item.dateTo)} · ${recs.length} receipt${recs.length !== 1 ? 's' : ''}</div>`;
            return `<div style="margin-bottom:20px">
              <div style="display:flex;justify-content:space-between;font-weight:700;font-size:13px;background:#f3f4f6;padding:6px 8px;border-radius:4px">
                <span>${item.description}</span><span style="color:#1a56db">${Object.entries(item.totals).map(([c,n])=>fmt(n,c)).join(' | ') || '-'}</span>
              </div>
              ${subtitle}
              <table><thead><tr><th>Date</th><th>Merchant</th><th>Category</th><th style="text-align:right">Amount</th></tr></thead>
              <tbody>${receiptRows(recs)}</tbody></table>
            </div>`;
          }).join('');

        html = `<!DOCTYPE html><html><head><title>Expense Report</title><style>${commonStyles}</style></head><body>
          <h1>Expense Report</h1>
          <div class="generated">Generated: ${now}</div>
          ${overseaTrips.length  > 0  ? `<h2>Oversea Trips (${overseaTrips.length})</h2>${makeSections(overseaTrips, tripReceiptsMap)}` : ''}
          ${othersTrips.length   > 0  ? `<h2>Others (${othersTrips.length})</h2>${makeSections(othersTrips, tripReceiptsMap)}` : ''}
          ${selectedLocals.length > 0 ? `<h2>Local Periods (${selectedLocals.length})</h2>${makeSections(selectedLocals as unknown as ServerTrip[], localReceiptsMap, true)}` : ''}
          </body></html>`;
      }

      const w = window.open('', '_blank', 'width=900,height=700');
      if (w) { w.document.write(html); w.document.close(); setTimeout(() => w.print(), 400); }
    } finally {
      setPrinting(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────

  if (loading) return <div className="card p-8 text-center text-gray-400">Loading...</div>;

  const overseaCount = trips.filter(t => t.tripType !== 'others').length;
  const othersCount  = trips.filter(t => t.tripType === 'others').length;

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex gap-2 items-center flex-wrap">
        {([
          ['all',     `All (${allItems.length})`],
          ['oversea', `✈ Oversea (${overseaCount})`],
          ['others',  `📁 Others (${othersCount})`],
          ['local',   `📅 Local (${locals.length})`],
        ] as [FilterType, string][]).map(([val, label]) => (
          <button
            key={val}
            onClick={() => setFilter(val)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${filter === val ? 'bg-primary-700 text-white' : 'btn-secondary'}`}
          >
            {label}
          </button>
        ))}
        <button
          onClick={openPrintOptions}
          disabled={allItems.length === 0}
          className="ml-auto btn-secondary text-sm px-3 py-2 disabled:opacity-40"
        >
          Print Report
        </button>
      </div>

      {/* Print options panel */}
      {showPrintOptions && (
        <div className="card p-4 border border-primary-200 space-y-4">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm text-gray-800">Select items to print</span>
            <button onClick={() => setShowPrintOptions(false)} className="text-gray-400 hover:text-gray-600 text-sm">✕</button>
          </div>

          <div className="flex gap-1 p-1 bg-gray-100 rounded-lg w-fit">
            {(['summary', 'detailed'] as const).map(mode => (
              <button
                key={mode}
                onClick={() => setPrintMode(mode)}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors capitalize ${printMode === mode ? 'bg-white shadow text-primary-800' : 'text-gray-500 hover:text-gray-700'}`}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* Oversea trips */}
          {trips.filter(t => t.tripType !== 'others').length > 0 && (() => {
            const group = trips.filter(t => t.tripType !== 'others');
            return (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <input type="checkbox" id="all-oversea" className="h-4 w-4 rounded border-gray-300 text-primary-700"
                    checked={group.every(t => printTripIds.has(t.id))}
                    ref={el => { if (el) el.indeterminate = group.some(t => printTripIds.has(t.id)) && !group.every(t => printTripIds.has(t.id)); }}
                    onChange={e => setPrintTripIds(s => { const n = new Set(s); group.forEach(t => e.target.checked ? n.add(t.id) : n.delete(t.id)); return n; })}
                  />
                  <label htmlFor="all-oversea" className="text-xs font-semibold text-gray-700 cursor-pointer">✈ Oversea Trips</label>
                </div>
                <div className="ml-6 space-y-1.5">
                  {group.map(t => (
                    <div key={t.id} className="flex items-center gap-2">
                      <input type="checkbox" id={`trip-${t.id}`} className="h-4 w-4 rounded border-gray-300 text-primary-700"
                        checked={printTripIds.has(t.id)}
                        onChange={e => setPrintTripIds(s => { const n = new Set(s); e.target.checked ? n.add(t.id) : n.delete(t.id); return n; })}
                      />
                      <label htmlFor={`trip-${t.id}`} className="text-xs text-gray-700 cursor-pointer flex-1">
                        {t.description} <span className="text-gray-400">({formatDate(t.dateFrom)} – {formatDate(t.dateTo)})</span>
                      </label>
                      <span className="text-xs text-primary-700 font-medium">{t.receiptCount} receipt{t.receiptCount !== 1 ? 's' : ''}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Others trips */}
          {trips.filter(t => t.tripType === 'others').length > 0 && (() => {
            const group = trips.filter(t => t.tripType === 'others');
            return (
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <input type="checkbox" id="all-others" className="h-4 w-4 rounded border-gray-300 text-primary-700"
                    checked={group.every(t => printTripIds.has(t.id))}
                    ref={el => { if (el) el.indeterminate = group.some(t => printTripIds.has(t.id)) && !group.every(t => printTripIds.has(t.id)); }}
                    onChange={e => setPrintTripIds(s => { const n = new Set(s); group.forEach(t => e.target.checked ? n.add(t.id) : n.delete(t.id)); return n; })}
                  />
                  <label htmlFor="all-others" className="text-xs font-semibold text-gray-700 cursor-pointer">📁 Others</label>
                </div>
                <div className="ml-6 space-y-1.5">
                  {group.map(t => (
                    <div key={t.id} className="flex items-center gap-2">
                      <input type="checkbox" id={`trip-${t.id}`} className="h-4 w-4 rounded border-gray-300 text-primary-700"
                        checked={printTripIds.has(t.id)}
                        onChange={e => setPrintTripIds(s => { const n = new Set(s); e.target.checked ? n.add(t.id) : n.delete(t.id); return n; })}
                      />
                      <label htmlFor={`trip-${t.id}`} className="text-xs text-gray-700 cursor-pointer flex-1">
                        {t.description} <span className="text-gray-400">({formatDate(t.dateFrom)} – {formatDate(t.dateTo)})</span>
                      </label>
                      <span className="text-xs text-primary-700 font-medium">{t.receiptCount} receipt{t.receiptCount !== 1 ? 's' : ''}</span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* Local periods */}
          {locals.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-2">
                <input type="checkbox" id="all-locals" className="h-4 w-4 rounded border-gray-300 text-primary-700"
                  checked={locals.every(lp => printLocalIds.has(lp.id))}
                  ref={el => { if (el) el.indeterminate = locals.some(lp => printLocalIds.has(lp.id)) && !locals.every(lp => printLocalIds.has(lp.id)); }}
                  onChange={e => setPrintLocalIds(e.target.checked ? new Set(locals.map(lp => lp.id)) : new Set())}
                />
                <label htmlFor="all-locals" className="text-xs font-semibold text-gray-700 cursor-pointer">📅 Local Periods</label>
              </div>
              <div className="ml-6 space-y-1.5">
                {locals.map(lp => (
                  <div key={lp.id} className="flex items-center gap-2">
                    <input type="checkbox" id={`local-${lp.id}`} className="h-4 w-4 rounded border-gray-300 text-primary-700"
                      checked={printLocalIds.has(lp.id)}
                      onChange={e => setPrintLocalIds(s => { const n = new Set(s); e.target.checked ? n.add(lp.id) : n.delete(lp.id); return n; })}
                    />
                    <label htmlFor={`local-${lp.id}`} className="text-xs text-gray-700 cursor-pointer flex-1">
                      {lp.description} <span className="text-gray-400 capitalize">({lp.periodType})</span>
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

      {/* New button + forms */}
      <div className="flex justify-end">
        <button onClick={handleNew} className="btn-primary text-sm">{newLabel}</button>
      </div>

      {showTripForm && (
        <div className="card p-5 space-y-3 border border-primary-200">
          <h3 className="font-semibold text-gray-800 text-sm">{editingTripId ? 'Edit Trip' : 'New Trip'}</h3>

          {/* Trip type selector */}
          <div className="flex gap-1 p-1 bg-gray-100 rounded-lg w-fit">
            {([['oversea', '✈ Oversea'], ['others', '📁 Others']] as [string, string][]).map(([val, label]) => (
              <button
                key={val}
                onClick={() => setTripForm(f => ({ ...f, tripType: val }))}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors ${tripForm.tripType === val ? 'bg-white shadow text-primary-800' : 'text-gray-500 hover:text-gray-700'}`}
              >
                {label}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Description *</label>
            <input
              className="input"
              value={tripForm.description}
              onChange={e => setTripForm(f => ({ ...f, description: e.target.value }))}
              placeholder={tripForm.tripType === 'others' ? 'e.g. Medical 2025' : 'e.g. Business trip to Singapore'}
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

      {/* Empty state */}
      {filteredItems.length === 0 && !showTripForm && !showLocalForm && (
        <div className="card p-8 text-center text-gray-400">
          {filter === 'all' ? 'No trips or local periods yet.' : `No ${filter} items yet.`} Create one above.
        </div>
      )}

      {/* Unified item list */}
      <div className="space-y-3">
        {filteredItems.map(item => {
          const key      = itemKey(item);
          const isTrip   = item.kind === 'trip';
          const isExpanded = expandedKey === key;
          const trip     = isTrip ? item as ServerTrip : null;
          const local    = !isTrip ? item as ServerLocalPeriod : null;
          const receipts = isTrip ? (tripReceipts[item.id] || []) : (localReceipts[item.id] || []);
          const isEditing = isTrip ? editorTripId === item.id : editorLocalId === item.id;
          const isDeleting = isTrip ? deletingTripId === item.id : deletingLocalId === item.id;

          // Type badge
          let badgeCls: string; let badgeLabel: string;
          if (isTrip && trip!.tripType === 'others') {
            badgeCls = 'bg-orange-100 text-orange-800'; badgeLabel = 'OTHERS';
          } else if (isTrip) {
            badgeCls = 'bg-green-100 text-green-800'; badgeLabel = 'OVERSEA';
          } else {
            badgeCls = 'bg-blue-100 text-blue-800'; badgeLabel = 'LOCAL';
          }

          return (
            <div key={key} className="card overflow-hidden">
              <div className="px-4 py-3 flex items-center gap-2">
                <button
                  className="flex-1 flex items-center justify-between hover:bg-gray-50 transition-colors text-left min-w-0"
                  onClick={() => expandItem(item)}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-semibold text-gray-900 truncate">{item.description}</p>
                      <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0 ${badgeCls}`}>{badgeLabel}</span>
                      {!isTrip && local && (
                        <span className="text-[10px] text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded capitalize shrink-0">{local.periodType}</span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mt-0.5">
                      {formatDate(item.dateFrom)} – {formatDate(item.dateTo)} · {item.receiptCount} receipt{item.receiptCount !== 1 ? 's' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 shrink-0 ml-4">
                    <TotalsDisplay totals={item.totals} />
                    <span className="text-gray-400">{isExpanded ? '▲' : '▼'}</span>
                  </div>
                </button>
                <div className="flex gap-1 shrink-0">
                  {isTrip ? (
                    <button
                      onClick={() => convertToLocal(item as ServerTrip)}
                      className="p-1.5 text-gray-400 hover:text-blue-700 hover:bg-blue-50 rounded transition-colors text-xs"
                      title="Convert to Local Period"
                    >→ Local</button>
                  ) : (
                    <>
                      <button
                        onClick={() => convertToTrip(item as ServerLocalPeriod, 'oversea')}
                        className="p-1.5 text-gray-400 hover:text-green-700 hover:bg-green-50 rounded transition-colors text-xs"
                        title="Convert to Oversea Trip"
                      >→ Oversea</button>
                      <button
                        onClick={() => convertToTrip(item as ServerLocalPeriod, 'others')}
                        className="p-1.5 text-gray-400 hover:text-orange-700 hover:bg-orange-50 rounded transition-colors text-xs"
                        title="Convert to Others Trip"
                      >→ Others</button>
                    </>
                  )}
                  <button
                    onClick={() => isTrip ? openEditTrip(item as ServerTrip) : openEditLocal(item as ServerLocalPeriod)}
                    className="p-1.5 text-gray-400 hover:text-primary-700 hover:bg-gray-100 rounded transition-colors text-xs"
                  >Edit</button>
                  <button
                    onClick={() => isTrip ? setDeletingTripId(item.id) : setDeletingLocalId(item.id)}
                    className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors text-xs"
                  >Delete</button>
                </div>
              </div>

              {isExpanded && (
                <div className="border-t border-gray-100">
                  {/* Prev / Next navigation */}
                  <div className="flex items-center justify-between px-4 py-2 bg-gray-50 border-b border-gray-100 text-xs">
                    <button
                      onClick={() => prevItem && navigateTo(prevItem)}
                      disabled={!prevItem}
                      className="flex items-center gap-1 text-primary-700 hover:text-primary-900 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors font-medium max-w-[40%] truncate"
                    >
                      ← {prevItem ? truncate(prevItem.description, 22) : 'No previous'}
                    </button>
                    <span className="text-gray-400 shrink-0">{currentIndex + 1} / {filteredItems.length}</span>
                    <button
                      onClick={() => nextItem && navigateTo(nextItem)}
                      disabled={!nextItem}
                      className="flex items-center gap-1 text-primary-700 hover:text-primary-900 disabled:text-gray-300 disabled:cursor-not-allowed transition-colors font-medium max-w-[40%] truncate"
                    >
                      {nextItem ? truncate(nextItem.description, 22) : 'No next'} →
                    </button>
                  </div>

                  <div className="px-4 pb-4">
                    {isEditing ? (
                      <ReceiptEditor
                        assignedIds={new Set(receipts.map(r => r.id))}
                        onSave={(toAssign, toUnassign) => isTrip
                          ? handleSaveTripReceipts(item.id, toAssign, toUnassign)
                          : handleSaveLocalReceipts(item.id, toAssign, toUnassign)}
                        onClose={() => { setEditorTripId(null); setEditorLocalId(null); }}
                      />
                    ) : (
                      <>
                        <ReceiptMiniList
                          receipts={receipts}
                          onUpdated={updated => {
                            if (isTrip) {
                              setTripReceipts(m => ({ ...m, [item.id]: m[item.id]?.map(r => r.id === updated.id ? { ...r, ...updated } : r) || [] }));
                            } else {
                              setLocalReceipts(m => ({ ...m, [item.id]: m[item.id]?.map(r => r.id === updated.id ? { ...r, ...updated } : r) || [] }));
                            }
                          }}
                        />
                        <button
                          onClick={() => isTrip ? setEditorTripId(item.id) : setEditorLocalId(item.id)}
                          className="mt-3 text-xs text-primary-700 hover:text-primary-900 font-medium hover:underline"
                        >
                          Edit Receipts
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )}

              {isDeleting && (
                <div className="px-4 py-3 bg-red-50 border-t border-red-100 flex items-center gap-3">
                  <p className="text-sm text-red-700 flex-1">Delete "{item.description}"? Receipts will be unassigned.</p>
                  <button
                    onClick={() => isTrip ? confirmDeleteTrip(item.id) : confirmDeleteLocal(item.id)}
                    className="text-sm px-3 py-1 bg-red-600 text-white rounded hover:bg-red-700 transition-colors"
                  >Delete</button>
                  <button
                    onClick={() => isTrip ? setDeletingTripId(null) : setDeletingLocalId(null)}
                    className="text-sm px-3 py-1 btn-secondary"
                  >Cancel</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
