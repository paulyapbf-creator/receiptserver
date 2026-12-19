import { useState, useEffect } from 'react';
import type { ServerReceipt, ServerTrip, ServerLocalPeriod } from '../types';
import { deleteReceipt, assignReceipt, getTrips, getLocalPeriods } from '../api';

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
    <div className="card flex flex-col h-full">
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
          {receipt.description && (
            <div className="flex justify-between py-1.5 border-b border-gray-100">
              <dt className="text-gray-500 font-medium">Category</dt>
              <dd className="text-gray-900 text-right">{receipt.description}</dd>
            </div>
          )}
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
      <div className="px-4 py-3 border-t border-gray-200 flex justify-end gap-2">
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
  );
}
