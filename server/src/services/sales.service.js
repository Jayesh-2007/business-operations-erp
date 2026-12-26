import { z } from 'zod';
import { runInTransaction } from '../config/db.js';
import { AppError } from '../middleware/error.middleware.js';
import { getNextSequence } from '../models/Counter.js';
import { AuditLog } from '../models/AuditLog.js';
import { Customer } from '../models/Customer.js';
import { ManufacturingOrder } from '../models/ManufacturingOrder.js';
import { Product } from '../models/Product.js';
import { PurchaseOrder } from '../models/PurchaseOrder.js';
import { SalesOrder } from '../models/SalesOrder.js';
import { StockLedger } from '../models/StockLedger.js';
import { recordAudit } from './audit.service.js';
import {
  consumeStock,
  releaseReservation,
  reserveAvailableStock,
} from './inventory.service.js';
import {
  resolveProductBom,
  resolveProductVendor,
  triggerMtoProcurement,
} from './procurement.service.js';

const soLineInputSchema = z.object({
  product: z.string().min(1, 'Product is required'),
  orderedQty: z.coerce.number().positive('Ordered quantity must be greater than 0'),
  salesUnitPrice: z.coerce.number().min(0).optional(),
  unit: z.string().trim().max(30).optional(),
});

export const createSalesOrderSchema = z.object({
  customer: z.string().min(1, 'Customer is required'),
  customerAddress: z.string().trim().max(300).optional(),
  expectedDate: z.coerce.date().optional(),
  salesPerson: z.string().nullable().optional(),
  items: z.array(soLineInputSchema).min(1, 'At least one product line is required'),
  notes: z.string().trim().max(400).optional().default(''),
});

export const updateSalesOrderSchema = createSalesOrderSchema.partial();

export const deliverSalesOrderSchema = z.object({
  items: z
    .array(
      z.object({
        product: z.string().min(1),
        deliverQty: z.coerce.number().min(0),
      })
    )
    .optional(),
  deliverAllRemaining: z.boolean().optional().default(false),
});

function roundNum(val) {
  return Number(Number(val).toFixed(4));
}

function populateSoQuery(query) {
  return query
    .populate('customer', 'code name address email phone')
    .populate('salesPerson', 'name loginId position')
    .populate(
      'items.product',
      'reference name unit salesPrice costPrice onHandQty reservedQty procureOnDemand procurementMethod vendorName bomReference'
    )
    .populate('linkedPurchaseOrders', 'poNumber status totalAmount')
    .populate('linkedManufacturingOrders', 'moNumber status quantity');
}

function computeTotals(items) {
  let totalAmount = 0;
  let deliveredAmount = 0;
  for (const item of items) {
    const orderedLine = roundNum(item.orderedQty * item.salesUnitPrice);
    const deliveredLine = roundNum(item.deliveredQty * item.salesUnitPrice);
    item.lineTotal = item.deliveredQty > 0 ? deliveredLine : orderedLine;
    totalAmount += orderedLine;
    deliveredAmount += deliveredLine;
  }
  return {
    totalAmount: Number(totalAmount.toFixed(2)),
    deliveredAmount: Number(deliveredAmount.toFixed(2)),
  };
}

function deriveAvailability(orderedQty, freeToUseQty) {
  if (freeToUseQty >= orderedQty) return 'Available';
  if (freeToUseQty > 0) return 'Partial';
  return 'Not Available';
}

async function normalizeSoItems(rawItems, session = null) {
  const productIds = rawItems.map((i) => i.product);
  const query = Product.find({ _id: { $in: productIds }, isActive: true });
  if (session) query.session(session);
  const found = await query;
  const prodMap = new Map(found.map((p) => [p._id.toString(), p]));

  return rawItems.map((row) => {
    const prod = prodMap.get(row.product.toString());
    if (!prod) {
      throw new AppError(`Product not found: ${row.product}`, 404);
    }
    const salesUnitPrice =
      row.salesUnitPrice !== undefined
        ? Number(row.salesUnitPrice)
        : Number(prod.salesPrice || 0);
    const orderedQty = roundNum(row.orderedQty);
    const freeToUse = Math.max(0, roundNum(prod.onHandQty - prod.reservedQty));
    return {
      product: prod._id,
      orderedQty,
      reservedQty: 0,
      deliveredQty: 0,
      unit: row.unit || prod.unit || 'Units',
      salesUnitPrice,
      lineTotal: Number((orderedQty * salesUnitPrice).toFixed(2)),
      availabilityStatus: deriveAvailability(orderedQty, freeToUse),
    };
  });
}

export async function listSalesOrders({
  search = '',
  status = '',
  mine = false,
  userId = null,
} = {}) {
  const query = {};
  if (status === 'Late') {
    query.status = 'Confirmed';
    query.expectedDate = { $lt: new Date() };
  } else if (status) {
    query.status = status;
  }
  if (mine && userId) {
    query.salesPerson = userId;
  }

  const docs = await populateSoQuery(SalesOrder.find(query).sort({ createdAt: -1 }));
  if (!search.trim()) return docs;

  const needle = search.trim().toLowerCase();
  return docs.filter(
    (so) =>
      so.soNumber.toLowerCase().includes(needle) ||
      (so.customer?.name || '').toLowerCase().includes(needle) ||
      (so.salesPerson?.name || '').toLowerCase().includes(needle)
  );
}

export async function getSalesOrderById(id) {
  const so = await populateSoQuery(SalesOrder.findById(id));
  if (!so) throw new AppError('Sales Order not found', 404);
  return so;
}

export async function createSalesOrder(payload, actor = null) {
  const customer = await Customer.findById(payload.customer);
  if (!customer || !customer.isActive) {
    throw new AppError('Customer not found', 404);
  }

  const items = await normalizeSoItems(payload.items);
  const { totalAmount, deliveredAmount } = computeTotals(items);
  const soNumber = await getNextSequence('salesOrder', 'SO');

  const created = await SalesOrder.create({
    soNumber,
    customer: customer._id,
    customerAddress: payload.customerAddress ?? customer.address ?? '',
    creationDate: new Date(),
    expectedDate: payload.expectedDate || new Date(),
    salesPerson: payload.salesPerson || actor?._id || null,
    status: 'Draft',
    items,
    totalAmount,
    deliveredAmount,
    notes: payload.notes || '',
  });

  await recordAudit({
    module: 'Sales',
    recordType: 'SalesOrder',
    recordId: created._id,
    recordReference: created.soNumber,
    action: 'Create',
    fieldChanged: 'Sales Order',
    oldValue: '—',
    newValue: `${customer.name} (Total: ₹${totalAmount})`,
    actor,
  });

  return getSalesOrderById(created._id);
}

export async function updateSalesOrder(id, payload, actor = null) {
  const so = await SalesOrder.findById(id);
  if (!so) throw new AppError('Sales Order not found', 404);
  if (so.status !== 'Draft') {
    throw new AppError('Only Draft Sales Orders can be edited', 400);
  }

  if (payload.customer !== undefined) {
    const customer = await Customer.findById(payload.customer);
    if (!customer || !customer.isActive) throw new AppError('Customer not found', 404);
    so.customer = customer._id;
    if (payload.customerAddress === undefined) {
      so.customerAddress = customer.address || '';
    }
  }

  if (payload.customerAddress !== undefined) so.customerAddress = payload.customerAddress;
  if (payload.expectedDate !== undefined) so.expectedDate = payload.expectedDate;
  if (payload.salesPerson !== undefined) so.salesPerson = payload.salesPerson || null;
  if (payload.notes !== undefined) so.notes = payload.notes;

  if (payload.items !== undefined) {
    so.items = await normalizeSoItems(payload.items);
  }

  const prevTotal = so.totalAmount;
  const { totalAmount, deliveredAmount } = computeTotals(so.items);
  so.totalAmount = totalAmount;
  so.deliveredAmount = deliveredAmount;
  await so.save();

  await recordAudit({
    module: 'Sales',
    recordType: 'SalesOrder',
    recordId: so._id,
    recordReference: so.soNumber,
    action: 'Update',
    fieldChanged: prevTotal !== totalAmount ? 'Order Total' : 'Sales Order',
    oldValue: prevTotal !== totalAmount ? prevTotal : 'Draft',
    newValue: prevTotal !== totalAmount ? totalAmount : 'Updated lines',
    actor,
  });

  return getSalesOrderById(so._id);
}

/**
 * Pre-confirm Impact Simulator: previews stock reservation and MTO auto-orders
 * without mutating database state.
 */
export async function previewSalesOrderImpact(id) {
  const so = await SalesOrder.findById(id).populate('items.product');
  if (!so) throw new AppError('Sales Order not found', 404);

  const lines = [];
  for (const item of so.items) {
    const prod = item.product;
    const freeToUse = Math.max(0, roundNum(prod.onHandQty - prod.reservedQty));
    const willReserve = Math.min(item.orderedQty, freeToUse);
    const shortage = roundNum(item.orderedQty - willReserve);

    let autoAction = null;
    if (shortage > 0 && prod.procureOnDemand) {
      if (prod.procurementMethod === 'Purchase') {
        const vendor = await resolveProductVendor(prod);
        autoAction = {
          type: 'PurchaseOrder',
          quantity: shortage,
          targetName: vendor?.name || prod.vendorName || 'Unconfigured Vendor',
          ready: Boolean(vendor),
        };
      } else if (prod.procurementMethod === 'Manufacturing') {
        const bom = await resolveProductBom(prod);
        const baseQty = Math.max(1, Number(bom?.quantity || 1));
        const baseMins = (bom?.operations || []).reduce(
          (s, o) => s + Number(o.expectedDurationMinutes || 0),
          0
        );
        const estMinutes = bom ? Math.round((baseMins / baseQty) * shortage) : 0;
        autoAction = {
          type: 'ManufacturingOrder',
          quantity: shortage,
          targetName: bom?.bomNumber || prod.bomReference || 'Unconfigured BoM',
          estimatedDurationMinutes: estMinutes,
          ready: Boolean(bom),
        };
      }
    }

    lines.push({
      productId: prod._id,
      productName: prod.name,
      unit: item.unit,
      orderedQty: item.orderedQty,
      freeToUseQty: freeToUse,
      willReserve,
      shortage,
      strategy: prod.procureOnDemand ? 'MTO' : 'MTS',
      autoAction,
    });
  }

  return {
    soNumber: so.soNumber,
    hasShortages: lines.some((l) => l.shortage > 0),
    autoOrdersCount: lines.filter((l) => l.autoAction).length,
    lines,
  };
}

/**
 * Confirm Sales Order:
 * 1. Reserves available Free-To-Use stock atomically.
 * 2. Triggers MTO Procurement Automation (auto PO or MO) for exact shortage.
 * 3. Transitions status Draft -> Confirmed.
 */
export async function confirmSalesOrder(id, actor = null) {
  const confirmedId = await runInTransaction(async (session) => {
    const query = SalesOrder.findById(id);
    if (session) query.session(session);
    const so = await query;

    if (!so) throw new AppError('Sales Order not found', 404);
    if (so.status !== 'Draft') {
      throw new AppError(`Cannot confirm Sales Order from status "${so.status}"`, 400);
    }

    const linkedPOs = [];
    const linkedMOs = [];

    for (const item of so.items) {
      const resv = await reserveAvailableStock({
        productId: item.product,
        requestedQty: item.orderedQty,
        allowPartial: true,
        movementType: 'SALES_RESERVE',
        referenceType: 'SalesOrder',
        referenceId: so._id,
        referenceCode: so.soNumber,
        note: `Reserved on ${so.soNumber}`,
        actor,
        session,
      });

      item.reservedQty = resv.reservedNow;
      item.availabilityStatus =
        resv.shortage === 0
          ? 'Available'
          : resv.reservedNow > 0
            ? 'Partial'
            : 'Not Available';

      if (resv.shortage > 0 && resv.product.procureOnDemand) {
        const spawned = await triggerMtoProcurement({
          product: resv.product,
          shortage: resv.shortage,
          salesOrder: so,
          actor,
          session,
        });
        if (spawned?.type === 'PurchaseOrder') {
          linkedPOs.push(spawned.order._id);
        } else if (spawned?.type === 'ManufacturingOrder') {
          linkedMOs.push(spawned.order._id);
        }
      }
    }

    so.linkedPurchaseOrders = linkedPOs;
    so.linkedManufacturingOrders = linkedMOs;
    so.status = 'Confirmed';

    await so.save(session ? { session } : {});
    await recordAudit({
      module: 'Sales',
      recordType: 'SalesOrder',
      recordId: so._id,
      recordReference: so.soNumber,
      action: 'Update',
      fieldChanged: 'Status',
      oldValue: 'Draft',
      newValue: 'Confirmed',
      actor,
      session,
    });
    return so._id;
  });

  return getSalesOrderById(confirmedId);
}

/**
 * Deliver partial or full quantities to customer:
 * deducts On-Hand stock, releases reservation, and logs SALES_DELIVER.
 */
export async function deliverSalesOrder(id, payload, actor = null) {
  const updatedId = await runInTransaction(async (session) => {
    const query = SalesOrder.findById(id);
    if (session) query.session(session);
    const so = await query;

    if (!so) throw new AppError('Sales Order not found', 404);
    if (!['Confirmed', 'Partially Delivered'].includes(so.status)) {
      throw new AppError(
        `Sales Order must be Confirmed or Partially Delivered to deliver (current: ${so.status})`,
        400
      );
    }

    const incomingMap = new Map(
      (payload.items || []).map((row) => [row.product.toString(), roundNum(row.deliverQty)])
    );

    let deliveredAnyNow = false;
    for (const item of so.items) {
      const remaining = roundNum(item.orderedQty - item.deliveredQty);
      if (remaining <= 0) continue;

      const qtyNow = payload.deliverAllRemaining
        ? remaining
        : roundNum(incomingMap.get(item.product.toString()) || 0);

      if (qtyNow <= 0) continue;
      if (qtyNow > remaining) {
        throw new AppError(
          `Cannot deliver ${qtyNow} for item; only ${remaining} remaining`,
          400
        );
      }

      const releaseAmt = Math.min(qtyNow, item.reservedQty);
      await consumeStock({
        productId: item.product,
        consumeQty: qtyNow,
        releaseReservedQty: releaseAmt,
        movementType: 'SALES_DELIVER',
        referenceType: 'SalesOrder',
        referenceId: so._id,
        referenceCode: so.soNumber,
        note: `Delivered on ${so.soNumber}`,
        actor,
        session,
      });

      item.deliveredQty = roundNum(item.deliveredQty + qtyNow);
      item.reservedQty = roundNum(Math.max(0, item.reservedQty - releaseAmt));
      deliveredAnyNow = true;
    }

    if (!deliveredAnyNow) {
      throw new AppError('Enter a positive quantity to deliver', 400);
    }

    const prevStatus = so.status;
    const allDelivered = so.items.every((item) => item.deliveredQty >= item.orderedQty);
    so.status = allDelivered ? 'Fully Delivered' : 'Partially Delivered';

    const { totalAmount, deliveredAmount } = computeTotals(so.items);
    so.totalAmount = totalAmount;
    so.deliveredAmount = deliveredAmount;

    await so.save(session ? { session } : {});
    await recordAudit({
      module: 'Sales',
      recordType: 'SalesOrder',
      recordId: so._id,
      recordReference: so.soNumber,
      action: 'Update',
      fieldChanged: 'Delivery / Status',
      oldValue: prevStatus,
      newValue: so.status,
      actor,
      session,
    });
    return so._id;
  });

  return getSalesOrderById(updatedId);
}

/**
 * Cancel Sales Order (Draft or Confirmed before any deliveries) and release reserved stock.
 */
export async function cancelSalesOrder(id, actor = null) {
  const cancelledId = await runInTransaction(async (session) => {
    const query = SalesOrder.findById(id);
    if (session) query.session(session);
    const so = await query;

    if (!so) throw new AppError('Sales Order not found', 404);
    if (!['Draft', 'Confirmed'].includes(so.status)) {
      throw new AppError(`Cannot cancel Sales Order in "${so.status}" status`, 400);
    }

    const anyDelivered = so.items.some((item) => item.deliveredQty > 0);
    if (anyDelivered) {
      throw new AppError('Cannot cancel Sales Order after partial delivery', 400);
    }

    for (const item of so.items) {
      if (item.reservedQty > 0) {
        await releaseReservation({
          productId: item.product,
          qty: item.reservedQty,
          movementType: 'SALES_RELEASE',
          referenceType: 'SalesOrder',
          referenceId: so._id,
          referenceCode: so.soNumber,
          note: `Released reservation on cancel of ${so.soNumber}`,
          actor,
          session,
        });
        item.reservedQty = 0;
      }
    }

    const prevStatus = so.status;
    so.status = 'Cancelled';
    await so.save(session ? { session } : {});
    await recordAudit({
      module: 'Sales',
      recordType: 'SalesOrder',
      recordId: so._id,
      recordReference: so.soNumber,
      action: 'Update',
      fieldChanged: 'Status',
      oldValue: prevStatus,
      newValue: 'Cancelled',
      actor,
      session,
    });
    return so._id;
  });

  return getSalesOrderById(cancelledId);
}

/**
 * Full Demand-to-Delivery Traceability Tree for a Sales Order:
 * SO -> Linked Manufacturing Orders (with Work Orders) / Purchase Orders -> StockLedger -> AuditLog.
 */
export async function getSalesOrderTraceability(id) {
  const so = await getSalesOrderById(id);
  const poIds = (so.linkedPurchaseOrders || []).map((p) => p._id);
  const moIds = (so.linkedManufacturingOrders || []).map((m) => m._id);

  const [manufacturingOrders, purchaseOrders, stockMovements, auditTrail] =
    await Promise.all([
      moIds.length
        ? ManufacturingOrder.find({ _id: { $in: moIds } })
            .populate('finishedProduct', 'reference name unit')
            .populate('workOrders.workCenter', 'name')
        : [],
      poIds.length
        ? PurchaseOrder.find({ _id: { $in: poIds } })
            .populate('vendor', 'name code')
            .populate('items.product', 'reference name unit')
        : [],
      StockLedger.find({
        referenceId: { $in: [so._id, ...poIds, ...moIds] },
      }).sort({ createdAt: 1 }),
      AuditLog.find({
        recordId: { $in: [so._id, ...poIds, ...moIds] },
      }).sort({ createdAt: 1 }),
    ]);

  return {
    salesOrder: so,
    manufacturingOrders,
    purchaseOrders,
    stockMovements,
    auditTrail,
  };
}
