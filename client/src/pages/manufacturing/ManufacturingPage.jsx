import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Factory,
  FileText,
  LayoutGrid,
  List,
  Monitor,
  Play,
  Plus,
  Save,
  Search,
  Trash2,
} from 'lucide-react';
import { fetchStaffApi } from '../../api/auth.js';
import { listBomsApi, listWorkCentersApi } from '../../api/boms.js';
import { listProductsApi } from '../../api/products.js';
import {
  cancelMoApi,
  completeWorkOrderApi,
  confirmMoApi,
  createMoApi,
  listMosApi,
  produceMoApi,
  startMoApi,
  startWorkOrderApi,
  updateMoApi,
} from '../../api/manufacturing.js';
import { useAuth } from '../../context/AuthContext.jsx';

const STATUS_BADGES = {
  Draft: 'bg-slate-100 text-slate-700',
  Confirmed: 'bg-blue-50 text-blue-700',
  'In-Progress': 'bg-amber-50 text-amber-700',
  'To Close': 'bg-indigo-50 text-indigo-700',
  Done: 'bg-emerald-50 text-emerald-700',
  Cancelled: 'bg-rose-50 text-rose-700',
};

function isLateMo(mo) {
  return (
    ['Confirmed', 'In-Progress'].includes(mo.status) &&
    mo.scheduleDate &&
    new Date(mo.scheduleDate) < new Date()
  );
}

export function ManufacturingPage() {
  const { canAccessModule } = useAuth();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  const [search, setSearch] = useState(() => searchParams.get('search') || '');
  const [statusFilter, setStatusFilter] = useState(() => searchParams.get('status') || '');
  const [mineOnly, setMineOnly] = useState(() => searchParams.get('mine') === 'true');
  const [viewMode, setViewMode] = useState('list'); // list | kanban | kiosk
  const [selectedIds, setSelectedIds] = useState([]);
  const [editingMo, setEditingMo] = useState(null);

  useEffect(() => {
    setSearch(searchParams.get('search') || '');
    setStatusFilter(searchParams.get('status') || '');
    setMineOnly(searchParams.get('mine') === 'true');
  }, [searchParams]);

  const canCreate = canAccessModule('manufacturing', 'create');

  const { data, isLoading } = useQuery({
    queryKey: ['manufacturing-orders', search, statusFilter, mineOnly],
    queryFn: () => listMosApi({ search, status: statusFilter, mine: mineOnly }),
  });

  const orders = data?.manufacturingOrders || [];

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['manufacturing-orders'] });
    queryClient.invalidateQueries({ queryKey: ['products'] });
    queryClient.invalidateQueries({ queryKey: ['sales-orders'] });
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  if (editingMo !== null) {
    return (
      <ManufacturingFormView
        initialMo={editingMo._id ? editingMo : null}
        onBack={() => setEditingMo(null)}
        onSaved={invalidateAll}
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
                onClick={() => setEditingMo({})}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
              >
                <Plus className="w-4 h-4" />
                New
              </button>
            )}
            <div>
              <h1 className="text-lg font-bold text-slate-900">Manufacturing Orders</h1>
              <p className="text-xs text-slate-500">
                Convert raw materials into finished furniture & execute Work Orders
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setViewMode(viewMode === 'kiosk' ? 'list' : 'kiosk')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition ${
                viewMode === 'kiosk'
                  ? 'bg-amber-500 text-slate-950 border-amber-500'
                  : 'border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              {viewMode === 'kiosk' ? 'Exit Shop-Floor Kiosk' : 'Shop-Floor Kiosk'}
            </button>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search MO, product..."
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
            ['In-Progress', 'In-Progress'],
            ['To Close', 'To Close'],
            ['Done', 'Done'],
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
          Loading Manufacturing Orders...
        </div>
      ) : viewMode === 'kiosk' ? (
        <ShopFloorKioskView
          orders={orders}
          onRefresh={invalidateAll}
          onOpenOrder={(mo) => setEditingMo(mo)}
        />
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-10 text-center">
          <Factory className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <div className="text-sm font-semibold text-slate-800">No Manufacturing Orders</div>
          <p className="text-xs text-slate-500 mt-1">
            Create an MO manually or confirm an MTO Sales Order to generate one automatically.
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
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Finished Product</th>
                <th className="px-4 py-3">Component Status</th>
                <th className="px-4 py-3 text-right">Quantity</th>
                <th className="px-4 py-3">Unit</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((mo) => (
                <tr
                  key={mo._id}
                  onClick={() => setEditingMo(mo)}
                  className="hover:bg-amber-50/40 cursor-pointer transition"
                >
                  <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(mo._id)}
                      onChange={() => toggleSelect(mo._id)}
                    />
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">
                    {mo.moNumber}
                    {mo.autoGenerated && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                        MTO
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {mo.scheduleDate ? new Date(mo.scheduleDate).toLocaleDateString() : '—'}
                    {isLateMo(mo) && (
                      <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold">
                        Late
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {mo.finishedProduct?.name || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                        mo.componentStatus === 'Available'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {mo.componentStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-slate-800">
                    {Number(mo.quantity).toFixed(2)}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{mo.unit}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-medium px-2.5 py-0.5 rounded-full ${
                        STATUS_BADGES[mo.status] || 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {mo.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {orders.map((mo) => (
            <button
              key={mo._id}
              type="button"
              onClick={() => setEditingMo(mo)}
              className="text-left bg-white rounded-xl border border-slate-200 p-4 hover:border-amber-400 transition shadow-xs space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-slate-800">{mo.moNumber}</span>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                    STATUS_BADGES[mo.status] || 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {mo.status}
                </span>
              </div>
              <div className="font-semibold text-slate-900">
                {mo.finishedProduct?.name || '—'} ({mo.quantity} {mo.unit})
              </div>
              <div className="flex items-center justify-between text-xs">
                <span
                  className={`px-2 py-0.5 rounded-full ${
                    mo.componentStatus === 'Available'
                      ? 'bg-emerald-50 text-emerald-700'
                      : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {mo.componentStatus}
                </span>
                <span className="text-slate-500">
                  {mo.scheduleDate ? new Date(mo.scheduleDate).toLocaleDateString() : '—'}
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ShopFloorKioskView({ orders, onRefresh, onOpenOrder }) {
  const activeOrders = orders.filter((m) =>
    ['Confirmed', 'In-Progress', 'To Close'].includes(m.status)
  );
  const startWo = useMutation({
    mutationFn: ({ moId, woId }) => startWorkOrderApi(moId, woId),
    onSuccess: onRefresh,
  });
  const completeWo = useMutation({
    mutationFn: ({ moId, woId }) => completeWorkOrderApi(moId, woId, {}),
    onSuccess: onRefresh,
  });
  const produceMo = useMutation({
    mutationFn: (moId) => produceMoApi(moId, {}),
    onSuccess: onRefresh,
  });

  if (activeOrders.length === 0) {
    return (
      <div className="bg-slate-900 text-slate-100 rounded-2xl p-10 text-center">
        <Monitor className="w-10 h-10 text-amber-400 mx-auto mb-2" />
        <div className="text-base font-bold">No active shop-floor orders</div>
        <p className="text-xs text-slate-400 mt-1">
          Confirm a Draft Manufacturing Order so operators can execute Work Orders here.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {activeOrders.map((mo) => (
        <div
          key={mo._id}
          className="bg-slate-900 text-slate-100 rounded-2xl p-5 border border-slate-800 space-y-4"
        >
          <div className="flex items-start justify-between">
            <div>
              <button
                type="button"
                onClick={() => onOpenOrder(mo)}
                className="font-mono text-xs text-amber-400 hover:underline"
              >
                {mo.moNumber} →
              </button>
              <h3 className="text-lg font-bold">
                {mo.finishedProduct?.name} — {mo.quantity} {mo.unit}
              </h3>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-full bg-slate-800 text-amber-300 font-semibold">
              {mo.status}
            </span>
          </div>

          <div className="space-y-2">
            {(mo.workOrders || []).map((wo) => (
              <div
                key={wo._id}
                className="rounded-xl bg-slate-800/80 px-4 py-3 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold">{wo.operationName}</div>
                  <div className="text-xs text-slate-400">
                    {wo.workCenter?.name || 'Work Center'} • Est. {wo.expectedDurationMinutes} mins
                  </div>
                </div>
                {wo.status === 'Pending' ? (
                  <button
                    type="button"
                    onClick={() => startWo.mutate({ moId: mo._id, woId: wo._id })}
                    className="px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" /> Start
                  </button>
                ) : wo.status === 'In-Progress' ? (
                  <button
                    type="button"
                    onClick={() => completeWo.mutate({ moId: mo._id, woId: wo._id })}
                    className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Check className="w-3.5 h-3.5" /> Complete
                  </button>
                ) : (
                  <span className="text-xs font-semibold text-emerald-400">
                    Done ({wo.realDurationMinutes || wo.expectedDurationMinutes}m)
                  </span>
                )}
              </div>
            ))}
          </div>

          <div className="pt-1 flex justify-end">
            <button
              type="button"
              onClick={() => produceMo.mutate(mo._id)}
              disabled={produceMo.isPending}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              Produce & Finish ({mo.quantity} {mo.unit})
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

function ManufacturingFormView({ initialMo, onBack, onSaved }) {
  const { user, canAccessModule } = useAuth();
  const navigate = useNavigate();
  const [mo, setMo] = useState(initialMo || null);
  const status = mo?.status || 'Draft';
  const isDraft = status === 'Draft';
  const isLocked = ['Done', 'Cancelled'].includes(status);

  const canEdit = canAccessModule('manufacturing', isDraft && !mo?._id ? 'create' : 'edit');

  const [finishedProduct, setFinishedProduct] = useState(
    initialMo?.finishedProduct?._id || ''
  );
  const [quantity, setQuantity] = useState(initialMo?.quantity ?? 1);
  const [unit, setUnit] = useState(initialMo?.unit || 'Units');
  const [bomId, setBomId] = useState(initialMo?.bom?._id || '');
  const [scheduleDate, setScheduleDate] = useState(
    initialMo?.scheduleDate
      ? new Date(initialMo.scheduleDate).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10)
  );
  const [assignee, setAssignee] = useState(initialMo?.assignee?._id || user?._id || '');
  const [activeTab, setActiveTab] = useState('components');

  const [components, setComponents] = useState(() =>
    (initialMo?.components || []).map((c) => ({
      product: c.product?._id || c.product || '',
      toConsumeQty: c.toConsumeQty ?? 1,
      consumedQty: c.consumedQty ?? 0,
      unit: c.unit || c.product?.unit || 'Units',
      availabilityStatus: c.availabilityStatus || 'Available',
    }))
  );
  const [workOrders, setWorkOrders] = useState(() =>
    (initialMo?.workOrders || []).map((w) => ({
      _id: w._id,
      operationName: w.operationName || '',
      workCenter: w.workCenter?._id || w.workCenter || '',
      expectedDurationMinutes: w.expectedDurationMinutes ?? 30,
      realDurationMinutes: w.realDurationMinutes ?? 0,
      status: w.status || 'Pending',
    }))
  );

  const [logsNotice, setLogsNotice] = useState(false);
  const [error, setError] = useState('');
  const [savedMsg, setSavedMsg] = useState('');

  const { data: productsData } = useQuery({
    queryKey: ['products-for-mo'],
    queryFn: () => listProductsApi(),
  });
  const { data: bomsData } = useQuery({
    queryKey: ['boms-for-mo', finishedProduct],
    queryFn: () => listBomsApi({ finishedProductId: finishedProduct || '' }),
  });
  const { data: wcData } = useQuery({
    queryKey: ['work-centers'],
    queryFn: () => listWorkCentersApi(),
  });
  const { data: staffData } = useQuery({
    queryKey: ['staff-directory'],
    queryFn: fetchStaffApi,
  });

  const products = productsData?.products || [];
  const boms = bomsData?.boms || [];
  const workCenters = wcData?.workCenters || [];
  const staff = staffData?.staff || [];
  const productMap = new Map(products.map((p) => [p._id, p]));
  const bomMap = new Map(boms.map((b) => [b._id, b]));

  const syncFromResponse = (res, msg) => {
    const next = res.manufacturingOrder;
    setMo(next);
    setFinishedProduct(next.finishedProduct?._id || '');
    setQuantity(next.quantity);
    setUnit(next.unit);
    setBomId(next.bom?._id || '');
    setComponents(
      (next.components || []).map((c) => ({
        product: c.product?._id || c.product || '',
        toConsumeQty: c.toConsumeQty,
        consumedQty: c.consumedQty,
        unit: c.unit,
        availabilityStatus: c.availabilityStatus,
      }))
    );
    setWorkOrders(
      (next.workOrders || []).map((w) => ({
        _id: w._id,
        operationName: w.operationName,
        workCenter: w.workCenter?._id || w.workCenter || '',
        expectedDurationMinutes: w.expectedDurationMinutes,
        realDurationMinutes: w.realDurationMinutes,
        status: w.status,
      }))
    );
    setSavedMsg(msg);
    setError('');
    onSaved();
  };

  const applyBomTemplate = (pickedBomId, targetQty) => {
    const picked = bomMap.get(pickedBomId);
    if (!picked) return;
    const baseQty = Math.max(0.0001, Number(picked.quantity || 1));
    const factor = Number(targetQty || 1) / baseQty;

    setComponents(
      (picked.components || []).map((c) => ({
        product: c.product?._id || c.product,
        toConsumeQty: Number((Number(c.quantity) * factor).toFixed(4)),
        consumedQty: 0,
        unit: c.unit || c.product?.unit || 'Units',
        availabilityStatus: 'Available',
      }))
    );
    setWorkOrders(
      (picked.operations || []).map((o) => ({
        operationName: o.name,
        workCenter: o.workCenter?._id || o.workCenter,
        expectedDurationMinutes: Math.max(
          1,
          Math.round(Number(o.expectedDurationMinutes) * factor)
        ),
        realDurationMinutes: 0,
        status: 'Pending',
      }))
    );
  };

  const saveMutation = useMutation({
    mutationFn: (payload) =>
      mo?._id ? updateMoApi(mo._id, payload) : createMoApi(payload),
    onSuccess: (res) => syncFromResponse(res, 'Manufacturing Order saved.'),
    onError: (e) => setError(e.response?.data?.message || 'Failed to save MO'),
  });
  const confirmMutation = useMutation({
    mutationFn: () => confirmMoApi(mo._id),
    onSuccess: (res) => syncFromResponse(res, 'MO confirmed & components reserved.'),
    onError: (e) => setError(e.response?.data?.message || 'Failed to confirm MO'),
  });
  const startMutation = useMutation({
    mutationFn: () => startMoApi(mo._id),
    onSuccess: (res) => syncFromResponse(res, 'Production started.'),
    onError: (e) => setError(e.response?.data?.message || 'Failed to start MO'),
  });
  const produceMutation = useMutation({
    mutationFn: () =>
      produceMoApi(mo._id, {
        finishedQuantity: Number(quantity),
        components: components.map((c) => ({
          product: c.product,
          consumedQty: Number(c.consumedQty > 0 ? c.consumedQty : c.toConsumeQty),
        })),
      }),
    onSuccess: (res) =>
      syncFromResponse(
        res,
        'Production completed! Components deducted & finished goods added to Stock Ledger.'
      ),
    onError: (e) => setError(e.response?.data?.message || 'Failed to complete production'),
  });
  const cancelMutation = useMutation({
    mutationFn: () => cancelMoApi(mo._id),
    onSuccess: (res) => syncFromResponse(res, 'MO cancelled & component reservations released.'),
    onError: (e) => setError(e.response?.data?.message || 'Failed to cancel MO'),
  });

  const startWoMutation = useMutation({
    mutationFn: (woId) => startWorkOrderApi(mo._id, woId),
    onSuccess: (res) => syncFromResponse(res, 'Work Order started.'),
    onError: (e) => setError(e.response?.data?.message || 'Failed to start work order'),
  });
  const completeWoMutation = useMutation({
    mutationFn: ({ woId, realDurationMinutes }) =>
      completeWorkOrderApi(mo._id, woId, { realDurationMinutes }),
    onSuccess: (res) => syncFromResponse(res, 'Work Order completed.'),
    onError: (e) => setError(e.response?.data?.message || 'Failed to complete work order'),
  });

  const handleSave = (e) => {
    e.preventDefault();
    setError('');
    setSavedMsg('');
    if (isDraft) {
      saveMutation.mutate({
        finishedProduct,
        quantity: Number(quantity),
        unit,
        bom: bomId || null,
        scheduleDate,
        assignee: assignee || null,
        components: components.map((c) => ({
          product: c.product,
          toConsumeQty: Number(c.toConsumeQty),
          unit: c.unit,
        })),
        workOrders: workOrders.map((w) => ({
          operationName: w.operationName,
          workCenter: w.workCenter,
          expectedDurationMinutes: Number(w.expectedDurationMinutes),
        })),
      });
    } else {
      saveMutation.mutate({
        scheduleDate,
        assignee: assignee || null,
        components: components.map((c) => ({
          product: c.product,
          toConsumeQty: Number(c.toConsumeQty),
          consumedQty: Number(c.consumedQty || 0),
          unit: c.unit,
        })),
        workOrders: workOrders.map((w) => ({
          _id: w._id,
          operationName: w.operationName,
          workCenter: w.workCenter,
          expectedDurationMinutes: Number(w.expectedDurationMinutes),
          realDurationMinutes: Number(w.realDurationMinutes || 0),
        })),
      });
    }
  };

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

          {!isLocked && canEdit && (
            <button
              type="submit"
              form="mo-form"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {saveMutation.isPending ? 'Saving...' : 'Save'}
            </button>
          )}

          {mo?._id && isDraft && canEdit && (
            <button
              type="button"
              onClick={() => confirmMutation.mutate()}
              disabled={confirmMutation.isPending}
              className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
            >
              Confirm
            </button>
          )}

          {mo?._id && status === 'Confirmed' && canEdit && (
            <button
              type="button"
              onClick={() => startMutation.mutate()}
              disabled={startMutation.isPending}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-semibold"
            >
              Start
            </button>
          )}

          {mo?._id && ['Confirmed', 'In-Progress', 'To Close'].includes(status) && canEdit && (
            <button
              type="button"
              onClick={() => produceMutation.mutate()}
              disabled={produceMutation.isPending}
              className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Produce
            </button>
          )}

          {mo?._id && !isLocked && canEdit && (
            <button
              type="button"
              onClick={() => cancelMutation.mutate()}
              disabled={cancelMutation.isPending}
              className="px-3 py-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-medium"
            >
              Cancel
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {mo?.linkedSalesOrder?.soNumber && (
            <span className="text-[11px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium">
              From {mo.linkedSalesOrder.soNumber}
            </span>
          )}
          {mo?.moNumber && (
            <span className="font-mono text-xs px-2.5 py-1 rounded border border-dashed border-slate-300 bg-slate-50 text-slate-700">
              {mo.moNumber}
            </span>
          )}
          <span
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              STATUS_BADGES[status] || 'bg-slate-100 text-slate-700'
            }`}
          >
            {status}
          </span>
          <button
            type="button"
            onClick={() => {
              if (canAccessModule('auditLogs', 'view')) {
                navigate(`/audit-logs?module=Manufacturing${mo?.moNumber ? `&search=${mo.moNumber}` : ''}`);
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
          Your role does not have Audit Logs view access. Confirming & producing still update Stock Ledger automatically.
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

      <form id="mo-form" onSubmit={handleSave} className="space-y-4">
        <div className="bg-white rounded-xl border border-slate-200 p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Finished Product *
            </label>
            <select
              required
              disabled={!isDraft || !canEdit}
              value={finishedProduct}
              onChange={(e) => {
                const prodId = e.target.value;
                setFinishedProduct(prodId);
                setBomId('');
                const prod = productMap.get(prodId);
                if (prod?.unit) setUnit(prod.unit);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            >
              <option value="">Select product...</option>
              {products.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name} ({p.reference})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Quantity ({unit}) *
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              disabled={!isDraft || !canEdit}
              value={quantity}
              onChange={(e) => {
                const nextQty = e.target.value;
                setQuantity(nextQty);
                if (bomId) applyBomTemplate(bomId, nextQty);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Bill of Materials
            </label>
            <select
              disabled={!isDraft || !canEdit}
              value={bomId}
              onChange={(e) => {
                const id = e.target.value;
                setBomId(id);
                if (id) applyBomTemplate(id, quantity);
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            >
              <option value="">Select BoM...</option>
              {boms.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.bomNumber} {b.reference ? `(${b.reference})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Schedule Date
            </label>
            <input
              type="date"
              disabled={isLocked || !canEdit}
              value={scheduleDate}
              onChange={(e) => setScheduleDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Assignee</label>
            <select
              disabled={isLocked || !canEdit}
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            >
              <option value="">Unassigned</option>
              {staff.map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name || u.loginId}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Tabs: Components | Work Orders */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 pt-3 border-b border-slate-200 flex items-center gap-2">
            {[
              ['components', `Components (${components.length})`],
              ['workOrders', `Work Orders (${workOrders.length})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`px-4 py-2 text-xs font-semibold border-b-2 transition ${
                  activeTab === key
                    ? 'border-slate-900 text-slate-900 bg-slate-100/70 rounded-t-lg'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {activeTab === 'components' ? (
            <div className="p-4 space-y-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">Components</th>
                    <th className="px-3 py-2">Availability</th>
                    <th className="px-3 py-2 w-28">To Consume</th>
                    {!isDraft && <th className="px-3 py-2 w-28">Consumed</th>}
                    <th className="px-3 py-2 w-20">Units</th>
                    {isDraft && canEdit && <th className="px-3 py-2 w-10" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {components.map((row, idx) => {
                    const prod = productMap.get(row.product);
                    const liveFree = prod?.freeToUseQty ?? 0;
                    const isAvail =
                      row.availabilityStatus === 'Available' ||
                      liveFree >= Number(row.toConsumeQty || 0);

                    return (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <select
                            required
                            disabled={!isDraft || !canEdit}
                            value={row.product}
                            onChange={(e) => {
                              const p = productMap.get(e.target.value);
                              setComponents((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? { ...r, product: e.target.value, unit: p?.unit || 'Units' }
                                    : r
                                )
                              );
                            }}
                            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                          >
                            <option value="">Select component...</option>
                            {products.map((p) => (
                              <option key={p._id} value={p._id}>
                                {p.name} ({p.reference})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                              isAvail
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {isAvail ? 'Available' : 'Not Available'}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            required
                            disabled={!isDraft || !canEdit}
                            value={row.toConsumeQty}
                            onChange={(e) =>
                              setComponents((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, toConsumeQty: e.target.value } : r
                                )
                              )
                            }
                            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                          />
                        </td>
                        {!isDraft && (
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={isLocked || !canEdit}
                              value={row.consumedQty}
                              onChange={(e) =>
                                setComponents((prev) =>
                                  prev.map((r, i) =>
                                    i === idx ? { ...r, consumedQty: e.target.value } : r
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                            />
                          </td>
                        )}
                        <td className="px-3 py-2 text-slate-600">{row.unit}</td>
                        {isDraft && canEdit && (
                          <td className="px-3 py-2 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                setComponents((prev) => prev.filter((_, i) => i !== idx))
                              }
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

              {isDraft && canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    setComponents((prev) => [
                      ...prev,
                      {
                        product: products[0]?._id || '',
                        toConsumeQty: 1,
                        consumedQty: 0,
                        unit: products[0]?.unit || 'Units',
                      },
                    ])
                  }
                  className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add a product
                </button>
              )}
            </div>
          ) : (
            <div className="p-4 space-y-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">Operations</th>
                    <th className="px-3 py-2">Work Center</th>
                    <th className="px-3 py-2 w-36">Expected (mins)</th>
                    {!isDraft && <th className="px-3 py-2 w-32">Real (mins)</th>}
                    <th className="px-3 py-2">Status</th>
                    {!isDraft && !isLocked && canEdit && (
                      <th className="px-3 py-2 text-right">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {workOrders.map((wo, idx) => (
                    <tr key={wo._id || idx}>
                      <td className="px-3 py-2">
                        <input
                          type="text"
                          required
                          disabled={isLocked || !canEdit}
                          value={wo.operationName}
                          onChange={(e) =>
                            setWorkOrders((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, operationName: e.target.value } : r
                              )
                            )
                          }
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <select
                          required
                          disabled={isLocked || !canEdit}
                          value={wo.workCenter}
                          onChange={(e) =>
                            setWorkOrders((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, workCenter: e.target.value } : r
                              )
                            )
                          }
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                        >
                          <option value="">Select Work Center...</option>
                          {workCenters.map((wc) => (
                            <option key={wc._id} value={wc._id}>
                              {wc.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2">
                        <input
                          type="number"
                          min="1"
                          required
                          disabled={isLocked || !canEdit}
                          value={wo.expectedDurationMinutes}
                          onChange={(e) =>
                            setWorkOrders((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, expectedDurationMinutes: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                        />
                      </td>
                      {!isDraft && (
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min="0"
                            disabled={isLocked || !canEdit}
                            value={wo.realDurationMinutes}
                            onChange={(e) =>
                              setWorkOrders((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? { ...r, realDurationMinutes: e.target.value }
                                    : r
                                )
                              )
                            }
                            className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs disabled:bg-slate-50"
                          />
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
                          <Clock className="w-3 h-3 text-slate-400" />
                          {wo.status}
                        </span>
                      </td>
                      {!isDraft && !isLocked && canEdit && (
                        <td className="px-3 py-2 text-right">
                          {wo._id && wo.status === 'Pending' && (
                            <button
                              type="button"
                              onClick={() => startWoMutation.mutate(wo._id)}
                              className="px-2.5 py-1 rounded bg-amber-500 text-slate-950 font-semibold text-[11px]"
                            >
                              Start
                            </button>
                          )}
                          {wo._id && wo.status === 'In-Progress' && (
                            <button
                              type="button"
                              onClick={() =>
                                completeWoMutation.mutate({
                                  woId: wo._id,
                                  realDurationMinutes:
                                    Number(wo.realDurationMinutes) || undefined,
                                })
                              }
                              className="px-2.5 py-1 rounded bg-emerald-600 text-white font-semibold text-[11px]"
                            >
                              Done
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>

              {!isLocked && canEdit && (
                <button
                  type="button"
                  onClick={() =>
                    setWorkOrders((prev) => [
                      ...prev,
                      {
                        operationName: '',
                        workCenter: workCenters[0]?._id || '',
                        expectedDurationMinutes: 30,
                        realDurationMinutes: 0,
                        status: 'Pending',
                      },
                    ])
                  }
                  className="text-xs font-semibold text-blue-600 hover:underline inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add a line
                </button>
              )}
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
