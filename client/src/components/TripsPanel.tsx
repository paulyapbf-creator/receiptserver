import { useState, useEffect } from 'react';
import { getTrips, getLocalPeriods, getTripReceipts, getLocalPeriodReceipts } from '../api';
import type { ServerTrip, ServerLocalPeriod, ServerReceipt } from '../types';

function formatDate(iso: string) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

function formatCurrency(n: number, currency = 'MYR') {
  return `${currency} ${n.toFixed(2)}`;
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

export default function TripsPanel() {
  const [trips, setTrips]           = useState<ServerTrip[]>([]);
  const [locals, setLocals]         = useState<ServerLocalPeriod[]>([]);
  const [loading, setLoading]       = useState(true);
  const [expandedTrip, setExpandedTrip]   = useState<number | null>(null);
  const [expandedLocal, setExpandedLocal] = useState<number | null>(null);
  const [tripReceipts, setTripReceipts]   = useState<Record<number, ServerReceipt[]>>({});
  const [localReceipts, setLocalReceipts] = useState<Record<number, ServerReceipt[]>>({});
  const [activeSection, setActiveSection] = useState<'trips' | 'local'>('trips');

  useEffect(() => {
    Promise.all([getTrips(), getLocalPeriods()])
      .then(([t, l]) => { setTrips(t.trips); setLocals(l.localPeriods); })
      .finally(() => setLoading(false));
  }, []);

  const toggleTrip = async (id: number) => {
    if (expandedTrip === id) { setExpandedTrip(null); return; }
    setExpandedTrip(id);
    if (!tripReceipts[id]) {
      const { trip } = await getTripReceipts(id);
      setTripReceipts(m => ({ ...m, [id]: trip.receipts }));
    }
  };

  const toggleLocal = async (id: number) => {
    if (expandedLocal === id) { setExpandedLocal(null); return; }
    setExpandedLocal(id);
    if (!localReceipts[id]) {
      const { localPeriod } = await getLocalPeriodReceipts(id);
      setLocalReceipts(m => ({ ...m, [id]: localPeriod.receipts }));
    }
  };

  if (loading) return <div className="card p-8 text-center text-gray-400">Loading...</div>;

  return (
    <div className="space-y-4">
      {/* Section toggle */}
      <div className="flex gap-2">
        <button
          onClick={() => setActiveSection('trips')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeSection === 'trips' ? 'bg-primary-700 text-white' : 'btn-secondary'}`}
        >
          Trips ({trips.length})
        </button>
        <button
          onClick={() => setActiveSection('local')}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${activeSection === 'local' ? 'bg-primary-700 text-white' : 'btn-secondary'}`}
        >
          Local Periods ({locals.length})
        </button>
      </div>

      {activeSection === 'trips' && (
        <div className="space-y-3">
          {trips.length === 0 && <div className="card p-8 text-center text-gray-400">No trips synced yet.</div>}
          {trips.map(t => (
            <div key={t.id} className="card overflow-hidden">
              <button
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-50 transition-colors text-left"
                onClick={() => toggleTrip(t.id)}
              >
                <div>
                  <p className="font-semibold text-gray-900">{t.description}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{formatDate(t.dateFrom)} – {formatDate(t.dateTo)} · {t.receiptCount} receipts</p>
                </div>
                <div className="flex items-center gap-4">
                  <TotalsDisplay totals={t.totals} />
                  <span className="text-gray-400">{expandedTrip === t.id ? '▲' : '▼'}</span>
                </div>
              </button>
              {expandedTrip === t.id && (
                <div className="px-4 pb-4 border-t border-gray-100">
                  <ReceiptMiniList receipts={tripReceipts[t.id] || []} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {activeSection === 'local' && (
        <div className="space-y-3">
          {locals.length === 0 && <div className="card p-8 text-center text-gray-400">No local periods synced yet.</div>}
          {locals.map(lp => (
            <div key={lp.id} className="card overflow-hidden">
              <button
                className="w-full px-4 py-3 flex items-center justify-between hover:bg-gray-50 transition-colors text-left"
                onClick={() => toggleLocal(lp.id)}
              >
                <div>
                  <p className="font-semibold text-gray-900">{lp.description}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{lp.periodType} · {formatDate(lp.dateFrom)} – {formatDate(lp.dateTo)} · {lp.receiptCount} receipts</p>
                </div>
                <div className="flex items-center gap-4">
                  <TotalsDisplay totals={lp.totals} />
                  <span className="text-gray-400">{expandedLocal === lp.id ? '▲' : '▼'}</span>
                </div>
              </button>
              {expandedLocal === lp.id && (
                <div className="px-4 pb-4 border-t border-gray-100">
                  <ReceiptMiniList receipts={localReceipts[lp.id] || []} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
