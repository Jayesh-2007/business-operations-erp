import { z } from 'zod';
import { runInTransaction } from '../config/db.js';
import { AppError } from '../middleware/error.middleware.js';
import { getNextSequence } from '../models/Counter.js';
import { PROCUREMENT_METHODS, Product } from '../models/Product.js';
import { StockLedger } from '../models/StockLedger.js';
import { recordAudit, recordAuditBatch } from './audit.service.js';
import { adjustOnHand, getProductLedger } from './inventory.service.js';
import { normalizeAliases } from '../utils/phone.js';

const baseProductSchema = z.object({
  name: z.string().trim().min(1, 'Product name is required').max(120),
  reference: z.string().trim().max(24).optional(),
  unit: z.string().trim().min(1).max(30).default('Units'),
  category: z.string().trim().max(60).default('Furniture'),
  aliases: z.union([z.array(z.string()), z.string()]).optional(),
  isRawMaterial: z.boolean().default(false),
  salesPrice: z.coerce.number().min(0, 'Sales Price cannot be negative'),
  costPrice: z.coerce.number().min(0, 'Cost Price cannot be negative'),
  onHandQty: z.coerce.number().min(0, 'On Hand Qty cannot be negative').default(0),
  procureOnDemand: z.boolean().default(false),
  procurementMethod: z.enum(PROCUREMENT_METHODS).nullable().optional(),
  vendorId: z.string().nullable().optional(),
  vendorName: z.string().trim().max(120).optional().default(''),
  bomId: z.string().nullable().optional(),
  bomReference: z.string().trim().max(60).optional().default(''),
  imageDataUrl: z.string().max(600000).optional().default(''),
});

export const createProductSchema = baseProductSchema.superRefine((data, ctx) => {
  if (data.procureOnDemand) {
    if (!data.procurementMethod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['procurementMethod'],
        message: 'Procurement Method (Purchase or Manufacturing) is required when Procure on Demand is enabled',
      });
    }
    if (data.procurementMethod === 'Purchase' && !data.vendorName && !data.vendorId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vendorName'],
        message: 'Vendor is required when Procurement Method is Purchase',
      });
    }
    if (data.procurementMethod === 'Manufacturing' && !data.bomReference && !data.bomId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bomReference'],
        message: 'Bill of Materials (BoM) is required when Procurement Method is Manufacturing',
      });
    }
  }
});

export const updateProductSchema = baseProductSchema.partial().superRefine((data, ctx) => {
  if (data.procureOnDemand === true) {
    if (!data.procurementMethod) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['procurementMethod'],
        message: 'Procurement Method is required when Procure on Demand is enabled',
      });
    }
    if (data.procurementMethod === 'Purchase' && !data.vendorName && !data.vendorId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['vendorName'],
        message: 'Vendor is required when Procurement Method is Purchase',
      });
    }
    if (data.procurementMethod === 'Manufacturing' && !data.bomReference && !data.bomId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bomReference'],
        message: 'Bill of Materials (BoM) is required when Procurement Method is Manufacturing',
      });
    }
  }
});

export const adjustStockSchema = z.object({
  deltaQty: z.coerce.number().refine((v) => v !== 0, 'Adjustment quantity cannot be zero'),
  note: z.string().trim().max(240).optional().default('Manual stock adjustment'),
});

export async function listProducts({ search = '', strategy = '' } = {}) {
  const query = { isActive: true };
  if (search.trim()) {
    const regex = new RegExp(search.trim(), 'i');
    query.$or = [
      { name: regex },
      { reference: regex },
      { category: regex },
      { aliases: regex },
    ];
  }
  if (strategy === 'MTO') query.procureOnDemand = true;
  if (strategy === 'MTS') query.procureOnDemand = false;

  return Product.find(query).sort({ createdAt: -1 });
}

export async function getProductById(productId) {
  const product = await Product.findById(productId);
  if (!product) throw new AppError('Product not found', 404);
  return product;
}

export async function createProduct(payload, actor = null) {
  return runInTransaction(async (session) => {
    const reference =
      payload.reference?.trim() || (await getNextSequence('product', 'PROD', session));

    const existingRef = await Product.findOne({ reference }).session(session);
    if (existingRef) {
      throw new AppError(`Product reference ${reference} already exists`, 409);
    }

    const initialOnHand = Number(payload.onHandQty || 0);

    const [created] = await Product.create(
      [
        {
          reference,
          name: payload.name,
          unit: payload.unit || 'Units',
          category: payload.category || 'Furniture',
          aliases: normalizeAliases(payload.aliases),
          isRawMaterial: Boolean(payload.isRawMaterial),
          salesPrice: payload.salesPrice,
          costPrice: payload.costPrice,
          onHandQty: 0,
          reservedQty: 0,
          procureOnDemand: Boolean(payload.procureOnDemand),
          procurementMethod: payload.procureOnDemand ? payload.procurementMethod : null,
          vendorId: payload.vendorId || null,
          vendorName: payload.procureOnDemand && payload.procurementMethod === 'Purchase' ? payload.vendorName || '' : '',
          bomId: payload.bomId || null,
          bomReference: payload.procureOnDemand && payload.procurementMethod === 'Manufacturing' ? payload.bomReference || '' : '',
          imageDataUrl: payload.imageDataUrl || '',
        },
      ],
      session ? { session } : {}
    );

    if (initialOnHand > 0) {
      const adjusted = await adjustOnHand({
        productId: created._id,
        deltaQty: initialOnHand,
        movementType: 'OPENING_STOCK',
        referenceType: 'Product',
        referenceId: created._id,
        referenceCode: created.reference,
        note: 'Opening stock on product creation',
        actor,
        session,
      });
      await recordAudit({
        module: 'Product',
        recordType: 'Product',
        recordId: created._id,
        recordReference: created.reference,
        action: 'Create',
        fieldChanged: 'Product',
        oldValue: '—',
        newValue: `${created.name} (On Hand: ${initialOnHand})`,
        actor,
        session,
      });
      return adjusted.product;
    }

    await recordAudit({
      module: 'Product',
      recordType: 'Product',
      recordId: created._id,
      recordReference: created.reference,
      action: 'Create',
      fieldChanged: 'Product',
      oldValue: '—',
      newValue: created.name,
      actor,
      session,
    });

    return created;
  });
}

export async function updateProduct(productId, payload, actor = null) {
  return runInTransaction(async (session) => {
    const query = Product.findById(productId);
    if (session) query.session(session);
    const product = await query;

    if (!product) throw new AppError('Product not found', 404);

    const changes = [];
    const track = (field, oldVal, newVal) => {
      if (String(oldVal) !== String(newVal)) {
        changes.push({
          module: 'Product',
          recordType: 'Product',
          recordId: product._id,
          recordReference: product.reference,
          action: 'Update',
          fieldChanged: field,
          oldValue: oldVal,
          newValue: newVal,
          actor,
        });
      }
    };

    if (payload.name !== undefined) {
      track('Product Name', product.name, payload.name);
      product.name = payload.name;
    }
    if (payload.unit !== undefined) product.unit = payload.unit;
    if (payload.category !== undefined) product.category = payload.category;
    if (payload.aliases !== undefined) product.aliases = normalizeAliases(payload.aliases);
    if (payload.isRawMaterial !== undefined) product.isRawMaterial = payload.isRawMaterial;
    if (payload.salesPrice !== undefined) {
      track('Sales Price', product.salesPrice, payload.salesPrice);
      product.salesPrice = payload.salesPrice;
    }
    if (payload.costPrice !== undefined) {
      track('Cost Price', product.costPrice, payload.costPrice);
      product.costPrice = payload.costPrice;
    }
    if (payload.imageDataUrl !== undefined) product.imageDataUrl = payload.imageDataUrl;

    if (payload.procureOnDemand !== undefined) {
      track('Procure on Demand', product.procureOnDemand, payload.procureOnDemand);
      product.procureOnDemand = payload.procureOnDemand;
      if (!payload.procureOnDemand) {
        product.procurementMethod = null;
        product.vendorId = null;
        product.vendorName = '';
        product.bomId = null;
        product.bomReference = '';
      }
    }

    if (product.procureOnDemand) {
      if (payload.procurementMethod !== undefined) {
        product.procurementMethod = payload.procurementMethod;
      }
      if (product.procurementMethod === 'Purchase') {
        if (payload.vendorName !== undefined) product.vendorName = payload.vendorName;
        if (payload.vendorId !== undefined) product.vendorId = payload.vendorId;
        product.bomId = null;
        product.bomReference = '';
      } else if (product.procurementMethod === 'Manufacturing') {
        if (payload.bomReference !== undefined) product.bomReference = payload.bomReference;
        if (payload.bomId !== undefined) product.bomId = payload.bomId;
        product.vendorId = null;
        product.vendorName = '';
      }
    }

    await product.save(session ? { session } : {});

    if (payload.onHandQty !== undefined) {
      const targetOnHand = Number(payload.onHandQty);
      if (targetOnHand < product.reservedQty) {
        throw new AppError(
          `On Hand Qty (${targetOnHand}) cannot be less than Reserved Qty (${product.reservedQty})`,
          400
        );
      }
      const delta = Number((targetOnHand - product.onHandQty).toFixed(4));
      if (delta !== 0) {
        track('On Hand Qty', product.onHandQty, targetOnHand);
        const res = await adjustOnHand({
          productId: product._id,
          deltaQty: delta,
          movementType: 'MANUAL_ADJUSTMENT',
          referenceType: 'Product',
          referenceId: product._id,
          referenceCode: product.reference,
          note: 'Updated On Hand Qty via Product Form',
          actor,
          session,
        });
        await recordAuditBatch(changes, session);
        return res.product;
      }
    }

    await recordAuditBatch(changes, session);
    return product;
  });
}

export async function manualStockAdjustment(productId, { deltaQty, note }, actor = null) {
  return runInTransaction(async (session) => {
    const query = Product.findById(productId);
    if (session) query.session(session);
    const product = await query;
    if (!product) throw new AppError('Product not found', 404);

    if (product.onHandQty + deltaQty < product.reservedQty) {
      throw new AppError(
        `Cannot reduce On-Hand below Reserved Qty (${product.reservedQty})`,
        400
      );
    }

    const result = await adjustOnHand({
      productId,
      deltaQty,
      movementType: 'MANUAL_ADJUSTMENT',
      referenceType: 'Product',
      referenceId: product._id,
      referenceCode: product.reference,
      note,
      actor,
      session,
    });
    await recordAudit({
      module: 'Product',
      recordType: 'Product',
      recordId: product._id,
      recordReference: product.reference,
      action: 'Update',
      fieldChanged: 'On Hand Qty',
      oldValue: product.onHandQty,
      newValue: result.product.onHandQty,
      actor,
      session,
    });
    return result;
  });
}

export async function deleteProduct(productId, actor = null) {
  const product = await Product.findById(productId);
  if (!product) throw new AppError('Product not found', 404);
  if (product.reservedQty > 0) {
    throw new AppError('Cannot delete a product that has reserved stock', 400);
  }
  product.isActive = false;
  await product.save();
  await recordAudit({
    module: 'Product',
    recordType: 'Product',
    recordId: product._id,
    recordReference: product.reference,
    action: 'Delete',
    fieldChanged: 'Product',
    oldValue: product.name,
    newValue: 'Archived',
    actor,
  });
  return product;
}

export async function fetchProductLedger(productId) {
  await getProductById(productId);
  return getProductLedger(productId, 100);
}

export async function fetchRecentStockLedger(limit = 50) {
  return StockLedger.find({}).sort({ createdAt: -1 }).limit(limit);
}
