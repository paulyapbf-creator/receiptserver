import { useState, useRef, useCallback } from 'react';
import { importReceiptFile, updateReceipt } from '../api';
import type { ServerReceipt } from '../types';
import { RECEIPT_CATEGORIES } from '../constants';

interface ImportedItem {
  file: File;
  status: 'pending' | 'processing' | 'done' | 'error';
  receipt?: ServerReceipt;
  ocrText?: string;
  error?: string;
  previewUrl?: string;
  duplicate?: ServerReceipt | null;
  // editable fields
  date: string;
  merchantName: string;
  description: string;
  amount: string;
  currency: string;
  saved: boolean;
}

const CURRENCIES = ['MYR','USD','SGD','THB','IDR','JPY','EUR','GBP','VND','AUD','CNY','BND','PHP','KRW','MMK'];

interface Props {
  onImported: () => void;
  onViewReceipts: () => void;
}

export default function ImportPanel({ onImported, onViewReceipts }: Props) {
  const [items, setItems]     = useState<ImportedItem[]>([]);
  const [processing, setProcessing] = useState(false);
  const [expandedOcr, setExpandedOcr] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handlePickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    const newItems: ImportedItem[] = files.map(f => ({
      file: f,
      status: 'pending',
      date: '', merchantName: '', description: '', amount: '', currency: 'MYR',
      saved: false,
    }));
    setItems(prev => {
      const existingNames = new Set(prev.map(i => i.file.name + i.file.size));
      return [...prev, ...newItems.filter(i => !existingNames.has(i.file.name + i.file.size))];
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleProcessAll = useCallback(async () => {
    const pending = items.filter(i => i.status === 'pending');
    if (!pending.length) return;
    setProcessing(true);
    const ocrKey = localStorage.getItem('ocr_space_key') || undefined;

    for (let i = 0; i < items.length; i++) {
      if (items[i].status !== 'pending') continue;
      setItems(prev => prev.map((it, idx) => idx === i ? { ...it, status: 'processing' } : it));
      try {
        const { receipt, ocrText, duplicate } = await importReceiptFile(items[i].file, ocrKey);
        const previewUrl = URL.createObjectURL(items[i].file);
        setItems(prev => prev.map((it, idx) => idx === i ? {
          ...it,
          status: 'done',
          receipt,
          ocrText,
          previewUrl,
          duplicate,
          date:         receipt.date,
          merchantName: receipt.merchantName,
          description:  receipt.description,
          amount:       receipt.amount.toFixed(2),
          currency:     receipt.currency,
        } : it));
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        setItems(prev => prev.map((it, idx) => idx === i ? { ...it, status: 'error', error: msg } : it));
      }
    }

    setProcessing(false);
    onImported();
  }, [items, onImported]);

  const handleSave = async (idx: number) => {
    const item = items[idx];
    if (!item.receipt) return;
    try {
      await updateReceipt(item.receipt.id, {
        date:         item.date,
        merchantName: item.merchantName,
        description:  item.description,
        amount:       parseFloat(item.amount) || 0,
        currency:     item.currency,
      });
      setItems(prev => prev.map((it, i) => i === idx ? { ...it, saved: true } : it));
      onImported();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const updateField = (idx: number, field: keyof ImportedItem, value: string) => {
    setItems(prev => prev.map((it, i) => i === idx ? { ...it, [field]: value } : it));
  };

  const removeItem = (idx: number) => {
    setItems(prev => {
      const item = prev[idx];
      if (item?.previewUrl) URL.revokeObjectURL(item.previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const pendingCount = items.filter(i => i.status === 'pending').length;
  const doneCount    = items.filter(i => i.status === 'done').length;
  const savedCount   = items.filter(i => i.saved).length;

  return (
    <div className="space-y-4">
      {/* Top bar */}
      <div className="card p-4 flex flex-wrap items-center gap-3">
        <label className="btn-primary cursor-pointer">
          Pick Files
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.pdf"
            multiple
            className="hidden"
            onChange={handlePickFiles}
          />
        </label>

        {items.length > 0 && (
          <button
            onClick={handleProcessAll}
            disabled={processing || pendingCount === 0}
            className="btn-primary disabled:opacity-50"
          >
            {processing ? 'Processing…' : `OCR ${pendingCount} file${pendingCount !== 1 ? 's' : ''}`}
          </button>
        )}

        <div className="flex-1" />

        {savedCount > 0 && (
          <button onClick={onViewReceipts} className="btn-secondary text-sm">
            View {savedCount} receipt{savedCount !== 1 ? 's' : ''} →
          </button>
        )}

        {items.length > 0 && (
          <span className="text-xs text-gray-400">
            {doneCount}/{items.length} OCR'd · {savedCount} saved
          </span>
        )}
      </div>

      {/* File list */}
      {items.length === 0 ? (
        <div className="card p-16 flex flex-col items-center justify-center gap-3 text-center">
          <div className="text-5xl">📂</div>
          <p className="text-gray-500 font-medium">Pick receipt files to import</p>
          <p className="text-sm text-gray-400">
            Supports JPG, PNG, WebP, and PDF — OCR.space will extract the text automatically.
          </p>
          {!localStorage.getItem('ocr_space_key') && (
            <p className="text-xs text-amber-500">
              No OCR.space API key set — configure it in the Settings tab.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {items.map((item, idx) => (
            <div key={idx} className={`card p-4 border-l-4 ${
              item.saved        ? 'border-l-green-500' :
              item.status === 'error'      ? 'border-l-red-400' :
              item.status === 'processing' ? 'border-l-yellow-400' :
              item.status === 'done'       ? 'border-l-blue-400' :
              'border-l-gray-200'
            }`}>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg shrink-0">
                    {item.file.type === 'application/pdf' ? '📄' : '🖼️'}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-700 truncate">{item.file.name}</p>
                    <p className="text-xs text-gray-400">{fileSizeLabel(item.file.size)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={item.status} saved={item.saved} />
                  {item.duplicate && !item.saved && (
                    <span className="text-xs bg-orange-100 text-orange-700 border border-orange-300 px-2 py-0.5 rounded-full font-medium">Duplicate</span>
                  )}
                  {item.status !== 'processing' && (
                    <button onClick={() => removeItem(idx)} className="text-gray-300 hover:text-gray-500 text-lg leading-none">×</button>
                  )}
                </div>
              </div>

              {item.status === 'error' && (
                <p className="text-sm text-red-600 bg-red-50 rounded px-3 py-2">{item.error}</p>
              )}

              {item.status === 'done' && (
                <div className="space-y-3">
                  <div className={item.previewUrl ? 'flex gap-3' : ''}>
                    {item.previewUrl && (
                      <div className="shrink-0 w-128 rounded overflow-hidden border border-gray-200 bg-gray-50" style={{ width: '512px' }}>
                        {item.file.type === 'application/pdf' ? (
                          <iframe
                            src={item.previewUrl}
                            className="w-full"
                            style={{ height: '360px' }}
                            title="Receipt preview"
                          />
                        ) : (
                          <img
                            src={item.previewUrl}
                            alt="Receipt preview"
                            className="w-full h-60 object-contain"
                          />
                        )}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Date</label>
                      <input
                        type="date"
                        value={item.date}
                        onChange={e => updateField(idx, 'date', e.target.value)}
                        className="input text-sm"
                        disabled={item.saved}
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <label className="block text-xs font-medium text-gray-500 mb-1">Merchant</label>
                      <input
                        type="text"
                        value={item.merchantName}
                        onChange={e => updateField(idx, 'merchantName', e.target.value)}
                        className="input text-sm"
                        disabled={item.saved}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Category</label>
                      <select
                        value={item.description}
                        onChange={e => updateField(idx, 'description', e.target.value)}
                        className="input text-sm"
                        disabled={item.saved}
                      >
                        <option value="">— Select —</option>
                        {RECEIPT_CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Amount</label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={item.amount}
                        onChange={e => updateField(idx, 'amount', e.target.value)}
                        className="input text-sm"
                        disabled={item.saved}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-gray-500 mb-1">Currency</label>
                      <select
                        value={item.currency}
                        onChange={e => updateField(idx, 'currency', e.target.value)}
                        className="input text-sm"
                        disabled={item.saved}
                      >
                        {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                      </select>
                    </div>
                  </div>

                  {/* OCR text toggle */}
                  <div>
                    <button
                      onClick={() => setExpandedOcr(expandedOcr === idx ? null : idx)}
                      className="text-xs text-gray-400 hover:text-gray-600"
                    >
                      {expandedOcr === idx ? '▲ Hide' : '▼ Show'} raw OCR text
                    </button>
                    {expandedOcr === idx && (
                      <pre className="mt-2 text-xs text-gray-500 bg-gray-50 rounded p-3 max-h-48 overflow-y-auto whitespace-pre-wrap">
                        {item.ocrText}
                      </pre>
                    )}
                  </div>

                  {item.duplicate && !item.saved && (
                    <div className="text-xs bg-orange-50 border border-orange-200 text-orange-700 rounded px-3 py-2">
                      ⚠ Possible duplicate of <strong>{item.duplicate.merchantName}</strong> on {item.duplicate.date} ({item.duplicate.currency} {item.duplicate.amount.toFixed(2)})
                    </div>
                  )}

                  {!item.saved && (
                    <div className="flex gap-2">
                      <button onClick={() => handleSave(idx)} className="btn-primary text-sm">
                        Save Receipt
                      </button>
                      <button onClick={() => removeItem(idx)} className="btn-secondary text-sm">
                        Discard
                      </button>
                    </div>
                  )}

                  {item.saved && (
                    <p className="text-sm text-green-600 font-medium">✓ Saved to receipts</p>
                  )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusBadge({ status, saved }: { status: ImportedItem['status']; saved: boolean }) {
  if (saved) return <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">Saved</span>;
  if (status === 'pending')    return <span className="text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">Pending</span>;
  if (status === 'processing') return <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-0.5 rounded-full animate-pulse">Processing…</span>;
  if (status === 'done')       return <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">Review</span>;
  if (status === 'error')      return <span className="text-xs bg-red-100 text-red-700 px-2 py-0.5 rounded-full">Error</span>;
  return null;
}

function fileSizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
