import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Factory,
  Gauge,
  Package,
  RefreshCw,
  ShoppingCart,
  Truck,
} from 'lucide-react';
import { fetchDashboardSummaryApi } from '../../api/dashboard.js';
import { useAuth } from '../../context/AuthContext.jsx';

const PILL_STYLES = {
  Draft: 'bg-slate-100 text-slate-700 hover:bg-slate-200',
  Confirmed: 'bg-blue-50 text-blue-700 hover:bg-blue-100',
  'Partially Delivered': 'bg-amber-50 text-amber-700 hover:bg-amber-100',
  'Fully Delivered': 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
  'Partially Received': 'bg-amber-50 text-amber-700 hover:bg-amber-100',
  'Fully Received': 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
  'In-Progress': 'bg-amber-50 text-amber-700 hover:bg-amber-100',
  'To Close': 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100',
  Done: 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100',
  Late: 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100',
};

function BreakdownCard({ title, icon: Icon, basePath, data, statuses }) {
  const navigate = useNavigate();
  if (!data) return null;

  const go = (status, mine = false) => {
    const params = new URLSearchParams();
    if (status) params.set('status', status);
    if (mine) params.set('mine', 'true');
    navigate(`${basePath}?${params.toString()}`);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className="w-4 h-4 text-slate-700" />
          <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        </div>
        <Link to={basePath} className="text-xs font-medium text-blue-600 hover:underline">
          Open all →
        </Link>
      </div>

      <div className="space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="w-8 font-bold text-slate-400 uppercase text-[11px]">All</span>
          {statuses.map((st) => (
            <button
              key={`all-${st}`}
              type="button"
              onClick={() => go(st, false)}
              className={`px-2.5 py-1 rounded-full font-medium transition ${
                PILL_STYLES[st] || 'bg-slate-100 text-slate-700'
              }`}
            >
              <strong>{data.all?.[st] ?? 0}</strong> {st}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="w-8 font-bold text-slate-400 uppercase text-[11px]">My</span>
          {statuses.map((st) => (
            <button
              key={`my-${st}`}
              type="button"
              onClick={() => go(st, true)}
              className={`px-2.5 py-1 rounded-full font-medium transition ${
                PILL_STYLES[st] || 'bg-slate-100 text-slate-700'
              }`}
            >
              <strong>{data.my?.[st] ?? 0}</strong> {st}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const { user } = useAuth();

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: fetchDashboardSummaryApi,
    refetchInterval: 15000,
  });

  const kpis = data?.kpis || {};
  const breakdowns = data?.breakdowns || {};
  const riskAlerts = data?.riskAlerts || [];
  const lowStockProducts = data?.lowStockProducts || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            App Dashboard — {user?.name || user?.loginId}
          </h1>
          <p className="text-xs text-slate-500">
            {user?.position} • Real-time operational visibility across Sales, Purchase, Manufacturing & Stock
          </p>
        </div>

        <button
          type="button"
          onClick={() => refetch()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* 6 PDF Real-Time KPI Cards + Efficiency */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Total Sales Orders</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {isLoading ? '—' : kpis.totalSalesOrders ?? 0}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Pending Deliveries</div>
          <div className="text-2xl font-bold text-blue-700 mt-1">
            {isLoading ? '—' : kpis.pendingDeliveries ?? 0}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Active MOs</div>
          <div className="text-2xl font-bold text-amber-600 mt-1">
            {isLoading ? '—' : kpis.manufacturingOrders ?? 0}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-rose-200 bg-rose-50/30 p-4 shadow-xs">
          <div className="text-[11px] font-semibold text-rose-700">Delayed Orders</div>
          <div className="text-2xl font-bold text-rose-700 mt-1">
            {isLoading ? '—' : kpis.delayedOrders ?? 0}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Total Purchase Orders</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">
            {isLoading ? '—' : kpis.totalPurchaseOrders ?? 0}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs">
          <div className="text-[11px] font-medium text-slate-500">Partial Receipts</div>
          <div className="text-2xl font-bold text-amber-700 mt-1">
            {isLoading ? '—' : kpis.partialReceipts ?? 0}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-emerald-200 bg-emerald-50/30 p-4 shadow-xs">
          <div className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
            <Gauge className="w-3.5 h-3.5" /> MO Completion
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {isLoading ? '—' : `${kpis.manufacturingCompletionRate ?? 100}%`}
          </div>
        </div>
      </div>

      {/* Excalidraw Stacked Order Breakdown Cards (All / My) */}
      <div className="space-y-4">
        <BreakdownCard
          title="Sale Orders"
          icon={ShoppingCart}
          basePath="/sales"
          data={breakdowns.sales}
          statuses={['Draft', 'Confirmed', 'Partially Delivered', 'Fully Delivered', 'Late']}
        />

        <BreakdownCard
          title="Purchase Orders"
          icon={Truck}
          basePath="/purchases"
          data={breakdowns.purchase}
          statuses={['Draft', 'Confirmed', 'Partially Received', 'Fully Received', 'Late']}
        />

        <BreakdownCard
          title="Manufacturing Orders"
          icon={Factory}
          basePath="/manufacturing"
          data={breakdowns.manufacturing}
          statuses={['Draft', 'Confirmed', 'In-Progress', 'To Close', 'Done', 'Late']}
        />
      </div>

      {/* Risk Radar & Low-Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {breakdowns.sales && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600" />
                <h2 className="text-sm font-bold text-slate-900">Delayed Order Risk Radar</h2>
              </div>
              <span className="text-[11px] text-slate-400">Due ≤ 48h or overdue</span>
            </div>

            {riskAlerts.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">
                No urgent delivery risks detected right now.
              </div>
            ) : (
              <div className="space-y-2">
                {riskAlerts.map((alert) => (
                  <Link
                    key={alert.soId}
                    to={`/sales?search=${encodeURIComponent(alert.soNumber)}`}
                    className="block rounded-lg border border-rose-200 bg-rose-50/40 p-3 text-xs hover:bg-rose-50 transition"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-slate-900">
                        {alert.soNumber} — {alert.customerName}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-rose-700 font-semibold">
                        <Clock className="w-3 h-3" />
                        {new Date(alert.expectedDate).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="text-rose-700 mt-1">{alert.reasons.join(' • ')}</div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {lowStockProducts && (
          <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-amber-600" />
                <h2 className="text-sm font-bold text-slate-900">
                  Low-Stock Watchlist (Free To Use ≤ 5)
                </h2>
              </div>
              <Link to="/products" className="text-xs text-blue-600 hover:underline">
                View Products →
              </Link>
            </div>

            {lowStockProducts.length === 0 ? (
              <div className="text-xs text-slate-500 py-4">All products are comfortably stocked.</div>
            ) : (
              <div className="divide-y divide-slate-100 text-xs">
                {lowStockProducts.map((p) => (
                  <div key={p._id} className="py-2 flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-slate-900">{p.name}</span>{' '}
                      <span className="font-mono text-[11px] text-slate-400">({p.reference})</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {p.strategy}
                      </span>
                      <span
                        className={`font-semibold px-2 py-0.5 rounded-full ${
                          p.freeToUseQty <= 0
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {p.freeToUseQty} {p.unit} free
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
