import { z } from 'zod';
import { ACCESS_LEVELS, ROLE_TYPES } from '../constants/roles.js';
import { AppError } from '../middleware/error.middleware.js';
import {
  ASSISTANT_CHANNELS,
  ASSISTANT_INTENTS,
  ASSISTANT_LANGUAGES,
  AiCommandLog,
  CONFIRMATION_STATES,
} from '../models/AiCommandLog.js';
import { getNextSequence } from '../models/Counter.js';
import { ManufacturingOrder } from '../models/ManufacturingOrder.js';
import { Product } from '../models/Product.js';
import { PurchaseOrder } from '../models/PurchaseOrder.js';
import { SalesOrder } from '../models/SalesOrder.js';
import { User } from '../models/User.js';
import { WorkCenter } from '../models/WorkCenter.js';
import { normalizeWhatsAppPhone } from '../utils/phone.js';

/**
 * Maps each AI Assistant intent to the ERP module/action RBAC rules required to perform it.
 * `mode: 'all'` requires every listed check; `mode: 'any'` passes if any listed check succeeds.
 */
export const INTENT_PERMISSION_MAP = {
  START_WORK_ORDER: {
    mode: 'all',
    checks: [{ module: 'manufacturing', action: 'edit' }],
  },
  COMPLETE_WORK_ORDER: {
    mode: 'all',
    checks: [{ module: 'manufacturing', action: 'edit' }],
  },
  EXTRA_MATERIAL_CONSUMPTION: {
    mode: 'all',
    checks: [
      { module: 'manufacturing', action: 'edit' },
      { module: 'product', action: 'edit' },
    ],
  },
  COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION: {
    mode: 'all',
    checks: [
      { module: 'manufacturing', action: 'edit' },
      { module: 'product', action: 'edit' },
    ],
  },
  PRODUCE_MO: {
    mode: 'all',
    checks: [
      { module: 'manufacturing', action: 'edit' },
      { module: 'product', action: 'edit' },
    ],
  },
  RECEIVE_PO: {
    mode: 'all',
    checks: [{ module: 'purchase', action: 'edit' }],
  },
  QUERY_STOCK: {
    mode: 'all',
    checks: [{ module: 'product', action: 'view' }],
  },
  QUERY_ORDER_STATUS: {
    mode: 'any',
    checks: [
      { module: 'sales', action: 'view' },
      { module: 'manufacturing', action: 'view' },
      { module: 'purchase', action: 'view' },
    ],
  },
  UNKNOWN: {
    mode: 'any',
    checks: [],
  },
};

export const resolveWorkerSchema = z.object({
  phone: z.string().trim().min(1, 'Phone number is required'),
  intent: z.enum(ASSISTANT_INTENTS).optional(),
});

function hasModuleAction(user, moduleName, action) {
  if (!user) return false;
  if (user.roleType === ROLE_TYPES.SYSTEM_ADMIN) return true;
  const perm = user.moduleAccess?.[moduleName];
  if (!perm || perm.level === ACCESS_LEVELS.NONE) return false;
  if (perm.level === ACCESS_LEVELS.ADMIN) return true;
  return Boolean(perm.actions?.[action]);
}

/**
 * Evaluate whether a user is authorized to execute a given assistant intent.
 */
export function checkUserPermissionForIntent(user, intent) {
  if (!user || !user.isActive) {
    return { allowed: false, missingPermissions: ['active_account'] };
  }
  if (user.voiceAssistantEnabled === false) {
    return { allowed: false, missingPermissions: ['voice_assistant_enabled'] };
  }

  const rule = INTENT_PERMISSION_MAP[intent] || INTENT_PERMISSION_MAP.UNKNOWN;
  if (!rule.checks.length) {
    return { allowed: true, missingPermissions: [] };
  }

  if (user.roleType === ROLE_TYPES.SYSTEM_ADMIN) {
    return { allowed: true, missingPermissions: [] };
  }

  const failed = rule.checks.filter((c) => !hasModuleAction(user, c.module, c.action));

  if (rule.mode === 'any') {
    const passedSome = failed.length < rule.checks.length;
    return {
      allowed: passedSome,
      missingPermissions: passedSome
        ? []
        : failed.map((c) => `${c.module}.${c.action}`),
    };
  }

  return {
    allowed: failed.length === 0,
    missingPermissions: failed.map((c) => `${c.module}.${c.action}`),
  };
}

/**
 * Assert RBAC authorization for an assistant intent, throwing 403 AppError on denial.
 */
export function assertWorkerPermissionForIntent(user, intent) {
  const result = checkUserPermissionForIntent(user, intent);
  if (!result.allowed) {
    throw new AppError(
      `Permission denied for ${intent} (requires: ${result.missingPermissions.join(', ')})`,
      403
    );
  }
  return result;
}

/**
 * List all assistant intents permitted for the given user.
 */
export function getPermittedIntents(user) {
  return ASSISTANT_INTENTS.filter(
    (intent) => intent !== 'UNKNOWN' && checkUserPermissionForIntent(user, intent).allowed
  );
}

/**
 * Resolve a WhatsApp/mobile sender phone number to an active, assistant-enabled ERP User.
 */
export async function resolveWorkerByPhone(rawPhone) {
  const normalized = normalizeWhatsAppPhone(rawPhone);
  if (!normalized) {
    throw new AppError('Invalid WhatsApp/mobile phone number', 400);
  }

  let user = await User.findOne({ whatsappNumber: normalized });

  // Self-heal fallback: match legacy users who only have mobileNumber formatted with spaces/dashes
  if (!user) {
    const candidates = await User.find({ mobileNumber: { $ne: '' } });
    const matched = candidates.find(
      (candidate) => normalizeWhatsAppPhone(candidate.mobileNumber) === normalized
    );
    if (matched) {
      matched.whatsappNumber = normalized;
      await matched.save();
      user = matched;
    }
  }

  if (!user) {
    throw new AppError(`No ERP worker registered for ${normalized}`, 404);
  }
  if (!user.isActive) {
    throw new AppError('Worker account is inactive', 403);
  }
  if (user.voiceAssistantEnabled === false) {
    throw new AppError('Voice/WhatsApp Assistant is disabled for this worker', 403);
  }

  return user;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Extract normalized SO / MO / PO reference patterns from free-form text (e.g. "SO-105", "so 105").
 */
export function extractOrderReferenceCodes(text = '') {
  const matches = { SO: [], MO: [], PO: [] };
  if (typeof text !== 'string' || !text.trim()) return matches;

  const regex = /\b(SO|MO|PO)[\s#-]*0*(\d+)\b/gi;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const prefix = match[1].toUpperCase();
    const numericPart = match[2];
    if (!matches[prefix].includes(numericPart)) {
      matches[prefix].push(numericPart);
    }
  }
  return matches;
}

function buildOrderNumberRegexList(prefix, numericCodes = []) {
  return numericCodes.map(
    (num) => new RegExp(`^${prefix}-0*${escapeRegex(num)}$`, 'i')
  );
}

function scoreAliasTextMatch(haystackLower, candidates = []) {
  const scored = [];
  for (const item of candidates) {
    const terms = [item.name, item.reference, item.code, ...(item.aliases || [])]
      .filter((t) => typeof t === 'string' && t.trim().length > 0);

    let bestTerm = null;
    for (const term of terms) {
      const normalizedTerm = term.trim().toLowerCase();
      if (normalizedTerm.length < 2) continue;
      if (haystackLower.includes(normalizedTerm)) {
        if (!bestTerm || normalizedTerm.length > bestTerm.length) {
          bestTerm = term;
        }
      }
    }

    if (bestTerm) {
      scored.push({ item, matchedTerm: bestTerm, score: bestTerm.length });
    }
  }
  return scored.sort((a, b) => b.score - a.score);
}

/**
 * Gather grounded live ERP entities (SOs, MOs, POs, Products, WorkCenters) matching a query or utterance.
 */
export async function resolveErpEntitiesByText(queryText = '') {
  const text = typeof queryText === 'string' ? queryText.trim() : '';
  const lower = text.toLowerCase();
  const extracted = extractOrderReferenceCodes(text);

  const [allProducts, allWorkCenters] = await Promise.all([
    Product.find({ isActive: true })
      .select('reference name unit category aliases isRawMaterial onHandQty reservedQty procureOnDemand procurementMethod')
      .sort({ name: 1 })
      .lean(),
    WorkCenter.find({ isActive: true })
      .select('code name location aliases')
      .sort({ name: 1 })
      .lean(),
  ]);

  const matchedProducts = lower
    ? scoreAliasTextMatch(lower, allProducts).map(({ item, matchedTerm }) => ({
        _id: item._id,
        reference: item.reference,
        name: item.name,
        unit: item.unit,
        aliases: item.aliases || [],
        matchedTerm,
        onHandQty: item.onHandQty,
        reservedQty: item.reservedQty,
        freeToUseQty: Math.max(0, Number((item.onHandQty - item.reservedQty).toFixed(4))),
      }))
    : [];

  const matchedWorkCenters = lower
    ? scoreAliasTextMatch(lower, allWorkCenters).map(({ item, matchedTerm }) => ({
        _id: item._id,
        code: item.code,
        name: item.name,
        location: item.location,
        aliases: item.aliases || [],
        matchedTerm,
      }))
    : [];

  const soQuery = extracted.SO.length
    ? { soNumber: { $in: buildOrderNumberRegexList('SO', extracted.SO) } }
    : { status: { $in: ['Confirmed', 'Partially Delivered'] } };

  const salesOrders = await SalesOrder.find(soQuery)
    .select('soNumber customerName status expectedDeliveryDate')
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  const soIds = salesOrders.map((s) => s._id);
  const moOrClauses = [];
  if (extracted.MO.length) {
    moOrClauses.push({ moNumber: { $in: buildOrderNumberRegexList('MO', extracted.MO) } });
  }
  if (extracted.SO.length && soIds.length) {
    moOrClauses.push({ linkedSalesOrder: { $in: soIds } });
  }

  const moQuery =
    moOrClauses.length > 0
      ? { $or: moOrClauses }
      : { status: { $in: ['Confirmed', 'In-Progress', 'To Close'] } };

  const manufacturingOrders = await ManufacturingOrder.find(moQuery)
    .populate('finishedProduct', 'reference name unit aliases')
    .populate('linkedSalesOrder', 'soNumber customerName status')
    .populate('components.product', 'reference name unit aliases onHandQty reservedQty')
    .populate('workOrders.workCenter', 'code name aliases')
    .sort({ createdAt: -1 })
    .limit(15)
    .lean();

  const poQuery = extracted.PO.length
    ? { poNumber: { $in: buildOrderNumberRegexList('PO', extracted.PO) } }
    : { status: { $in: ['Confirmed', 'Partially Received'] } };

  const purchaseOrders = await PurchaseOrder.find(poQuery)
    .populate('items.product', 'reference name unit aliases')
    .sort({ createdAt: -1 })
    .limit(10)
    .lean();

  return {
    extractedReferences: extracted,
    matchedProducts,
    matchedWorkCenters,
    salesOrders,
    manufacturingOrders,
    purchaseOrders,
    catalogSummary: {
      products: allProducts.map((p) => ({
        _id: p._id,
        reference: p.reference,
        name: p.name,
        unit: p.unit,
        aliases: p.aliases || [],
        freeToUseQty: Math.max(0, Number((p.onHandQty - p.reservedQty).toFixed(4))),
      })),
      workCenters: allWorkCenters.map((wc) => ({
        _id: wc._id,
        code: wc.code,
        name: wc.name,
        aliases: wc.aliases || [],
      })),
    },
  };
}

/**
 * Create an AiCommandLog entry with strict whatsappMessageId idempotency protection.
 */
export async function createCommandLog(payload) {
  const cleanMsgId =
    typeof payload.whatsappMessageId === 'string' && payload.whatsappMessageId.trim()
      ? payload.whatsappMessageId.trim()
      : undefined;

  if (cleanMsgId) {
    const existing = await AiCommandLog.findOne({ whatsappMessageId: cleanMsgId }).populate(
      'user',
      'loginId name position whatsappNumber preferredLanguage'
    );
    if (existing) {
      return { duplicate: true, log: existing };
    }
  }

  const commandCode = await getNextSequence('aiCommand', 'AI');
  const fromPhone = payload.fromPhone ? normalizeWhatsAppPhone(payload.fromPhone) : '';

  try {
    const created = await AiCommandLog.create({
      commandCode,
      ...(cleanMsgId ? { whatsappMessageId: cleanMsgId } : {}),
      channel: payload.channel || 'simulator',
      fromPhone,
      user: payload.user || null,
      rawText: payload.rawText || '',
      audioMeta: payload.audioMeta || {},
      detectedLanguage: ASSISTANT_LANGUAGES.includes(payload.detectedLanguage)
        ? payload.detectedLanguage
        : 'gu',
      parsedIntent: ASSISTANT_INTENTS.includes(payload.parsedIntent)
        ? payload.parsedIntent
        : 'UNKNOWN',
      confidence: typeof payload.confidence === 'number' ? payload.confidence : 0,
      resolvedEntities: payload.resolvedEntities || {},
      pendingPayload: payload.pendingPayload || null,
      confirmationState: CONFIRMATION_STATES.includes(payload.confirmationState)
        ? payload.confirmationState
        : 'PendingConfirmation',
      expiresAt: payload.expiresAt || null,
      botReplyText: payload.botReplyText || '',
      errorMessage: payload.errorMessage || '',
      linkedRecords: payload.linkedRecords || [],
      executedAt: payload.executedAt || null,
    });

    const populated = await AiCommandLog.findById(created._id).populate(
      'user',
      'loginId name position whatsappNumber preferredLanguage'
    );
    return { duplicate: false, log: populated };
  } catch (err) {
    if (err?.code === 11000 && cleanMsgId) {
      const existing = await AiCommandLog.findOne({ whatsappMessageId: cleanMsgId }).populate(
        'user',
        'loginId name position whatsappNumber preferredLanguage'
      );
      if (existing) {
        return { duplicate: true, log: existing };
      }
    }
    throw err;
  }
}

function canViewAllAssistantLogs(user) {
  if (!user) return false;
  if (user.roleType === ROLE_TYPES.SYSTEM_ADMIN) return true;
  const auditPerm = user.moduleAccess?.auditLogs;
  if (auditPerm && auditPerm.level !== ACCESS_LEVELS.NONE && (auditPerm.level === ACCESS_LEVELS.ADMIN || auditPerm.actions?.view)) {
    return true;
  }
  return false;
}

/**
 * List AI assistant command logs with filters and KPI counters.
 * Non-supervisor workers only see their own logs.
 */
export async function listAssistantLogs(
  { channel = '', confirmationState = '', parsedIntent = '', search = '', page = 1, limit = 50 } = {},
  currentUser = null
) {
  const baseScope = {};
  if (currentUser && !canViewAllAssistantLogs(currentUser)) {
    baseScope.user = currentUser._id;
  }

  const query = { ...baseScope };
  if (channel && ASSISTANT_CHANNELS.includes(channel)) {
    query.channel = channel;
  }
  if (confirmationState && CONFIRMATION_STATES.includes(confirmationState)) {
    query.confirmationState = confirmationState;
  }
  if (parsedIntent && ASSISTANT_INTENTS.includes(parsedIntent)) {
    query.parsedIntent = parsedIntent;
  }
  if (typeof search === 'string' && search.trim()) {
    const regex = new RegExp(escapeRegex(search.trim()), 'i');
    query.$or = [
      { commandCode: regex },
      { rawText: regex },
      { fromPhone: regex },
      { botReplyText: regex },
    ];
  }

  const pageNum = Math.max(1, Number(page) || 1);
  const limitNum = Math.min(100, Math.max(1, Number(limit) || 50));

  const [logs, total, totalCommands, pendingConfirmations, executedCommands, failedOrRejected] =
    await Promise.all([
      AiCommandLog.find(query)
        .populate('user', 'loginId name position whatsappNumber preferredLanguage')
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum),
      AiCommandLog.countDocuments(query),
      AiCommandLog.countDocuments(baseScope),
      AiCommandLog.countDocuments({
        ...baseScope,
        confirmationState: { $in: ['PendingConfirmation', 'NeedsDisambiguation'] },
      }),
      AiCommandLog.countDocuments({ ...baseScope, confirmationState: 'Executed' }),
      AiCommandLog.countDocuments({
        ...baseScope,
        confirmationState: { $in: ['Failed', 'Rejected', 'Expired'] },
      }),
    ]);

  return {
    logs,
    total,
    page: pageNum,
    limit: limitNum,
    kpis: {
      totalCommands,
      pendingConfirmations,
      executedCommands,
      failedOrRejected,
    },
  };
}

/**
 * Retrieve a single AI Command Log enforcing supervisor/owner visibility.
 */
export async function getAssistantLogById(logId, currentUser = null) {
  const log = await AiCommandLog.findById(logId).populate(
    'user',
    'loginId name position whatsappNumber preferredLanguage'
  );
  if (!log) {
    throw new AppError('Assistant command log not found', 404);
  }

  if (
    currentUser &&
    !canViewAllAssistantLogs(currentUser) &&
    log.user?._id?.toString() !== currentUser._id.toString()
  ) {
    throw new AppError('Access denied to this assistant command log', 403);
  }

  return log;
}
