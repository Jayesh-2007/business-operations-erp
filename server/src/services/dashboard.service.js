import { ACCESS_LEVELS, ROLE_TYPES } from '../constants/roles.js';
import { Bom } from '../models/Bom.js';
import { ManufacturingOrder } from '../models/ManufacturingOrder.js';
import { Product } from '../models/Product.js';
import { PurchaseOrder } from '../models/PurchaseOrder.js';
import { SalesOrder } from '../models/SalesOrder.js';

function userCanView(user, moduleName) {
  if (!user) return false;
  if (user.roleType === ROLE_TYPES.SYSTEM_ADMIN) return true;
  const perm = user.moduleAccess?.[moduleName];
  return Boolean(perm && perm.level !== ACCESS_LEVELS.NONE && (perm.level === ACCESS_LEVELS.ADMIN || perm.actions?.view));
}

function buildStatusSummary(orders, statuses, ownerField, userId, now, lateStatuses) {
  const all = {};
  const my = {};
  for (const st of statuses) {
    all[st] = 0;
    my[st] = 0;
  }
  all.Late = 0;
  my.Late = 0;

  const uid = userId ? userId.toString() : null;

  for (const order of orders) {
    if (all[order.status] !== undefined) all[order.status] += 1;
    const isMine = uid && order[ownerField]?.toString() === uid;
    if (isMine && my[order.status] !== undefined) my[order.status] += 1;

    const dateField = order.expectedDate || order.scheduleDate;
    const isLate =
      lateStatuses.includes(order.status) && dateField && new Date(dateField) < now;
    if (isLate) {
      all.Late += 1;
      if (isMine) my.Late += 1;
    }
  }

  return { all, my };
}

/**
 * Real-time operational dashboard summary:
 * - PDF KPIs (Total SO, Pending Deliveries, MOs, Delayed Orders, Total PO, Partial Receipts)
 * - Excalidraw All/My clickable status breakdowns
 * - Delayed Order Risk Radar & Low-Stock Alerts
 */
export async function getDashboardSummary(user) {
  const now = new Date();
  const soonCutoff = new Date(now.getTime() + 48 * 60 * 60 * 1000);

  const [salesOrders, purchaseOrders, manufacturingOrders, products] = await Promise.all([
    SalesOrder.find({})
      .select('soNumber status expectedDate salesPerson customer linkedManufacturingOrders')
      .populate('customer', 'name')
      .populate('linkedManufacturingOrders', 'moNumber status components'),
    PurchaseOrder.find({}).select('poNumber status expectedDate responsiblePerson'),
    ManufacturingOrder.find({})
      .select('moNumber status scheduleDate assignee components finishedProduct quantity workOrders')
      .populate('finishedProduct', 'name'),
    Product.find({ isActive: true })
      .select('reference name unit onHandQty reservedQty procureOnDemand procurementMethod')
      .populate('isRawMaterial'),
  ]);

  const soSummary = buildStatusSummary(
    salesOrders,
    ['Draft', 'Confirmed', 'Partially Delivered', 'Fully Delivered', 'Cancelled'],
    'salesPerson',
    user?._id,
    now,
    ['Confirmed']
  );

  const poSummary = buildStatusSummary(
    purchaseOrders,
    ['Draft', 'Confirmed', 'Partially Received', 'Fully Received', 'Cancelled'],
    'responsiblePerson',
    user?._id,
    now,
    ['Confirmed']
  );

  const moSummary = buildStatusSummary(
    manufacturingOrders,
    ['Draft', 'Confirmed', 'In-Progress', 'To Close', 'Done', 'Cancelled'],
    'assignee',
    user?._id,
    now,
    ['Confirmed', 'In-Progress']
  );

  const pendingDeliveries =
    soSummary.all.Confirmed + soSummary.all['Partially Delivered'];
  const partialReceipts = poSummary.all['Partially Received'];
  const activeManufacturingOrders =
    moSummary.all.Draft +
    moSummary.all.Confirmed +
    moSummary.all['In-Progress'] +
    moSummary.all['To Close'];
  const delayedOrders = soSummary.all.Late + poSummary.all.Late + moSummary.all.Late;

  // Manufacturing efficiency: completed MOs vs total non-cancelled MOs + on-time work orders
  const nonCancelledMos = manufacturingOrders.filter((m) => m.status !== 'Cancelled');
  const doneMos = nonCancelledMos.filter((m) => m.status === 'Done').length;
  const manufacturingCompletionRate =
    nonCancelledMos.length > 0
      ? Math.round((doneMos / nonCancelledMos.length) * 100)
      : 100;

  // Low stock alerts (freeToUseQty <= 5)
  const productMap = new Map(products.map((p) => [p._id.toString(), p]));
  const lowStockProducts = products
    .map((p) => ({
      _id: p._id,
      reference: p.reference,
      name: p.name,
      unit: p.unit,
      onHandQty: p.onHandQty,
      reservedQty: p.reservedQty,
      freeToUseQty: Math.max(0, Number((p.onHandQty - p.reservedQty).toFixed(2))),
      strategy: p.procureOnDemand ? 'MTO' : 'MTS',
    }))
    .filter((p) => p.freeToUseQty <= 5)
    .slice(0, 8);

  // Delayed Order Risk Radar: SOs due within 48h (or already late) whose linked MO is unfinished or missing stock
  const riskAlerts = [];
  for (const so of salesOrders) {
    if (!['Confirmed', 'Partially Delivered'].includes(so.status)) continue;
    const due = so.expectedDate ? new Date(so.expectedDate) : null;
    if (!due || due > soonCutoff) continue;

    const reasons = [];
    if (due < now) reasons.push('Past expected delivery date');

    for (const mo of so.linkedManufacturingOrders || []) {
      if (mo.status !== 'Done' && mo.status !== 'Cancelled') {
        reasons.push(`${mo.moNumber} still ${mo.status}`);
        const missingComponent = (mo.components || []).some((c) => {
          const prod = productMap.get(c.product?.toString());
          if (!prod) return false;
          const free = Math.max(0, prod.onHandQty - prod.reservedQty);
          return free + (c.reservedQty || 0) < c.toConsumeQty;
        });
        if (missingComponent) reasons.push(`${mo.moNumber} lacks raw materials`);
      }
    }

    if (reasons.length > 0) {
      riskAlerts.push({
        soId: so._id,
        soNumber: so.soNumber,
        customerName: so.customer?.name || 'Customer',
        expectedDate: so.expectedDate,
        severity: due < now ? 'high' : 'medium',
        reasons,
      });
    }
  }

  return {
    kpis: {
      totalSalesOrders: salesOrders.length,
      pendingDeliveries,
      manufacturingOrders: activeManufacturingOrders,
      totalManufacturingOrders: manufacturingOrders.length,
      delayedOrders,
      totalPurchaseOrders: purchaseOrders.length,
      partialReceipts,
      manufacturingCompletionRate,
    },
    breakdowns: {
      sales: userCanView(user, 'sales') ? soSummary : null,
      purchase: userCanView(user, 'purchase') ? poSummary : null,
      manufacturing: userCanView(user, 'manufacturing') ? moSummary : null,
    },
    riskAlerts: userCanView(user, 'sales') ? riskAlerts : [],
    lowStockProducts: userCanView(user, 'product') ? lowStockProducts : [],
  };
}

/**
 * Global Command Palette search across Products, BoMs, SO, PO, and MO (RBAC filtered).
 */
export async function globalErpSearch(user, q = '') {
  const term = q.trim();
  if (!term) return [];

  const regex = new RegExp(term, 'i');
  const results = [];

  const tasks = [];

  if (userCanView(user, 'product')) {
    tasks.push(
      Product.find({ isActive: true, $or: [{ name: regex }, { reference: regex }] })
        .limit(5)
        .select('reference name onHandQty reservedQty unit')
        .then((docs) => {
          for (const d of docs) {
            results.push({
              type: 'Product',
              title: d.name,
              subtitle: `${d.reference} • ${Math.max(0, d.onHandQty - d.reservedQty)} ${d.unit} free`,
              to: '/products',
            });
          }
        })
    );
  }

  if (userCanView(user, 'sales')) {
    tasks.push(
      SalesOrder.find({ soNumber: regex })
        .limit(5)
        .populate('customer', 'name')
        .then((docs) => {
          for (const d of docs) {
            results.push({
              type: 'Sales Order',
              title: d.soNumber,
              subtitle: `${d.customer?.name || 'Customer'} • ${d.status}`,
              to: `/sales?search=${encodeURIComponent(d.soNumber)}`,
            });
          }
        })
    );
  }

  if (userCanView(user, 'purchase')) {
    tasks.push(
      PurchaseOrder.find({ poNumber: regex })
        .limit(5)
        .populate('vendor', 'name')
        .then((docs) => {
          for (const d of docs) {
            results.push({
              type: 'Purchase Order',
              title: d.poNumber,
              subtitle: `${d.vendor?.name || 'Vendor'} • ${d.status}`,
              to: `/purchases?search=${encodeURIComponent(d.poNumber)}`,
            });
          }
        })
    );
  }

  if (userCanView(user, 'manufacturing')) {
    tasks.push(
      ManufacturingOrder.find({ moNumber: regex })
        .limit(5)
        .populate('finishedProduct', 'name')
        .then((docs) => {
          for (const d of docs) {
            results.push({
              type: 'Manufacturing Order',
              title: d.moNumber,
              subtitle: `${d.finishedProduct?.name || 'Product'} • ${d.status}`,
              to: `/manufacturing?search=${encodeURIComponent(d.moNumber)}`,
            });
          }
        })
    );
  }

  if (userCanView(user, 'bom')) {
    tasks.push(
      Bom.find({ isActive: true, $or: [{ bomNumber: regex }, { reference: regex }] })
        .limit(5)
        .populate('finishedProduct', 'name')
        .then((docs) => {
          for (const d of docs) {
            results.push({
              type: 'Bill of Materials',
              title: d.bomNumber,
              subtitle: `${d.finishedProduct?.name || 'Product'}`,
              to: '/boms',
            });
          }
        })
    );
  }

  await Promise.all(tasks);
  return results.slice(0, 15);
}
