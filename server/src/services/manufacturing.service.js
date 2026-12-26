import { z } from 'zod';
import { runInTransaction } from '../config/db.js';
import { AppError } from '../middleware/error.middleware.js';
import { Bom } from '../models/Bom.js';
import { getNextSequence } from '../models/Counter.js';
import { ManufacturingOrder } from '../models/ManufacturingOrder.js';
import { Product } from '../models/Product.js';
import { WorkCenter } from '../models/WorkCenter.js';
import { recordAudit } from './audit.service.js';
import {
  adjustOnHand,
  consumeStock,
  releaseReservation,
  reserveAvailableStock,
} from './inventory.service.js';
import { buildMoLinesFromBom } from './procurement.service.js';

const moComponentInputSchema = z.object({
  product: z.string().min(1, 'Component product is required'),
  toConsumeQty: z.coerce.number().positive('To Consume quantity must be > 0'),
  consumedQty: z.coerce.number().min(0).optional(),
  unit: z.string().trim().max(30).optional(),
});

const moWorkOrderInputSchema = z.object({
  operationName: z.string().trim().min(1, 'Operation name is required').max(100),
  workCenter: z.string().min(1, 'Work Center is mandatory'),
  expectedDurationMinutes: z.coerce.number().positive('Expected duration must be > 0'),
  realDurationMinutes: z.coerce.number().min(0).optional().default(0),
});

export const createMoSchema = z.object({
  finishedProduct: z.string().min(1, 'Finished Product is required'),
  quantity: z.coerce.number().positive('Quantity must be greater than 0'),
  unit: z.string().trim().max(30).optional(),
  bom: z.string().nullable().optional(),
  scheduleDate: z.coerce.date().optional(),
  assignee: z.string().nullable().optional(),
  components: z.array(moComponentInputSchema).optional(),
  workOrders: z.array(moWorkOrderInputSchema).optional(),
});

export const updateMoSchema = createMoSchema.partial().extend({
  components: z
    .array(
      moComponentInputSchema.extend({
        _id: z.string().optional(),
      })
    )
    .optional(),
  workOrders: z
    .array(
      moWorkOrderInputSchema.extend({
        _id: z.string().optional(),
        status: z.enum(['Pending', 'In-Progress', 'Done']).optional(),
      })
    )
    .optional(),
});

export const produceMoSchema = z.object({
  finishedQuantity: z.coerce.number().positive().optional(),
  components: z
    .array(
      z.object({
        product: z.string().min(1),
        consumedQty: z.coerce.number().min(0),
      })
    )
    .optional(),
});

export const completeWorkOrderSchema = z.object({
  realDurationMinutes: z.coerce.number().min(0).optional(),
});

function roundNum(v) {
  return Number(Number(v).toFixed(4));
}

function populateMoQuery(query) {
  return query
    .populate('finishedProduct', 'reference name unit onHandQty reservedQty')
    .populate('bom', 'bomNumber reference quantity')
    .populate('assignee', 'name loginId position')
    .populate('linkedSalesOrder', 'soNumber status')
    .populate('components.product', 'reference name unit onHandQty reservedQty')
    .populate('workOrders.workCenter', 'code name location')
    .populate('workOrders.operator', 'name loginId');
}

function enrichMoAvailability(moDoc) {
  if (!moDoc) return null;
  const obj = typeof moDoc.toObject === 'function' ? moDoc.toObject() : { ...moDoc };

  let allAvailable = true;
  const components = (obj.components || []).map((c) => {
    const prod = c.product;
    const freeToUse = prod
      ? Math.max(0, roundNum(Number(prod.onHandQty || 0) - Number(prod.reservedQty || 0)))
      : 0;
    const effectiveAvailable = roundNum(freeToUse + Number(c.reservedQty || 0));
    const isAvailable =
      obj.status === 'Done' || obj.status === 'Cancelled'
        ? true
        : effectiveAvailable >= Number(c.toConsumeQty || 0);
    if (!isAvailable) allAvailable = false;

    return {
      ...c,
      availabilityStatus: isAvailable ? 'Available' : 'Not Available',
      freeToUseQty: freeToUse,
    };
  });

  return {
    ...obj,
    components,
    componentStatus:
      components.length === 0 || allAvailable ? 'Available' : 'Not Available',
  };
}

async function resolveComponentsAndWorkOrders({
  bomId,
  quantity,
  rawComponents,
  rawWorkOrders,
}) {
  let components = rawComponents || [];
  let workOrders = rawWorkOrders || [];

  if (bomId && components.length === 0 && workOrders.length === 0) {
    const bom = await Bom.findById(bomId);
    if (!bom || !bom.isActive) throw new AppError('Bill of Materials not found', 404);
    const scaled = buildMoLinesFromBom(bom, quantity);
    return scaled;
  }

  if (components.length > 0) {
    const prodIds = components.map((c) => c.product);
    const prods = await Product.find({ _id: { $in: prodIds }, isActive: true });
    const prodMap = new Map(prods.map((p) => [p._id.toString(), p]));
    components = components.map((c) => {
      const p = prodMap.get(c.product.toString());
      if (!p) throw new AppError(`Component product not found: ${c.product}`, 404);
      return {
        product: p._id,
        toConsumeQty: roundNum(c.toConsumeQty),
        reservedQty: 0,
        consumedQty: roundNum(c.consumedQty || 0),
        unit: c.unit || p.unit || 'Units',
      };
    });
  }

  if (workOrders.length > 0) {
    const wcIds = workOrders.map((w) => w.workCenter);
    const wcs = await WorkCenter.find({ _id: { $in: wcIds }, isActive: true });
    const wcSet = new Set(wcs.map((w) => w._id.toString()));
    workOrders = workOrders.map((w) => {
      if (!wcSet.has(w.workCenter.toString())) {
        throw new AppError(`Work Center not found: ${w.workCenter}`, 404);
      }
      return {
        operationName: w.operationName,
        workCenter: w.workCenter,
        expectedDurationMinutes: Math.max(1, Math.round(w.expectedDurationMinutes)),
        realDurationMinutes: roundNum(w.realDurationMinutes || 0),
        status: w.status || 'Pending',
      };
    });
  }

  return { components, workOrders };
}

export async function listManufacturingOrders({
  search = '',
  status = '',
  mine = false,
  userId = null,
} = {}) {
  const query = {};
  if (status === 'Late') {
    query.status = { $in: ['Confirmed', 'In-Progress'] };
    query.scheduleDate = { $lt: new Date() };
  } else if (status) {
    query.status = status;
  }
  if (mine && userId) {
    query.assignee = userId;
  }

  const docs = await populateMoQuery(ManufacturingOrder.find(query).sort({ createdAt: -1 }));
  let enriched = docs.map(enrichMoAvailability);

  if (search.trim()) {
    const needle = search.trim().toLowerCase();
    enriched = enriched.filter(
      (mo) =>
        mo.moNumber.toLowerCase().includes(needle) ||
        (mo.finishedProduct?.name || '').toLowerCase().includes(needle) ||
        (mo.assignee?.name || '').toLowerCase().includes(needle)
    );
  }

  return enriched;
}

export async function getManufacturingOrderById(id) {
  const doc = await populateMoQuery(ManufacturingOrder.findById(id));
  if (!doc) throw new AppError('Manufacturing Order not found', 404);
  return enrichMoAvailability(doc);
}

export async function createManufacturingOrder(payload, actor = null) {
  const finished = await Product.findById(payload.finishedProduct);
  if (!finished || !finished.isActive) {
    throw new AppError('Finished Product not found', 404);
  }

  const { components, workOrders } = await resolveComponentsAndWorkOrders({
    bomId: payload.bom || null,
    quantity: payload.quantity,
    rawComponents: payload.components,
    rawWorkOrders: payload.workOrders,
  });

  const moNumber = await getNextSequence('manufacturingOrder', 'MO');

  const created = await ManufacturingOrder.create({
    moNumber,
    finishedProduct: finished._id,
    quantity: roundNum(payload.quantity),
    unit: payload.unit || finished.unit || 'Units',
    bom: payload.bom || null,
    scheduleDate: payload.scheduleDate || new Date(),
    assignee: payload.assignee || actor?._id || null,
    status: 'Draft',
    components,
    workOrders,
  });

  await recordAudit({
    module: 'Manufacturing',
    recordType: 'ManufacturingOrder',
    recordId: created._id,
    recordReference: created.moNumber,
    action: 'Create',
    fieldChanged: 'Manufacturing Order',
    oldValue: '—',
    newValue: `${finished.name} (Qty: ${created.quantity})`,
    actor,
  });

  return getManufacturingOrderById(created._id);
}

export async function updateManufacturingOrder(id, payload) {
  const mo = await ManufacturingOrder.findById(id);
  if (!mo) throw new AppError('Manufacturing Order not found', 404);

  if (['Done', 'Cancelled'].includes(mo.status)) {
    throw new AppError(`Cannot modify Manufacturing Order in "${mo.status}" status`, 400);
  }

  if (mo.status === 'Draft') {
    if (payload.finishedProduct !== undefined) {
      const finished = await Product.findById(payload.finishedProduct);
      if (!finished || !finished.isActive) throw new AppError('Finished Product not found', 404);
      mo.finishedProduct = finished._id;
      mo.unit = payload.unit || finished.unit || mo.unit;
    }
    if (payload.quantity !== undefined) mo.quantity = roundNum(payload.quantity);
    if (payload.bom !== undefined) mo.bom = payload.bom || null;
    if (payload.scheduleDate !== undefined) mo.scheduleDate = payload.scheduleDate;
    if (payload.assignee !== undefined) mo.assignee = payload.assignee || null;

    if (payload.components !== undefined || payload.workOrders !== undefined) {
      const resolved = await resolveComponentsAndWorkOrders({
        bomId: mo.bom,
        quantity: mo.quantity,
        rawComponents: payload.components || [],
        rawWorkOrders: payload.workOrders || [],
      });
      if (payload.components !== undefined) mo.components = resolved.components;
      if (payload.workOrders !== undefined) mo.workOrders = resolved.workOrders;
    }
  } else {
    // Confirmed / In-Progress / To Close: allow updating consumedQty & adding/updating workOrders per mockup
    if (payload.scheduleDate !== undefined) mo.scheduleDate = payload.scheduleDate;
    if (payload.assignee !== undefined) mo.assignee = payload.assignee || null;

    if (payload.components) {
      const incomingConsumed = new Map(
        payload.components.map((c) => [c.product.toString(), roundNum(c.consumedQty || 0)])
      );
      for (const comp of mo.components) {
        const val = incomingConsumed.get(comp.product.toString());
        if (val !== undefined) comp.consumedQty = val;
      }
    }

    if (payload.workOrders) {
      const wcIds = payload.workOrders.map((w) => w.workCenter);
      const wcs = await WorkCenter.find({ _id: { $in: wcIds }, isActive: true });
      const wcSet = new Set(wcs.map((w) => w._id.toString()));

      const existingMap = new Map(mo.workOrders.map((w) => [w._id.toString(), w]));
      const nextWorkOrders = [];

      for (const w of payload.workOrders) {
        if (!wcSet.has(w.workCenter.toString())) {
          throw new AppError(`Work Center not found: ${w.workCenter}`, 404);
        }
        const existing = w._id ? existingMap.get(w._id.toString()) : null;
        if (existing) {
          existing.operationName = w.operationName;
          existing.workCenter = w.workCenter;
          existing.expectedDurationMinutes = Math.max(
            1,
            Math.round(w.expectedDurationMinutes)
          );
          if (w.realDurationMinutes !== undefined) {
            existing.realDurationMinutes = roundNum(w.realDurationMinutes);
          }
          nextWorkOrders.push(existing);
        } else {
          nextWorkOrders.push({
            operationName: w.operationName,
            workCenter: w.workCenter,
            expectedDurationMinutes: Math.max(1, Math.round(w.expectedDurationMinutes)),
            realDurationMinutes: roundNum(w.realDurationMinutes || 0),
            status: 'Pending',
          });
        }
      }
      mo.workOrders = nextWorkOrders;
    }
  }

  await mo.save();
  return getManufacturingOrderById(mo._id);
}

/**
 * Confirm MO: reserves required components from stock (`MO_RESERVE`).
 */
export async function confirmManufacturingOrder(id, actor = null) {
  const confirmedId = await runInTransaction(async (session) => {
    const query = ManufacturingOrder.findById(id);
    if (session) query.session(session);
    const mo = await query;

    if (!mo) throw new AppError('Manufacturing Order not found', 404);
    if (mo.status !== 'Draft') {
      throw new AppError(`Cannot confirm Manufacturing Order from "${mo.status}"`, 400);
    }

    for (const comp of mo.components) {
      const resv = await reserveAvailableStock({
        productId: comp.product,
        requestedQty: comp.toConsumeQty,
        allowPartial: true,
        movementType: 'MO_RESERVE',
        referenceType: 'ManufacturingOrder',
        referenceId: mo._id,
        referenceCode: mo.moNumber,
        note: `Reserved components for ${mo.moNumber}`,
        actor,
        session,
      });
      comp.reservedQty = resv.reservedNow;
      if (!comp.consumedQty) comp.consumedQty = comp.toConsumeQty;
    }

    mo.status = 'Confirmed';
    await mo.save(session ? { session } : {});
    await recordAudit({
      module: 'Manufacturing',
      recordType: 'ManufacturingOrder',
      recordId: mo._id,
      recordReference: mo.moNumber,
      action: 'Update',
      fieldChanged: 'Status',
      oldValue: 'Draft',
      newValue: 'Confirmed',
      actor,
      session,
    });
    return mo._id;
  });

  return getManufacturingOrderById(confirmedId);
}

export async function startManufacturingOrder(id, actor = null) {
  const mo = await ManufacturingOrder.findById(id);
  if (!mo) throw new AppError('Manufacturing Order not found', 404);
  if (!['Confirmed', 'In-Progress'].includes(mo.status)) {
    throw new AppError(`Cannot start Manufacturing Order from "${mo.status}"`, 400);
  }

  mo.status = 'In-Progress';
  const firstPending = mo.workOrders.find((w) => w.status === 'Pending');
  if (firstPending) {
    firstPending.status = 'In-Progress';
    firstPending.startedAt = new Date();
    firstPending.operator = actor?._id || null;
  }

  await mo.save();
  return getManufacturingOrderById(mo._id);
}

export async function startWorkOrder(moId, woId, actor = null) {
  const mo = await ManufacturingOrder.findById(moId);
  if (!mo) throw new AppError('Manufacturing Order not found', 404);
  if (!['Confirmed', 'In-Progress', 'To Close'].includes(mo.status)) {
    throw new AppError('Manufacturing Order must be Confirmed before starting work orders', 400);
  }

  const wo = mo.workOrders.id(woId);
  if (!wo) throw new AppError('Work Order not found', 404);
  if (wo.status === 'Done') throw new AppError('Work Order is already completed', 400);

  wo.status = 'In-Progress';
  wo.startedAt = wo.startedAt || new Date();
  wo.operator = actor?._id || null;
  mo.status = 'In-Progress';

  await mo.save();
  return getManufacturingOrderById(mo._id);
}

export async function completeWorkOrder(moId, woId, payload = {}, actor = null) {
  const mo = await ManufacturingOrder.findById(moId);
  if (!mo) throw new AppError('Manufacturing Order not found', 404);
  if (!['Confirmed', 'In-Progress', 'To Close'].includes(mo.status)) {
    throw new AppError('Manufacturing Order must be Confirmed to complete work orders', 400);
  }

  const wo = mo.workOrders.id(woId);
  if (!wo) throw new AppError('Work Order not found', 404);

  const now = new Date();
  wo.status = 'Done';
  wo.completedAt = now;
  wo.operator = wo.operator || actor?._id || null;

  if (payload.realDurationMinutes !== undefined) {
    wo.realDurationMinutes = roundNum(payload.realDurationMinutes);
  } else if (wo.startedAt) {
    const elapsedMins = Math.max(
      1,
      Math.round((now.getTime() - new Date(wo.startedAt).getTime()) / 60000)
    );
    wo.realDurationMinutes = elapsedMins;
  } else {
    wo.realDurationMinutes = wo.expectedDurationMinutes;
  }

  const prevStatus = mo.status;
  const allDone = mo.workOrders.every((item) => item.status === 'Done');
  mo.status = allDone ? 'To Close' : 'In-Progress';

  await mo.save();
  await recordAudit({
    module: 'Manufacturing',
    recordType: 'ManufacturingOrder',
    recordId: mo._id,
    recordReference: mo.moNumber,
    action: 'Update',
    fieldChanged: `Work Order: ${wo.operationName}`,
    oldValue: prevStatus,
    newValue: `Done (${wo.realDurationMinutes}m)`,
    actor,
  });
  return getManufacturingOrderById(mo._id);
}

/**
 * Produce / Complete Manufacturing Order (Steps 5 & 6 from PDF):
 * - Deducts consumed components from stock (`MO_CONSUME`, releases component reservations)
 * - Adds finished goods to stock (`MO_PRODUCE`)
 * - Marks all Work Orders Done & transitions MO to `Done`.
 */
export async function produceManufacturingOrder(id, payload = {}, actor = null) {
  const doneId = await runInTransaction(async (session) => {
    const query = ManufacturingOrder.findById(id);
    if (session) query.session(session);
    const mo = await query;

    if (!mo) throw new AppError('Manufacturing Order not found', 404);
    if (!['Confirmed', 'In-Progress', 'To Close'].includes(mo.status)) {
      throw new AppError(
        `Manufacturing Order must be Confirmed or In-Progress to produce (current: ${mo.status})`,
        400
      );
    }

    const overrideMap = new Map(
      (payload.components || []).map((c) => [c.product.toString(), roundNum(c.consumedQty)])
    );

    for (const comp of mo.components) {
      const qtyToConsume = overrideMap.has(comp.product.toString())
        ? overrideMap.get(comp.product.toString())
        : comp.consumedQty > 0
          ? comp.consumedQty
          : comp.toConsumeQty;

      if (qtyToConsume > 0) {
        await consumeStock({
          productId: comp.product,
          consumeQty: qtyToConsume,
          releaseReservedQty: comp.reservedQty,
          movementType: 'MO_CONSUME',
          referenceType: 'ManufacturingOrder',
          referenceId: mo._id,
          referenceCode: mo.moNumber,
          note: `Consumed in ${mo.moNumber}`,
          actor,
          session,
        });
      } else if (comp.reservedQty > 0) {
        await releaseReservation({
          productId: comp.product,
          qty: comp.reservedQty,
          movementType: 'MO_RELEASE',
          referenceType: 'ManufacturingOrder',
          referenceId: mo._id,
          referenceCode: mo.moNumber,
          note: `Released unused component reservation in ${mo.moNumber}`,
          actor,
          session,
        });
      }

      comp.consumedQty = qtyToConsume;
      comp.reservedQty = 0;
    }

    const producedQty = roundNum(payload.finishedQuantity || mo.quantity);
    await adjustOnHand({
      productId: mo.finishedProduct,
      deltaQty: producedQty,
      movementType: 'MO_PRODUCE',
      referenceType: 'ManufacturingOrder',
      referenceId: mo._id,
      referenceCode: mo.moNumber,
      note: `Produced finished goods in ${mo.moNumber}`,
      actor,
      session,
    });

    for (const wo of mo.workOrders) {
      if (wo.status !== 'Done') {
        wo.status = 'Done';
        wo.completedAt = wo.completedAt || new Date();
        if (!wo.realDurationMinutes) wo.realDurationMinutes = wo.expectedDurationMinutes;
      }
    }

    const prevStatus = mo.status;
    mo.finishedQuantity = producedQty;
    mo.status = 'Done';

    await mo.save(session ? { session } : {});
    await recordAudit({
      module: 'Manufacturing',
      recordType: 'ManufacturingOrder',
      recordId: mo._id,
      recordReference: mo.moNumber,
      action: 'Update',
      fieldChanged: 'Manufacturing Completion',
      oldValue: prevStatus,
      newValue: `Done (+${producedQty} units)`,
      actor,
      session,
    });
    return mo._id;
  });

  return getManufacturingOrderById(doneId);
}

export async function cancelManufacturingOrder(id, actor = null) {
  const cancelledId = await runInTransaction(async (session) => {
    const query = ManufacturingOrder.findById(id);
    if (session) query.session(session);
    const mo = await query;

    if (!mo) throw new AppError('Manufacturing Order not found', 404);
    if (['Done', 'Cancelled'].includes(mo.status)) {
      throw new AppError(`Cannot cancel Manufacturing Order in "${mo.status}" status`, 400);
    }

    for (const comp of mo.components) {
      if (comp.reservedQty > 0) {
        await releaseReservation({
          productId: comp.product,
          qty: comp.reservedQty,
          movementType: 'MO_RELEASE',
          referenceType: 'ManufacturingOrder',
          referenceId: mo._id,
          referenceCode: mo.moNumber,
          note: `Released reservation on cancel of ${mo.moNumber}`,
          actor,
          session,
        });
        comp.reservedQty = 0;
      }
    }

    const prevStatus = mo.status;
    mo.status = 'Cancelled';
    await mo.save(session ? { session } : {});
    await recordAudit({
      module: 'Manufacturing',
      recordType: 'ManufacturingOrder',
      recordId: mo._id,
      recordReference: mo.moNumber,
      action: 'Update',
      fieldChanged: 'Status',
      oldValue: prevStatus,
      newValue: 'Cancelled',
      actor,
      session,
    });
    return mo._id;
  });

  return getManufacturingOrderById(cancelledId);
}
