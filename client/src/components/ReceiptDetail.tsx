import { useState, useEffect } from 'react';
import type { ServerReceipt, ServerTrip, ServerLocalPeriod } from '../types';
import { deleteReceipt, assignReceipt, getTrips, getLocalPeriods, updateReceipt } from '../api';
import { RECEIPT_CATEGORIES } from '../constants';

interface Props {
  receipt: ServerReceipt;
  onClose: () => void;
  onDeleted: (id: number) => void;
  onUpdated: (receipt: ServerReceipt) => void;
}

function formatCurrency(n: number, currency = 'MYR') {
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(iso: string) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatDateTime(iso: string) {
  if (!iso) return '-';
  return new Date(iso).toLocaleString();
}

function printReceipt(receipt: ServerReceipt) {
  const imgUrl = receipt.cloudinaryUrl || receipt.imageUri || '';
  const assignment = receipt.trip || receipt.localPeriod;
  const status = receipt.status || 'unassigned';
  const statusLabel = status === 'trip' ? 'Oversea' : status === 'local' ? 'Local' : 'Unassigned';

  const imgHtml = imgUrl
    ? imgUrl.startsWith('data:application/pdf')
      ? `<iframe src="${imgUrl}" style="width:100%;height:500px;border:1px solid #ddd;border-radius:6px;"></iframe>`
      : `<img src="${imgUrl}" style="max-width:100%;max-height:400px;object-fit:contain;border:1px solid #ddd;border-radius:6px;display:block;margin:0 auto;" />`
    : '';

  const assignHtml = assignment
    ? `<tr><td>Assignment</td><td>${assignment.description}${assignment.dateFrom ? ` (${formatDate(assignment.dateFrom)} – ${formatDate(assignment.dateTo)})` : ''}</td></tr>`
    : '';

  const win = window.open('', '_blank', 'width=800,height=900');
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Receipt — ${receipt.merchantName}</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 32px; color: #111; }
    h1 { font-size: 22px; margin: 0 0 4px; }
    .sub { color: #555; font-size: 13px; margin-bottom: 24px; }
    .amount { font-size: 36px; font-weight: bold; color: #1B5E20; margin: 16px 0; }
    .badge { display:inline-block; padding:2px 10px; border-radius:12px; font-size:12px; font-weight:600;
      background:${status === 'trip' ? '#dbeafe' : status === 'local' ? '#dcfce7' : '#f3f4f6'};
      color:${status === 'trip' ? '#1e40af' : status === 'local' ? '#166534' : '#374151'}; }
    table { width:100%; border-collapse:collapse; margin:20px 0; }
    td { padding:8px 10px; border-bottom:1px solid #eee; font-size:13px; }
    td:first-child { color:#555; width:140px; font-weight:500; }
    .img-wrap { text-align:center; margin:20px 0; }
    .footer { margin-top:32px; font-size:11px; color:#aaa; border-top:1px solid #eee; padding-top:12px; }
    @media print { body { margin:16px; } }
  </style></head><body>
  <h1>Receipt</h1>
  <div class="sub">Printed on ${new Date().toLocaleString()}</div>
  <div class="amount">${formatCurrency(receipt.amount, receipt.currency)}</div>
  <span class="badge">${statusLabel}</span>
  <table>
    <tr><td>Merchant</td><td><strong>${receipt.merchantName}</strong></td></tr>
    <tr><td>Date</td><td>${formatDate(receipt.date)}</td></tr>
    ${receipt.description ? `<tr><td>Category</td><td>${receipt.description}</td></tr>` : ''}
    <tr><td>Currency</td><td>${receipt.currency}</td></tr>
    ${assignHtml}
    <tr><td>Synced At</td><td>${formatDateTime(receipt.syncedAt)}</td></tr>
    ${receipt.deviceCreatedAt ? `<tr><td>Device Created</td><td>${formatDateTime(receipt.deviceCreatedAt)}</td></tr>` : ''}
  </table>
  ${imgHtml ? `<div class="img-wrap">${imgHtml}</div>` : ''}
  <div class="footer">ScanReceipt · Source ID #${receipt.sourceId}</div>
  <script>window.onload = function(){ window.print(); }<\/script>
  </body></html>`);
  win.document.close();
}

const STATUS_COLORS: Record<string, string> = {
  trip:        'bg-blue-100 text-blue-800',
  local:       'bg-green-100 text-green-800',
  unassigned:  'bg-gray-100 text-gray-600',
};

export default function ReceiptDetail({ receipt, onClose, onDeleted, onUpdated }: Props) {
  const [showOcr, setShowOcr]           = useState(false);
  const [deleting, setDeleting]         = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [imgError, setImgError]         = useState(false);
  const [lightbox, setLightbox]         = useState(false);

  // Assignment editor
  const [editing, setEditing]           = useState(false);
  const [assignType, setAssignType]     = useState<'trip' | 'local' | 'unassigned'>(
    (receipt.status as 'trip' | 'local' | 'unassigned') || 'unassigned'
  );
  const [assignRefId, setAssignRefId]   = useState<number | ''>(
    receipt.tripId ?? receipt.localId ?? ''
  );
  const [trips, setTrips]               = useState<ServerTrip[]>([]);
  const [locals, setLocals]             = useState<ServerLocalPeriod[]>([]);
  const [saving, setSaving]             = useState(false);
  const [assignError, setAssignError]   = useState('');

  const imgUrl = receipt.cloudinaryUrl || receipt.imageUri || '';

  // Category inline edit
  const [editingCategory, setEditingCategory] = useState(false);
  const [categoryVal, setCategoryVal]         = useState(receipt.description || '');
  const [categorySaving, setCategorySaving]   = useState(false);

  useEffect(() => { setCategoryVal(receipt.description || ''); setEditingCategory(false); }, [receipt.id, receipt.description]);

  const handleSaveCategory = async () => {
    setCategorySaving(true);
    try {
      const { receipt: updated } = await updateReceipt(receipt.id, { description: categoryVal });
      onUpdated(updated);
      setEditingCategory(false);
    } catch { /* ignore */ } finally { setCategorySaving(false); }
  };

  useEffect(() => {
    if (editing && trips.length === 0 && locals.length === 0) {
      Promise.all([getTrips(), getLocalPeriods()])
        .then(([t, l]) => { setTrips(t.trips); setLocals(l.localPeriods); });
    }
  }, [editing]);

  // Reset editor state when receipt changes
  useEffect(() => {
    setAssignType((receipt.status as 'trip' | 'local' | 'unassigned') || 'unassigned');
    setAssignRefId(receipt.tripId ?? receipt.localId ?? '');
    setEditing(false);
    setAssignError('');
  }, [receipt.id]);

  // Reset image error when cloudinaryUrl updates (e.g. after lazy-load fetch)
  useEffect(() => { setImgError(false); }, [receipt.cloudinaryUrl]);

  const handleSaveAssign = async () => {
    if ((assignType === 'trip' || assignType === 'local') && !assignRefId) {
      setAssignError('Please select a destination.');
      return;
    }
    setSaving(true);
    setAssignError('');
    try {
      const { receipt: updated } = await assignReceipt(receipt.id, assignType, assignRefId || undefined);
      onUpdated(updated);
      setEditing(false);
    } catch (e: unknown) {
      setAssignError(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setDeleting(true);
    try {
      await deleteReceipt(receipt.id);
      onDeleted(receipt.id);
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const assignment = receipt.trip || receipt.localPeriod;
  const status = receipt.status || 'unassigned';

  return (
    <div className="card flex flex-col min-h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 bg-primary-50 rounded-t-lg">
        <h2 className="font-semibold text-primary-900 text-sm">Receipt Detail</h2>
        <button onClick={onClose} className="text-gray-400 hover:text-gray-600 text-lg leading-none">✕</button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Amount highlight */}
        <div className="text-center py-4 bg-primary-50 rounded-lg">
          <p className="text-3xl font-bold text-primary-800">{formatCurrency(receipt.amount, receipt.currency)}</p>
          <p className="text-sm text-gray-500 mt-1">{receipt.merchantName}</p>
          <span className={`inline-block mt-2 px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLORS[status] || STATUS_COLORS.unassigned}`}>
            {status}
          </span>
        </div>

        {/* Receipt Image / PDF */}
        {imgUrl && !imgError && (
          imgUrl.startsWith('data:application/pdf') ? (
            <div className="border border-gray-200 rounded-lg overflow-hidden bg-gray-50">
              <iframe
                src={imgUrl}
                className="w-full"
                style={{ height: '480px' }}
                title="Receipt PDF"
              />
            </div>
          ) : (
            <>
              <div
                className="border border-gray-200 rounded-lg overflow-hidden bg-gray-50 cursor-zoom-in"
                onClick={() => setLightbox(true)}
                title="Click to enlarge"
              >
                <img
                  src={imgUrl}
                  alt="Receipt"
                  className="w-full object-contain max-h-72"
                  onError={() => setImgError(true)}
                />
              </div>
              {lightbox && (
                <div
                  className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
                  onClick={() => setLightbox(false)}
                >
                  <img
                    src={imgUrl}
                    alt="Receipt full size"
                    className="max-w-full max-h-full object-contain rounded shadow-2xl"
                    onClick={e => e.stopPropagation()}
                  />
                  <button
                    className="absolute top-4 right-4 text-white text-2xl bg-black/40 rounded-full w-9 h-9 flex items-center justify-center hover:bg-black/70"
                    onClick={() => setLightbox(false)}
                  >✕</button>
                </div>
              )}
            </>
          )
        )}

        {/* Fields */}
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between py-1.5 border-b border-gray-100">
            <dt className="text-gray-500 font-medium">Date</dt>
            <dd className="text-gray-900">{formatDate(receipt.date)}</dd>
          </div>
          <div className="flex justify-between py-1.5 border-b border-gray-100">
            <dt className="text-gray-500 font-medium">Merchant</dt>
            <dd className="text-gray-900 text-right max-w-[60%]">{receipt.merchantName}</dd>
          </div>
          <div className="flex justify-between items-center py-1.5 border-b border-gray-100">
            <dt className="text-gray-500 font-medium shrink-0">Category</dt>
            {editingCategory ? (
              <dd className="flex items-center gap-1 ml-2 flex-1 justify-end">
                <select
                  className="input text-xs py-0.5 flex-1 max-w-[160px]"
                  value={categoryVal}
                  onChange={e => setCategoryVal(e.target.value)}
                  autoFocus
                >
                  <option value="">— None —</option>
                  {RECEIPT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
                <button onClick={handleSaveCategory} disabled={categorySaving} className="text-xs text-primary-700 font-medium hover:underline whitespace-nowrap">
                  {categorySaving ? '…' : 'Save'}
                </button>
                <button onClick={() => setEditingCategory(false)} className="text-xs text-gray-400 hover:text-gray-600">✕</button>
              </dd>
            ) : (
              <dd className="flex items-center gap-2 text-right">
                <span className="text-gray-900 text-sm">{receipt.description || <span className="text-gray-400 italic">None</span>}</span>
                <button onClick={() => setEditingCategory(true)} className="text-xs text-blue-600 hover:text-blue-800 font-medium shrink-0">Edit</button>
              </dd>
            )}
          </div>
          <div className="flex justify-between py-1.5 border-b border-gray-100">
            <dt className="text-gray-500 font-medium">Currency</dt>
            <dd className="text-gray-900 font-mono">{receipt.currency || 'MYR'}</dd>
          </div>
          <div className="flex justify-between py-1.5 border-b border-gray-100">
            <dt className="text-gray-500 font-medium">Synced At</dt>
            <dd className="text-gray-500 text-xs text-right">{formatDateTime(receipt.syncedAt)}</dd>
          </div>
          {receipt.deviceCreatedAt && (
            <div className="flex justify-between py-1.5 border-b border-gray-100">
              <dt className="text-gray-500 font-medium">Device Created</dt>
              <dd className="text-gray-500 text-xs text-right">{formatDateTime(receipt.deviceCreatedAt)}</dd>
            </div>
          )}
          <div className="flex justify-between py-1.5 border-b border-gray-100">
            <dt className="text-gray-500 font-medium">Source ID</dt>
            <dd className="text-gray-400 text-xs font-mono">#{receipt.sourceId}</dd>
          </div>
        </dl>

        {/* Assignment section */}
        <div className="border border-gray-200 rounded-lg overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 bg-gray-50 border-b border-gray-200">
            <span className="text-xs font-semibold text-gray-600 uppercase tracking-wider">Assignment</span>
            {!editing && (
              <button onClick={() => setEditing(true)} className="text-xs text-blue-600 hover:text-blue-800 font-medium">
                Edit
              </button>
            )}
          </div>

          {!editing ? (
            <div className="px-3 py-3">
              {assignment ? (
                <div>
                  <p className="text-sm font-medium text-gray-800">{assignment.description}</p>
                  {(assignment.dateFrom || assignment.dateTo) && (
                    <p className="text-xs text-gray-400 mt-0.5">{formatDate(assignment.dateFrom)} – {formatDate(assignment.dateTo)}</p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-gray-400">Unassigned</p>
              )}
            </div>
          ) : (
            <div className="px-3 py-3 space-y-3">
              {/* Type selector */}
              <div className="flex gap-2">
                {(['unassigned', 'trip', 'local'] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => { setAssignType(t); setAssignRefId(''); }}
                    className={`flex-1 py-1.5 rounded text-xs font-medium border transition-colors ${
                      assignType === t
                        ? 'bg-primary-700 text-white border-primary-700'
                        : 'bg-white text-gray-600 border-gray-300 hover:border-primary-400'
                    }`}
                  >
                    {t === 'unassigned' ? 'None' : t === 'trip' ? 'Oversea' : 'Local'}
                  </button>
                ))}
              </div>

              {/* Destination selector */}
              {assignType === 'trip' && (
                <select
                  className="input text-sm"
                  value={assignRefId}
                  onChange={e => setAssignRefId(e.target.value ? Number(e.target.value) : '')}
                >
                  <option value="">— Select a trip —</option>
                  {trips.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.description}{t.dateFrom ? ` (${formatDate(t.dateFrom)} – ${formatDate(t.dateTo)})` : ''}
                    </option>
                  ))}
                </select>
              )}
              {assignType === 'local' && (
                <select
                  className="input text-sm"
                  value={assignRefId}
                  onChange={e => setAssignRefId(e.target.value ? Number(e.target.value) : '')}
                >
                  <option value="">— Select a period —</option>
                  {locals.map(l => (
                    <option key={l.id} value={l.id}>
                      {l.description}{l.dateFrom ? ` (${formatDate(l.dateFrom)} – ${formatDate(l.dateTo)})` : ''}
                    </option>
                  ))}
                </select>
              )}

              {assignError && <p className="text-xs text-red-600">{assignError}</p>}

              <div className="flex gap-2">
                <button onClick={handleSaveAssign} disabled={saving} className="btn-primary text-xs flex-1">
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button onClick={() => { setEditing(false); setAssignError(''); }} className="btn-secondary text-xs">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* OCR Text */}
        {receipt.rawOcrText && (
          <div>
            <button
              onClick={() => setShowOcr(v => !v)}
              className="text-xs text-blue-600 hover:text-blue-800 flex items-center gap-1"
            >
              <span>{showOcr ? '▼' : '▶'}</span>
              <span>{showOcr ? 'Hide' : 'Show'} raw OCR text</span>
            </button>
            {showOcr && (
              <pre className="mt-2 p-3 bg-gray-50 border border-gray-200 rounded text-xs text-gray-600 whitespace-pre-wrap font-mono max-h-64 overflow-y-auto">
                {receipt.rawOcrText}
              </pre>
            )}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 py-3 border-t border-gray-200 flex justify-between gap-2">
        <button onClick={() => printReceipt(receipt)} className="btn-secondary text-xs">🖨️ Print</button>
        <div className="flex gap-2">
          {confirmDelete ? (
            <>
              <span className="text-xs text-red-600 self-center mr-2">Confirm delete?</span>
              <button onClick={() => setConfirmDelete(false)} className="btn-secondary text-xs">Cancel</button>
              <button onClick={handleDelete} disabled={deleting} className="btn-danger text-xs">
                {deleting ? 'Deleting...' : 'Yes, Delete'}
              </button>
            </>
          ) : (
            <button onClick={handleDelete} className="btn-danger text-xs">Delete</button>
          )}
        </div>
      </div>
    </div>
  );
}
