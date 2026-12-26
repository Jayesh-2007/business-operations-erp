import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Factory,
  FileText,
  GitBranch,
  LayoutGrid,
  List,
  PackageCheck,
  Plus,
  Save,
  Search,
  ShoppingCart,
  Sparkles,
  Trash2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { fetchSalesTraceabilityApi } from '../../api/audit.js';
import { fetchStaffApi } from '../../api/auth.js';
import { listProductsApi } from '../../api/products.js';
import {
  cancelSalesOrderApi,
  confirmSalesOrderApi,
  createCustomerApi,
  createSalesOrderApi,
  deleteCustomerApi,
  deliverSalesOrderApi,
  listCustomersApi,
  listSalesOrdersApi,
  previewSalesImpactApi,
  updateSalesOrderApi,
} from '../../api/sales.js';
import { useAuth } from '../../context/AuthContext.jsx';

const STATUS_BADGES = {
  Draft: 'bg-slate-100 text-slate-700',
  Confirmed: 'bg-blue-50 text-blue-700',
  'Partially Delivered': 'bg-amber-50 text-amber-700',
  'Fully Delivered': 'bg-emerald-50 text-emerald-700',
  Cancelled: 'bg-rose-50 text-rose-700',
};

function isLateSo(so) {
  return (
    so.status === 'Confirmed' &&
    so.expectedDate &&
    new Date(so.expectedDate) < new Date()
  );
}

export function SalesPage() {
  const { canAccessModule } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || '');
  const [mineOnly, setMineOnly] = useState(() => searchParams.get('mine') === 'true');
  const [viewMode, setViewMode] = useState('list');
  const [selectedIds, setSelectedIds] = useState([]);
  const [editingSo, setEditingSo] = useState(null);
  const [customersOpen, setCustomersOpen] = useState(false);

  useEffect(() => {
    setSearch(searchParams.get('search') || '');
    setStatusFilter(searchParams.get('status') || '');
    setMineOnly(searchParams.get('mine') === 'true');
  }, [searchParams]);

  const canCreate = canAccessModule('sales', 'create');

  const { data, isLoading } = useQuery({
    queryKey: ['sales-orders', search, statusFilter, mineOnly],
    queryFn: () => listSalesOrdersApi({ search, status: statusFilter, mine: mineOnly }),
  });

  const orders = data?.salesOrders || [];

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  if (editingSo !== null) {
    return (
      <SalesOrderFormView
        initialSo={editingSo._id ? editingSo : null}
        onBack={() => setEditingSo(null)}
        onOpenCustomers={() => setCustomersOpen(true)}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
          queryClient.invalidateQueries({ queryKey: ['products'] });
          queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {canCreate && (
              <button
                type="button"
                onClick={() => setEditingSo({})}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
              >
                <Plus className="w-4 h-4" />
                New
              </button>
            )}
            <div>
              <h1 className="text-lg font-bold text-slate-900">Sales Order</h1>
              <p className="text-xs text-slate-500">
                Manage customer demand, stock reservations & MTO auto-procurement
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCustomersOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Users className="w-3.5 h-3.5" />
              Customers
            </button>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search SO, customer..."
                className="pl-9 pr-3 py-1.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
            </div>

            <div className="flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`p-1.5 rounded-md ${
                  viewMode === 'list' ? 'bg-white shadow-xs text-slate-900' : 'text-slate-500'
                }`}
                title="List View"
              >
                <List className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`p-1.5 rounded-md ${
                  viewMode === 'kanban' ? 'bg-white shadow-xs text-rose-600' : 'text-slate-500'
                }`}
                title="Kanban View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {[
            ['', 'All'],
            ['Draft', 'Draft'],
            ['Confirmed', 'Confirmed'],
            ['Partially Delivered', 'Partially Delivered'],
            ['Fully Delivered', 'Fully Delivered'],
            ['Late', 'Late'],
          ].map(([val, label]) => (
            <button
              key={label}
              type="button"
              onClick={() => setStatusFilter(val)}
              className={`px-2.5 py-1 rounded-full border font-medium transition ${
                statusFilter === val
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Loading Sales Orders...
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <ShoppingCart className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <div className="text-sm font-semibold text-slate-800">No Sales Orders found</div>
          <p className="text-xs text-slate-500 mt-1">
            Click <strong>New</strong> to create a customer Sales Order.
          </p>
        </div>
      ) : viewMode === 'list' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3 w-10">
                  <input
                    type="checkbox"
                    checked={selectedIds.length === orders.length && orders.length > 0}
                    onChange={(e) =>
                      setSelectedIds(e.target.checked ? orders.map((o) => o._id) : [])
                    }
                  />
                </th>
                <th className="px-4 py-3">Reference</th>
                <th className="px-4 py-3">Delivery Date</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Salesperson</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((so) => (
                <tr
                  key={so._id}
                  onClick={() => setEditingSo(so)}
                  className="hover:bg-amber-50/40 cursor-pointer transition"
                >
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(so._id)}
                      onChange={() => toggleSelect(so._id)}
                    />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">{so.soNumber}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {so.expectedDate ? new Date(so.expectedDate).toLocaleDateString() : '—'}
                    {isLateSo(so) && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold">
                        Late
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {so.customer?.name || '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {so.salesPerson?.name || so.salesPerson?.loginId || '—'}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-slate-800">
                    ₹ {Number(so.totalAmount || 0).toFixed(2)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${
                        STATUS_BADGES[so.status] || 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {so.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {orders.map((so) => (
            <button
              key={so._id}
              type="button"
              onClick={() => setEditingSo(so)}
              className="text-left bg-white rounded-xl border border-slate-200 p-4 hover:border-amber-400 transition shadow-xs space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-slate-800">{so.soNumber}</span>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                    STATUS_BADGES[so.status] || 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {so.status}
                </span>
              </div>
              <div className="font-semibold text-slate-900">{so.customer?.name || '—'}</div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  {so.expectedDate ? new Date(so.expectedDate).toLocaleDateString() : '—'}
                </span>
                <span className="font-semibold text-slate-800">
                  ₹ {Number(so.totalAmount || 0).toFixed(2)}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {customersOpen && <CustomersDrawer onClose={() => setCustomersOpen(false)} />}
    </div>
  );
}

function SalesOrderFormView({ initialSo, onBack, onOpenCustomers, onSaved }) {
  const { user, canAccessModule } = useAuth();
  const navigate = useNavigate();
  const [so, setSo] = useState(initialSo || null);
  const status = so?.status || 'Draft';
  const isDraft = status === 'Draft';

  const canEditDraft =
    isDraft &&
    (so?._id ? canAccessModule('sales', 'edit') : canAccessModule('sales', 'create'));
  const canApprove = canAccessModule('sales', 'approve');
  const canDeliver =
    ['Confirmed', 'Partially Delivered'].includes(status) &&
    canAccessModule('sales', 'edit');

  const [customer, setCustomer] = useState(initialSo?.customer?._id || '');
  const [customerAddress, setCustomerAddress] = useState(initialSo?.customerAddress || '');
  const [expectedDate, setExpectedDate] = useState(
    initialSo?.expectedDate
      ? new Date(initialSo.expectedDate).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  );
  const [salesPerson, setSalesPerson] = useState(
    initialSo?.salesPerson?._id || user?._id || ''
  );
  const [items, setItems] = useState(() =>
    (initialSo?.items || []).map((i) => ({
      product: i.product?._id || i.product || '',
      orderedQty: i.orderedQty ?? 1,
      reservedQty: i.reservedQty ?? 0,
      deliveredQty: i.deliveredQty ?? 0,
      unit: i.unit || i.product?.unit || 'Units',
      salesUnitPrice: i.salesUnitPrice ?? i.product?.salesPrice ?? 0,
    }))
  );

  const [deliverModalOpen, setDeliverModalOpen] = useState(false);
  const [traceabilityOpen, setTraceabilityOpen] = useState(false);
  const [logsNotice, setLogsNotice] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const { data: customersData } = useQuery({
    queryKey: ['customers'],
    queryFn: () => listCustomersApi(),
  });
  const { data: productsData } = useQuery({
    queryKey: ['products-for-so'],
    queryFn: () => listProductsApi(),
  });
  const { data: staffData } = useQuery({
    queryKey: ['staff-directory'],
    queryFn: fetchStaffApi,
  });
  const { data: impactData, refetch: refetchImpact } = useQuery({
    queryKey: ['so-impact-preview', so?._id],
    queryFn: () => previewSalesImpactApi(so._id),
    enabled: Boolean(so?._id && isDraft),
  });

  const customers = customersData?.customers || [];
  const products = productsData?.products || [];
  const staff = staffData?.staff || [];
  const productMap = new Map(products.map((p) => [p._id, p]));
  const customerMap = new Map(customers.map((c) => [c._id, c]));

  const syncFromResponse = (res, message) => {
    setSo(res.salesOrder);
    setItems(
      (res.salesOrder.items || []).map((i) => ({
        product: i.product?._id || i.product || '',
        orderedQty: i.orderedQty,
        reservedQty: i.reservedQty,
        deliveredQty: i.deliveredQty,
        unit: i.unit,
        salesUnitPrice: i.salesUnitPrice,
      }))
    );
    setSavedMsg(message);
    setError('');
    onSaved();
  };

  const saveMutation = useMutation({
    mutationFn: (payload) =>
      so?._id ? updateSalesOrderApi(so._id, payload) : createSalesOrderApi(payload),
    onSuccess: (res) => {
      syncFromResponse(res, 'Sales Order saved.');
      setTimeout(() => refetchImpact(), 50);
    },
    onError: (err) => setError(err.response?.data?.message || 'Failed to save Sales Order'),
  });

  const confirmMutation = useMutation({
    mutationFn: () => confirmSalesOrderApi(so._id),
    onSuccess: (res) => {
      const poCount = res.salesOrder.linkedPurchaseOrders?.length || 0;
      const moCount = res.salesOrder.linkedManufacturingOrders?.length || 0;
      const extra =
        poCount || moCount
          ? ` Auto-created ${moCount} Manufacturing Order(s) & ${poCount} Purchase Order(s).`
          : '';
      syncFromResponse(res, `Sales Order confirmed & stock reserved.${extra}`);
    },
    onError: (err) => setError(err.response?.data?.message || 'Failed to confirm Sales Order'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => cancelSalesOrderApi(so._id),
    onSuccess: (res) => syncFromResponse(res, 'Sales Order cancelled & reservations released.'),
    onError: (err) => setError(err.response?.data?.message || 'Failed to cancel Sales Order'),
  });

  const handleCustomerChange = (cId) => {
    setCustomer(cId);
    const found = customerMap.get(cId);
    if (found) setCustomerAddress(found.address || '');
  };

  const addLine = () => {
    const first = products[0];
    setItems((prev) => [
      ...prev,
      {
        product: first?._id || '',
        orderedQty: 1,
        reservedQty: 0,
        deliveredQty: 0,
        unit: first?.unit || 'Units',
        salesUnitPrice: first?.salesPrice ?? 0,
      },
    ]);
  };

  const updateLine = (idx, patch) => {
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.product) {
          const prod = productMap.get(patch.product);
          if (prod) {
            next.unit = prod.unit || 'Units';
            next.salesUnitPrice = prod.salesPrice ?? 0;
          }
        }
        return next;
      })
    );
  };

  const grandTotal = items.reduce((sum, row) => {
    const qty = row.deliveredQty > 0 ? row.deliveredQty : row.orderedQty;
    return sum + Number(qty || 0) * Number(row.salesUnitPrice || 0);
  }, 0);

  const handleSave = (e) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    saveMutation.mutate({
      customer,
      customerAddress,
      expectedDate,
      salesPerson: salesPerson || null,
      items: items.map((i) => ({
        product: i.product,
        orderedQty: Number(i.orderedQty),
        salesUnitPrice: Number(i.salesUnitPrice),
        unit: i.unit,
      })),
    });
  };

  const impact = impactData?.impact;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-xl border border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          {canEditDraft && (
            <button
              type="submit"
              form="so-form"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {saveMutation.isPending ? 'Saving...' : 'Save'}
            </button>
          )}

          {so?._id && isDraft && canApprove && (
            <button
              type="button"
              onClick={() => confirmMutation.mutate()}
              disabled={confirmMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              Confirm
            </button>
          )}

          {so?._id && canDeliver && (
            <button
              type="button"
              onClick={() => setDeliverModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              <PackageCheck className="w-3.5 h-3.5" />
              Deliver
            </button>
          )}

          {so?._id &&
            ['Draft', 'Confirmed'].includes(status) &&
            !items.some((i) => i.deliveredQty > 0) &&
            canApprove && (
              <button
                type="button"
                onClick={() => cancelMutation.mutate()}
                disabled={cancelMutation.isPending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-medium"
              >
                Cancel
              </button>
            )}
        </div>

        <div className="flex items-center gap-2.5">
          {so?.soNumber && (
            <span className="font-mono text-xs px-2.5 py-1 rounded border border-dashed border-slate-300 bg-slate-50 text-slate-700">
              {so.soNumber}
            </span>
          )}
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              STATUS_BADGES[status] || 'bg-slate-100 text-slate-700'
            }`}
          >
            {status}
          </span>
          {so?._id && (
            <button
              type="button"
              onClick={() => setTraceabilityOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 text-indigo-700 text-xs font-semibold hover:bg-indigo-100"
            >
              <GitBranch className="w-3.5 h-3.5" />
              Traceability
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (canAccessModule('auditLogs', 'view')) {
                navigate(`/audit-logs?module=Sales${so?.soNumber ? `&search=${so.soNumber}` : ''}`);
              } else {
                setLogsNotice((v) => !v);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium hover:bg-slate-50"
          >
            <FileText className="w-3.5 h-3.5" />
            Logs
          </button>
        </div>
      </div>

      {logsNotice && (
        <div className="rounded-lg bg-slate-50 border border-slate-200 px-4 py-2.5 text-xs text-slate-600">
          Your role does not have Audit Logs view access. Reservations & deliveries still update Stock Ledger automatically.
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-700 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {savedMsg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs text-emerald-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {savedMsg}
        </div>
      )}

      {/* Pre-Confirm Impact Simulator (only on saved Draft orders) */}
      {isDraft && impact && (
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold text-indigo-900">
            <Sparkles className="w-4 h-4 text-indigo-600" />
            Pre-Confirm Stock & Auto-Procurement Impact Preview
          </div>
          <ul className="space-y-1 text-xs text-indigo-900">
            {impact.lines.map((line) => (
              <li key={line.productId} className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{line.productName}:</span>
                <span>
                  Will reserve <strong>{line.willReserve}</strong> of {line.orderedQty}{' '}
                  {line.unit} ({line.strategy}).
                </span>
                {line.shortage > 0 && line.autoAction && (
                  <span className="px-2 py-0.5 rounded bg-white border border-indigo-200 text-indigo-800 font-medium">
                    Shortage {line.shortage} → Auto-creates{' '}
                    {line.autoAction.type === 'ManufacturingOrder'
                      ? `MO (${line.autoAction.targetName}, ~${line.autoAction.estimatedDurationMinutes} mins)`
                      : `PO (${line.autoAction.targetName})`}
                  </span>
                )}
                {line.shortage > 0 && !line.autoAction && (
                  <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 font-medium">
                    Shortage {line.shortage} (MTS — no auto-order)
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Linked Auto-Generated Orders */}
      {(so?.linkedManufacturingOrders?.length > 0 || so?.linkedPurchaseOrders?.length > 0) && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-bold text-amber-900">Triggered Procurement:</span>
          {(so.linkedManufacturingOrders || []).map((mo) => (
            <Link
              key={mo._id}
              to="/manufacturing"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-amber-300 text-slate-800 font-mono hover:bg-amber-100"
            >
              <Factory className="w-3.5 h-3.5 text-amber-600" />
              {mo.moNumber} ({mo.quantity} units • {mo.status})
            </Link>
          ))}
          {(so.linkedPurchaseOrders || []).map((po) => (
            <Link
              key={po._id}
              to="/purchases"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white border border-amber-300 text-slate-800 font-mono hover:bg-amber-100"
            >
              <Truck className="w-3.5 h-3.5 text-blue-600" />
              {po.poNumber} ({po.status})
            </Link>
          ))}
        </div>
      )}

      <form id="so-form" onSubmit={handleSave} className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-semibold text-slate-700">Customer *</label>
              <button
                type="button"
                onClick={onOpenCustomers}
                className="text-[11px] text-blue-600 hover:underline"
              >
                + Manage
              </button>
            </div>
            <select
              required
              disabled={!canEditDraft}
              value={customer}
              onChange={(e) => handleCustomerChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            >
              <option value="">Select customer...</option>
              {customers.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Customer Address
            </label>
            <input
              type="text"
              disabled={!canEditDraft}
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Expected Delivery Date
            </label>
            <input
              type="date"
              disabled={!canEditDraft}
              value={expectedDate}
              onChange={(e) => setExpectedDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Sales Person
            </label>
            <select
              disabled={!canEditDraft}
              value={salesPerson}
              onChange={(e) => setSalesPerson(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            >
              <option value="">Unassigned</option>
              {staff.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name || u.loginId} ({u.position})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Line Items */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto p-4 space-y-3">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">Products</th>
                  <th className="px-3 py-2">Availability</th>
                  <th className="px-3 py-2 w-28">Ordered Qty</th>
                  <th className="px-3 py-2 w-28">Delivered Qty</th>
                  <th className="px-3 py-2 w-20">Units</th>
                  <th className="px-3 py-2 w-28">Sales Price</th>
                  <th className="px-3 py-2 text-right w-28">Total</th>
                  {canEditDraft && <th className="px-3 py-2 w-10" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((row, idx) => {
                  const prod = productMap.get(row.product);
                  const freeQty = prod?.freeToUseQty ?? 0;
                  const ordered = Number(row.orderedQty || 0);
                  const availBadge =
                    freeQty >= ordered
                      ? { label: `In Stock (${freeQty})`, cls: 'bg-emerald-50 text-emerald-700' }
                      : freeQty > 0
                        ? {
                            label: `Partial (${freeQty} free • ${prod?.procureOnDemand ? 'MTO' : 'MTS'})`,
                            cls: 'bg-amber-50 text-amber-700',
                          }
                        : {
                            label: `Shortage (${prod?.procureOnDemand ? 'MTO Auto' : 'Out of Stock'})`,
                            cls: 'bg-rose-50 text-rose-700',
                          };

                  const qtyForTotal = row.deliveredQty > 0 ? row.deliveredQty : row.orderedQty;
                  const lineTotal = Number(qtyForTotal || 0) * Number(row.salesUnitPrice || 0);

                  return (
                    <tr key={idx}>
                      <td className="px-3 py-2">
                        <select
                          required
                          disabled={!canEditDraft}
                          value={row.product}
                          onChange={(e) => updateLine(idx, { product: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                        >
                          <option value="">Select product...</option>
                          {products.map((p) => (
                            <option key={p._id} value={p._id}>
                              {p.name} ({p.reference})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        {prod ? (
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-medium ${availBadge.cls}`}
                          >
                            {availBadge.label}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          disabled={!canEditDraft}
                          value={row.orderedQty}
                          onChange={(e) => updateLine(idx, { orderedQty: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                        />
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-700">
                        {Number(row.deliveredQty || 0)}
                      </td>
                      <td className="px-3 py-2 text-slate-600">{row.unit}</td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          required
                          disabled={!canEditDraft}
                          value={row.salesUnitPrice}
                          onChange={(e) => updateLine(idx, { salesUnitPrice: e.target.value })}
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                        />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-slate-800">
                        ₹ {lineTotal.toFixed(2)}
                      </td>
                      {canEditDraft && (
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>

            {canEditDraft && (
              <button
                type="button"
                onClick={addLine}
                className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                Add a product
              </button>
            )}
          </div>

          <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end text-sm font-bold text-slate-900">
            Total: ₹ {grandTotal.toFixed(2)}
          </div>
        </div>
      </form>

      {deliverModalOpen && so?._id && (
        <DeliverGoodsModal
          so={so}
          onClose={() => setDeliverModalOpen(false)}
          onDelivered={(res) => {
            setDeliverModalOpen(false);
            syncFromResponse(
              res,
              `Delivery recorded — status is now ${res.salesOrder.status}.`
            );
          }}
        />
      )}

      {traceabilityOpen && so?._id && (
        <TraceabilityDrawer soId={so._id} onClose={() => setTraceabilityOpen(false)} />
      )}
    </div>
  );
}

function TraceabilityDrawer({ soId, onClose }) {
  const { data, isLoading } = useQuery({
    queryKey: ['so-traceability', soId],
    queryFn: () => fetchSalesTraceabilityApi(soId),
  });

  const trace = data?.traceability;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-950/40" onClick={onClose} />
      <div className="relative w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col z-10">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-indigo-600 uppercase">
              Demand-to-Delivery Traceability
            </div>
            <h3 className="text-base font-bold text-slate-900">
              {trace?.salesOrder?.soNumber || 'Sales Order'} Chain
            </h3>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {isLoading ? (
            <div className="text-slate-500 text-center py-10">Building traceability tree...</div>
          ) : !trace ? (
            <div className="text-slate-500 text-center py-10">No traceability data found.</div>
          ) : (
            <>
              {/* 1. Root Sales Order */}
              <div className="rounded-xl border border-slate-200 p-4 bg-slate-50 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-slate-900">
                    {trace.salesOrder.soNumber}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                    {trace.salesOrder.status}
                  </span>
                </div>
                <div className="text-slate-600">
                  Customer: <strong>{trace.salesOrder.customer?.name}</strong> • Total: ₹{' '}
                  {Number(trace.salesOrder.totalAmount || 0).toFixed(2)}
                </div>
              </div>

              {/* 2. Linked MOs & POs */}
              {(trace.manufacturingOrders?.length > 0 || trace.purchaseOrders?.length > 0) && (
                <div className="space-y-3 pl-4 border-l-2 border-indigo-200">
                  {(trace.manufacturingOrders || []).map((mo) => (
                    <div
                      key={mo._id}
                      className="rounded-xl border border-amber-200 bg-amber-50/40 p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">
                          {mo.moNumber} — {mo.finishedProduct?.name} ({mo.quantity} {mo.unit})
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                          {mo.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(mo.workOrders || []).map((wo) => (
                          <span
                            key={wo._id}
                            className={`px-2 py-0.5 rounded border text-[11px] ${
                              wo.status === 'Done'
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                : wo.status === 'In-Progress'
                                  ? 'bg-amber-50 border-amber-200 text-amber-700'
                                  : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            {wo.operationName}: {wo.status}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}

                  {(trace.purchaseOrders || []).map((po) => (
                    <div
                      key={po._id}
                      className="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">
                          {po.poNumber} — {po.vendor?.name}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                          {po.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 3. Stock Ledger Movements */}
              <div className="space-y-2">
                <div className="font-bold text-slate-800">
                  Stock Ledger Movements ({trace.stockMovements?.length || 0})
                </div>
                {(trace.stockMovements || []).length === 0 ? (
                  <div className="text-slate-400">No inventory movements recorded yet.</div>
                ) : (
                  <div className="space-y-1.5">
                    {trace.stockMovements.map((m) => (
                      <div
                        key={m._id}
                        className="rounded-lg border border-slate-200 px-3 py-2 flex items-center justify-between"
                      >
                        <div>
                          <span className="font-semibold text-slate-800">{m.productName}</span>{' '}
                          <span className="text-slate-500">({m.movementType})</span>
                          <div className="text-[11px] text-slate-400">
                            {m.referenceCode} • On Hand: {m.onHandBefore} → {m.onHandAfter}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-slate-800">
                          {m.quantityDelta !== 0
                            ? m.quantityDelta > 0
                              ? `+${m.quantityDelta}`
                              : m.quantityDelta
                            : `Res ${m.reservedDelta > 0 ? `+${m.reservedDelta}` : m.reservedDelta}`}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Audit Trail */}
              <div className="space-y-2">
                <div className="font-bold text-slate-800">
                  Audit Trail ({trace.auditTrail?.length || 0})
                </div>
                {(trace.auditTrail || []).map((a) => (
                  <div
                    key={a._id}
                    className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 flex items-center justify-between"
                  >
                    <div>
                      <span className="font-mono text-slate-700 mr-1.5">{a.recordReference}</span>
                      <span className="font-semibold text-slate-800">{a.fieldChanged}:</span>{' '}
                      <span className="text-slate-500">
                        {a.oldValue} → {a.newValue}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400">{a.performedByName}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DeliverGoodsModal({ so, onClose, onDelivered }) {
  const [qtys, setQtys] = useState(() =>
    (so.items || []).reduce((acc, item) => {
      const prodId = item.product?._id || item.product;
      acc[prodId] = Math.max(0, Number(item.orderedQty) - Number(item.deliveredQty));
      return acc;
    }, {})
  );
  const [err, setErr] = useState('');

  const mutation = useMutation({
    mutationFn: (payload) => deliverSalesOrderApi(so._id, payload),
    onSuccess: (res) => onDelivered(res),
    onError: (e) => setErr(e.response?.data?.message || 'Delivery failed'),
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    mutation.mutate({
      items: Object.entries(qtys).map(([product, deliverQty]) => ({
        product,
        deliverQty: Number(deliverQty || 0),
      })),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-slate-950/40" onClick={onClose} />
      <div className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200 z-10 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Deliver Goods — {so.soNumber}</h3>
            <p className="text-xs text-slate-500">
              Deducts On-Hand stock, releases reservation & updates Stock Ledger.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {err && (
            <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
              {err}
            </div>
          )}

          <div className="space-y-2.5">
            {(so.items || []).map((item) => {
              const prodId = item.product?._id || item.product;
              const remaining = Math.max(0, Number(item.orderedQty) - Number(item.deliveredQty));
              const onHand = item.product?.onHandQty ?? 0;
              return (
                <div
                  key={prodId}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {item.product?.name || 'Product'}
                    </div>
                    <div className="text-slate-500">
                      Ordered: {item.orderedQty} • Delivered: {item.deliveredQty} • Remaining:{' '}
                      <strong>{remaining}</strong> • On Hand: <strong>{onHand}</strong>
                    </div>
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max={remaining}
                    disabled={remaining === 0}
                    value={qtys[prodId] ?? 0}
                    onChange={(e) => setQtys((prev) => ({ ...prev, [prodId]: e.target.value }))}
                    className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-right"
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => mutation.mutate({ deliverAllRemaining: true })}
              disabled={mutation.isPending}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              Deliver All Remaining
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              {mutation.isPending ? 'Delivering...' : 'Confirm Delivery'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function CustomersDrawer({ onClose }) {
  const { canAccessModule } = useAuth();
  const queryClient = useQueryClient();
  const canCreate = canAccessModule('sales', 'create');
  const canDelete = canAccessModule('sales', 'delete');

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [email, setEmail] = useState('');
  const [err, setErr] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['customers'],
    queryFn: () => listCustomersApi(),
  });

  const createMutation = useMutation({
    mutationFn: createCustomerApi,
    onSuccess: () => {
      setName('');
      setAddress('');
      setEmail('');
      setErr('');
      queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
    onError: (e) => setErr(e.response?.data?.message || 'Failed to add customer'),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteCustomerApi,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['customers'] }),
  });

  const customers = data?.customers || [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-950/40" onClick={onClose} />
      <div className="relative w-full max-w-lg bg-white h-full shadow-2xl flex flex-col z-10">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900">Customers</h3>
            <p className="text-xs text-slate-500">Clients placing Sales Orders</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {canCreate && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMutation.mutate({ name, address, email });
            }}
            className="p-4 bg-slate-50 border-b border-slate-200 space-y-2"
          >
            <div className="text-xs font-semibold text-slate-700">Add Customer</div>
            {err && <div className="text-xs text-rose-600">{err}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Customer Name"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email (optional)"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Address"
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
              />
            </div>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
            >
              Add Customer
            </button>
          </form>
        )}

        <div className="flex-1 overflow-y-auto p-4 space-y-2">
          {isLoading ? (
            <div className="text-xs text-slate-500 text-center py-8">Loading...</div>
          ) : customers.length === 0 ? (
            <div className="text-xs text-slate-500 text-center py-8">No customers added yet.</div>
          ) : (
            customers.map((c) => (
              <div
                key={c._id}
                className="rounded-lg border border-slate-200 p-3 flex items-center justify-between text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {c.name} <span className="font-mono text-[11px] text-slate-400">({c.code})</span>
                  </div>
                  <div className="text-slate-500">
                    {c.address || 'No address'} {c.email ? `• ${c.email}` : ''}
                  </div>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(c._id)}
                    className="p-1.5 text-rose-500 hover:bg-rose-50 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
