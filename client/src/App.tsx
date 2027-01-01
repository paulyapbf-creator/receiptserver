import { useState, useEffect, useCallback, useRef } from 'react';
import { getReceipts, getStats, getVersion, updateVersion, uploadApk, getReceiptById } from './api';
import type { ServerReceipt, Stats, VersionInfo } from './types';

import StatsPanel from './components/StatsPanel';
import ReceiptTable from './components/ReceiptTable';
import ReceiptDetail from './components/ReceiptDetail';
import TripsPanel from './components/TripsPanel';
import ImportPanel from './components/ImportPanel';

type Tab = 'receipts' | 'import' | 'trips' | 'stats' | 'settings';

function SettingsPanel() {
  const [ver, setVer]         = useState<VersionInfo | null>(null);
  const [saving, setSaving]   = useState(false);
  const [saved, setSaved]     = useState(false);
  const [error, setError]     = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [uploadErr, setUploadErr] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [ocrKey, setOcrKey]   = useState(() => localStorage.getItem('ocr_space_key') || '');
  const [ocrKeySaved, setOcrKeySaved] = useState(false);

  const handleSaveOcrKey = () => {
    localStorage.setItem('ocr_space_key', ocrKey);
    setOcrKeySaved(true);
    setTimeout(() => setOcrKeySaved(false), 2000);
  };

  useEffect(() => { getVersion().then(setVer); }, []);

  const [uploadPct, setUploadPct] = useState(0);

  const handleUploadApk = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setUploadErr(''); setUploadMsg(''); setUploadPct(0);
    try {
      const result = await uploadApk(file, pct => setUploadPct(pct));
      setUploadMsg(`Uploaded: ${result.filename}`);
      setVer(v => v ? { ...v, downloadUrl: result.downloadUrl } : v);
    } catch (err: unknown) {
      setUploadErr(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
      setUploadPct(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async () => {
    if (!ver) return;
    setSaving(true); setError('');
    try {
      await updateVersion(ver);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const serverUrl = window.location.origin;

  return (
    <div className="max-w-2xl space-y-6">
      {/* Endpoints Info */}
      <div className="card p-5 space-y-4">
        <h3 className="font-semibold text-gray-700">Mobile App Endpoints</h3>
        <p className="text-sm text-gray-500">
          Configure your ScanReceipt mobile app with this Host URL:
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 bg-gray-100 px-3 py-2 rounded text-sm font-mono text-primary-800 break-all">
            {serverUrl}
          </code>
          <button
            onClick={() => navigator.clipboard.writeText(serverUrl)}
            className="btn-secondary shrink-0"
          >
            Copy
          </button>
        </div>
        <div className="text-xs text-gray-400 space-y-1 font-mono bg-gray-50 rounded p-3">
          <div><span className="text-green-600">POST</span> {serverUrl}/api/receipts/sync</div>
          <div><span className="text-blue-600">GET</span>  {serverUrl}/api/version</div>
          <div><span className="text-blue-600">GET</span>  {serverUrl}/api/stats</div>
        </div>
      </div>

      {/* APK Upload */}
      <div className="card p-5 space-y-4">
        <h3 className="font-semibold text-gray-700">Upload APK</h3>
        <p className="text-sm text-gray-500">
          Upload a locally-built APK to host it on this server. The download URL will be filled in automatically.
        </p>
        <div className="flex items-center gap-3">
          <input
            ref={fileInputRef}
            type="file"
            accept=".apk"
            onChange={handleUploadApk}
            disabled={uploading}
            className="text-sm text-gray-600 file:mr-3 file:btn-secondary file:cursor-pointer file:border-0"
          />
          {uploading && (
          <span className="text-sm text-gray-400">
            Uploading{uploadPct > 0 ? ` ${uploadPct}%` : '…'}
          </span>
        )}
        </div>
        {uploadMsg && <p className="text-sm text-green-600">{uploadMsg}</p>}
        {uploadErr && <p className="text-sm text-red-600">{uploadErr}</p>}
      </div>

      {/* OCR.space API Key */}
      <div className="card p-5 space-y-4">
        <h3 className="font-semibold text-gray-700">OCR.space API Key</h3>
        <p className="text-sm text-gray-500">
          Used by the Import tab to extract text from receipt images and PDFs.
          Get a free key at <span className="font-mono text-xs">ocr.space/ocrapi</span> (25,000 calls/month).
        </p>
        <div className="flex items-center gap-2">
          <input
            className="input flex-1"
            type="text"
            value={ocrKey}
            onChange={e => setOcrKey(e.target.value)}
            placeholder="K84881055288957"
          />
          <button onClick={handleSaveOcrKey} className="btn-primary shrink-0">
            Save
          </button>
          {ocrKeySaved && <span className="text-sm text-green-600">Saved!</span>}
        </div>
      </div>

      {/* Version Management */}
      <div className="card p-5 space-y-4">
        <h3 className="font-semibold text-gray-700">App Version Management</h3>
        <p className="text-sm text-gray-500">
          Control what version the mobile app sees when it checks for updates.
          Set the download URL to point to your APK file.
        </p>

        {ver ? (
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Latest Version Number
              </label>
              <input
                className="input"
                value={ver.version}
                onChange={e => setVer(v => v && ({ ...v, version: e.target.value }))}
                placeholder="1.0.0"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                APK Download URL
              </label>
              <input
                className="input"
                value={ver.downloadUrl}
                onChange={e => setVer(v => v && ({ ...v, downloadUrl: e.target.value }))}
                placeholder="https://yourserver.com/downloads/scanreceipt.apk"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Release Notes
              </label>
              <textarea
                className="input h-20 resize-none"
                value={ver.releaseNotes}
                onChange={e => setVer(v => v && ({ ...v, releaseNotes: e.target.value }))}
                placeholder="What's new in this version..."
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="mandatory"
                checked={ver.mandatory}
                onChange={e => setVer(v => v && ({ ...v, mandatory: e.target.checked }))}
                className="h-4 w-4 text-primary-700 rounded"
              />
              <label htmlFor="mandatory" className="text-sm text-gray-700">
                Mandatory update (users must update before continuing)
              </label>
            </div>

            {error && <p className="text-sm text-red-600">{error}</p>}

            <div className="flex items-center gap-3">
              <button
                onClick={handleSave}
                disabled={saving}
                className="btn-primary"
              >
                {saving ? 'Saving...' : 'Save Version Info'}
              </button>
              {saved && <span className="text-sm text-green-600">Saved!</span>}
            </div>
          </div>
        ) : (
          <div className="animate-pulse h-32 bg-gray-100 rounded" />
        )}
      </div>
    </div>
  );
}

export default function App() {
  const [tab, setTab]               = useState<Tab>('receipts');
  const [receipts, setReceipts]     = useState<ServerReceipt[]>([]);
  const [stats, setStats]           = useState<Stats | null>(null);
  const [ver, setVer]               = useState<VersionInfo | null>(null);
  const [selected, setSelected]     = useState<ServerReceipt | null>(null);
  const [loading, setLoading]       = useState(true);
  const [error, setError]           = useState('');
  const [lastSync, setLastSync]     = useState('');
  const [syncBanner, setSyncBanner] = useState<{ count: number; syncedAt: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [r, s, v] = await Promise.all([getReceipts(), getStats(), getVersion()]);
      setReceipts(r.receipts);
      setStats(s);
      setVer(v);
      if (s.syncLog.length > 0) setLastSync(s.syncLog[0].syncedAt);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, []);

  // Silent refresh — does NOT set loading=true, so ImportPanel stays mounted
  const refreshReceipts = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([getReceipts(), getStats()]);
      setReceipts(r.receipts);
      setStats(s);
      if (s.syncLog.length > 0) setLastSync(s.syncLog[0].syncedAt);
    } catch { /* ignore */ }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  // SSE: listen for sync events from mobile app
  useEffect(() => {
    const es = new EventSource('/api/events');
    es.addEventListener('sync', (e) => {
      const data = JSON.parse(e.data) as { count: number; syncedAt: string };
      setSyncBanner(data);
      loadData();
      setTimeout(() => setSyncBanner(null), 6000);
    });
    return () => es.close();
  }, [loadData]);

  const handleSelect = useCallback(async (receipt: ServerReceipt | null) => {
    setSelected(receipt);
    if (!receipt) return;
    // Fetch full receipt with image data (cloudinaryUrl stripped from list)
    getReceiptById(receipt.id).then(full => setSelected(full)).catch(() => {});
  }, []);

  const handleDeleted = (id: number) => {
    setReceipts(prev => prev.filter(r => r.id !== id));
    setSelected(null);
    getStats().then(setStats);
  };

  const handleUpdated = (updated: ServerReceipt) => {
    setReceipts(prev => prev.map(r => r.id === updated.id ? updated : r));
    // Fetch full receipt with image data
    getReceiptById(updated.id).then(full => setSelected(full)).catch(() => setSelected(updated));
    getStats().then(setStats);
  };

  const TABS: { key: Tab; label: string; icon: string }[] = [
    { key: 'receipts', label: 'Receipts',        icon: '🧾' },
    { key: 'import',   label: 'Import',           icon: '📂' },
    { key: 'trips',    label: 'Oversea / Local',  icon: '✈️' },
    { key: 'stats',    label: 'Statistics',       icon: '📊' },
    { key: 'settings', label: 'Settings',         icon: '⚙️' },
  ];

  return (
    <div className="h-screen flex flex-col bg-gray-50 overflow-hidden">
      {/* Header */}
      <header className="bg-primary-900 text-white shadow-lg shrink-0">
        <div className="max-w-screen-xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl">🧾</span>
            <div>
              <h1 className="text-lg font-bold leading-tight">ScanReceipt Dashboard</h1>
              <p className="text-xs text-green-300 leading-tight">
                Receipt management portal
                {ver && <span className="ml-2 text-gray-400">· App v{ver.version}</span>}
              </p>
            </div>
          </div>
          <div className="text-right">
            {lastSync ? (
              <>
                <div className="flex items-center gap-1.5 justify-end">
                  <span className="h-2 w-2 bg-green-400 rounded-full animate-pulse" />
                  <span className="text-xs text-green-300">Connected</span>
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  Last sync: {new Date(lastSync).toLocaleString()}
                </p>
              </>
            ) : (
              <span className="text-xs text-gray-400">No syncs yet</span>
            )}
          </div>
        </div>
      </header>

      {/* Tab Bar */}
      <nav className="bg-white border-b border-gray-200 shrink-0">
        <div className="max-w-screen-xl mx-auto px-4 flex">
          {TABS.map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
                tab === t.key
                  ? 'border-primary-700 text-primary-800'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              }`}
            >
              <span>{t.icon}</span>
              <span>{t.label}</span>
              {t.key === 'receipts' && receipts.length > 0 && (
                <span className="bg-primary-100 text-primary-800 text-xs px-1.5 py-0.5 rounded-full font-semibold">
                  {receipts.length}
                </span>
              )}
            </button>
          ))}
        </div>
      </nav>

      {/* Sync banner */}
      {syncBanner && (
        <div className="bg-green-600 text-white text-sm px-4 py-2 flex items-center gap-3 shrink-0">
          <div className="h-2 w-2 rounded-full bg-white animate-pulse shrink-0" />
          <span>
            Synced {syncBanner.count} receipt{syncBanner.count !== 1 ? 's' : ''} from mobile app
            &nbsp;· {new Date(syncBanner.syncedAt).toLocaleTimeString()}
          </span>
          <div className="flex-1 h-1 bg-green-500 rounded overflow-hidden">
            <div className="h-full bg-white/70 rounded animate-[shrink_6s_linear_forwards]" style={{ width: '100%' }} />
          </div>
          <button onClick={() => setSyncBanner(null)} className="text-green-200 hover:text-white ml-2">✕</button>
        </div>
      )}

      {/* Content */}
      <main className="flex-1 overflow-hidden max-w-screen-xl mx-auto w-full px-4 py-4 flex flex-col">
        {loading ? (
          <div className="flex flex-col items-center justify-center py-24 gap-3">
            <div className="h-8 w-8 border-4 border-primary-600 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-gray-400">Loading receipts...</p>
          </div>
        ) : error ? (
          <div className="card p-8 text-center space-y-3">
            <p className="text-red-600 font-medium">Failed to connect to server</p>
            <p className="text-sm text-gray-500">{error}</p>
            <button onClick={loadData} className="btn-primary mx-auto">Retry</button>
          </div>
        ) : (
          <div className="flex-1 overflow-hidden flex flex-col">
            {tab === 'receipts' && (
              <div className="flex gap-4 flex-1 overflow-hidden">
                <div className="flex-1 min-w-0 overflow-y-auto">
                  <ReceiptTable
                    receipts={receipts}
                    selected={selected}
                    onSelect={handleSelect}
                    onRefresh={loadData}
                    onUpdated={handleUpdated}
                  />
                </div>
                {selected && (
                  <div className="w-[440px] shrink-0 overflow-y-auto">
                    <ReceiptDetail
                      receipt={selected}
                      onClose={() => setSelected(null)}
                      onDeleted={handleDeleted}
                      onUpdated={handleUpdated}
                    />
                  </div>
                )}
              </div>
            )}

            {tab === 'import' && (
              <div className="flex-1 overflow-y-auto">
                <ImportPanel
                  onImported={refreshReceipts}
                  onViewReceipts={() => setTab('receipts')}
                />
              </div>
            )}

            {tab === 'trips' && (
              <div className="flex-1 overflow-y-auto">
                <TripsPanel onRefresh={loadData} />
              </div>
            )}

            {tab === 'stats' && stats && (
              <div className="flex-1 overflow-y-auto">
                <StatsPanel stats={stats} />
              </div>
            )}

            {tab === 'settings' && (
              <div className="flex-1 overflow-y-auto">
                <SettingsPanel />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
