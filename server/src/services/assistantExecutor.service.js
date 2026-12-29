import { z } from 'zod';
import { env } from '../config/env.js';
import { ROLE_TYPES } from '../constants/roles.js';
import { AppError } from '../middleware/error.middleware.js';
import {
  ASSISTANT_CHANNELS,
  ASSISTANT_LANGUAGES,
  AiCommandLog,
} from '../models/AiCommandLog.js';
import { ManufacturingOrder } from '../models/ManufacturingOrder.js';
import { Product } from '../models/Product.js';
import { PurchaseOrder } from '../models/PurchaseOrder.js';
import { SalesOrder } from '../models/SalesOrder.js';
import { User } from '../models/User.js';
import { normalizeWhatsAppPhone } from '../utils/phone.js';
import {
  formatAssistantPreview,
  matchWorkOrderOnMo,
  parseWorkerIntent,
} from './aiIntent.service.js';
import {
  assertWorkerPermissionForIntent,
  checkUserPermissionForIntent,
  createCommandLog,
  resolveErpEntitiesByText,
  resolveWorkerByPhone,
} from './assistantContext.service.js';
import { recordAudit } from './audit.service.js';
import { adjustOnHand } from './inventory.service.js';
import {
  completeWorkOrder,
  produceManufacturingOrder,
  startWorkOrder,
} from './manufacturing.service.js';
import { receivePurchaseOrder } from './purchase.service.js';
import { transcribeVoiceOrText } from './stt.service.js';

export const interpretCommandSchema = z.object({
  text: z.string().trim().max(2000).optional().default(''),
  audioBase64: z.string().max(4_500_000).optional().default(''),
  mimeType: z.string().trim().max(80).optional().default('audio/ogg'),
  channel: z.enum(ASSISTANT_CHANNELS).optional().default('simulator'),
  fromPhone: z.string().trim().max(30).optional().default(''),
  whatsappMessageId: z.string().trim().max(120).optional(),
  languageHint: z.enum(ASSISTANT_LANGUAGES).optional(),
  autoConfirm: z.boolean().optional().default(false),
});

export const confirmCommandSchema = z.object({
  confirm: z.boolean(),
  selectedCandidateId: z.string().trim().optional(),
});

const READ_ONLY_INTENTS = new Set(['QUERY_STOCK', 'QUERY_ORDER_STATUS']);

function localizeUnknownReply(lang = 'gu') {
  if (lang === 'en') {
    return "Sorry, I didn't understand that command. Try e.g. 'Complete cutting for SO-105 and used 2 extra Wooden Top' or 'Check stock for Wooden Top'.";
  }
  if (lang === 'hi') {
    return "माफ़ कीजिए, यह कमांड समझ नहीं आया। उदाहरण: 'SO-105 की कटिंग पूरी हुई, 2 सागवान ज़्यादा लगा' या 'सागवान का स्टॉक कितना है?'।";
  }
  return "માફ કરશો, આ મેસેજ સમજાયો નહીં. ઉદાહરણ તરીકે લખો: 'SO-105 નું કટિંગ પૂરું થયું, 2 સાગવાન વધારે વપરાઈ' અથવા 'સાગવાન કેટલું ખાલી પડ્યું છે?'.";
}

function localizeRejectedReply(lang = 'gu') {
  if (lang === 'en') return 'Cancelled. No changes were made to ERP.';
  if (lang === 'hi') return 'रद्द किया गया। ERP में कोई बदलाव नहीं हुआ।';
  return 'રદ કરવામાં આવ્યું છે. ERP માં કોઈ ફેરફાર થયો નથી.';
}

async function executeReadOnlyQuery(parsed, lang = 'gu') {
  const { intent, entities } = parsed;

  if (intent === 'QUERY_STOCK') {
    const prodIds = (entities.items || []).map((it) => it.productId);
    const products = await Product.find(
      prodIds.length ? { _id: { $in: prodIds }, isActive: true } : { isActive: true }
    )
      .select('reference name unit onHandQty reservedQty')
      .limit(5);

    if (!products.length) {
      return {
        reply:
          lang === 'en'
            ? 'No matching product found in catalog.'
            : lang === 'hi'
              ? 'कोई मिलता-जुलता प्रोडक्ट नहीं मिला।'
              : 'આ નામની કોઈ પ્રોડક્ટ મળી નથી.',
        linkedRecords: [],
        data: { products: [] },
      };
    }

    const lines = products.map((p) => {
      const free = Math.max(0, Number((p.onHandQty - p.reservedQty).toFixed(4)));
      if (lang === 'en') {
        return `${p.name} (${p.reference}): Free ${free} ${p.unit} (On Hand ${p.onHandQty}, Reserved ${p.reservedQty})`;
      }
      if (lang === 'hi') {
        return `${p.name}: खाली स्टॉक ${free} ${p.unit} (कुल ${p.onHandQty}, रिज़र्व ${p.reservedQty})`;
      }
      return `${p.name}: ખાલી (Free) સ્ટોક ${free} ${p.unit} (કુલ ${p.onHandQty}, રિઝર્વ ${p.reservedQty})`;
    });

    return {
      reply: lines.join('\n'),
      linkedRecords: products.map((p) => ({
        recordType: 'Product',
        recordId: p._id,
        recordCode: p.reference,
      })),
      data: {
        products: products.map((p) => ({
          _id: p._id,
          reference: p.reference,
          name: p.name,
          unit: p.unit,
          onHandQty: p.onHandQty,
          reservedQty: p.reservedQty,
          freeToUseQty: Math.max(0, Number((p.onHandQty - p.reservedQty).toFixed(4))),
        })),
      },
    };
  }

  // QUERY_ORDER_STATUS
  const linkedRecords = [];
  const summaryParts = [];
  let so = null;
  let mos = [];
  let po = null;

  if (entities.salesOrderId) {
    so = await SalesOrder.findById(entities.salesOrderId).select(
      'soNumber customerName status expectedDeliveryDate'
    );
    if (so) {
      linkedRecords.push({ recordType: 'SalesOrder', recordId: so._id, recordCode: so.soNumber });
      mos = await ManufacturingOrder.find({ linkedSalesOrder: so._id })
        .populate('finishedProduct', 'name')
        .select('moNumber status finishedProduct quantity workOrders');
    }
  } else if (entities.moId) {
    const mo = await ManufacturingOrder.findById(entities.moId)
      .populate('finishedProduct', 'name')
      .select('moNumber status finishedProduct quantity workOrders');
    if (mo) mos = [mo];
  } else if (entities.poId) {
    po = await PurchaseOrder.findById(entities.poId).select('poNumber vendorName status');
    if (po) {
      linkedRecords.push({ recordType: 'PurchaseOrder', recordId: po._id, recordCode: po.poNumber });
    }
  }

  if (so) {
    summaryParts.push(`${so.soNumber} (${so.customerName}): ${so.status}`);
  }
  for (const m of mos) {
    linkedRecords.push({ recordType: 'ManufacturingOrder', recordId: m._id, recordCode: m.moNumber });
    const doneCount = (m.workOrders || []).filter((w) => w.status === 'Done').length;
    const totalWo = (m.workOrders || []).length;
    summaryParts.push(
      `${m.moNumber} (${m.finishedProduct?.name || 'Item'} x${m.quantity}): ${m.status}${
        totalWo ? ` — Work Orders ${doneCount}/${totalWo} Done` : ''
      }`
    );
  }
  if (po) {
    summaryParts.push(`${po.poNumber}: ${po.status}`);
  }

  const reply = summaryParts.length
    ? summaryParts.join('\n')
    : lang === 'en'
      ? 'Could not find a matching Sales, Manufacturing, or Purchase Order.'
      : 'આ નંબરનો કોઈ ઓર્ડર મળ્યો નથી.';

  return {
    reply,
    linkedRecords,
    data: { so, manufacturingOrders: mos, po },
  };
}

async function applyExtraMaterialConsumption({ moId, items = [], commandCode, actor }) {
  if (!items.length) {
    throw new AppError('No extra material items specified to deduct', 400);
  }

  // Validate stock availability upfront for every item before mutating anything
  const productDocs = [];
  for (const item of items) {
    const product = await Product.findById(item.productId);
    if (!product || !product.isActive) {
      throw new AppError(`Product not found: ${item.productName}`, 404);
    }
    const freeStock = Number((product.onHandQty - product.reservedQty).toFixed(4));
    if (freeStock < item.qty) {
      throw new AppError(
        `Insufficient Free To Use stock for ${product.name} (${freeStock} free, tried extra ${item.qty})`,
        400
      );
    }
    productDocs.push({ product, qty: Number(item.qty) });
  }

  let mo = null;
  if (moId) {
    mo = await ManufacturingOrder.findById(moId);
    if (!mo) throw new AppError('Manufacturing Order not found', 404);
    if (['Done', 'Cancelled'].includes(mo.status)) {
      throw new AppError(`Cannot adjust consumption on "${mo.status}" Manufacturing Order`, 400);
    }
  }

  const linkedRecords = [];
  const updatedBalances = [];

  for (const { product, qty } of productDocs) {
    const adj = await adjustOnHand({
      productId: product._id,
      deltaQty: -qty,
      movementType: 'MANUAL_ADJUSTMENT',
      referenceType: mo ? 'ManufacturingOrder' : 'Product',
      referenceId: mo ? mo._id : product._id,
      referenceCode: mo ? mo.moNumber : product.reference,
      note: `Voice/WhatsApp extra consumption (${commandCode})`,
      actor,
    });

    if (adj?.ledger) {
      linkedRecords.push({
        recordType: 'StockLedger',
        recordId: adj.ledger._id,
        recordCode: adj.ledger.referenceCode,
      });
    }

    if (mo) {
      const existingComp = mo.components.find(
        (c) => c.product.toString() === product._id.toString()
      );
      if (existingComp) {
        const baseConsumed =
          existingComp.consumedQty > 0 ? existingComp.consumedQty : existingComp.toConsumeQty;
        existingComp.consumedQty = Number((baseConsumed + qty).toFixed(4));
      } else {
        mo.components.push({
          product: product._id,
          toConsumeQty: qty,
          reservedQty: 0,
          consumedQty: qty,
          unit: product.unit || 'Units',
        });
      }
    }

    await recordAudit({
      module: mo ? 'Manufacturing' : 'Product',
      recordType: mo ? 'ManufacturingOrder' : 'Product',
      recordId: mo ? mo._id : product._id,
      recordReference: mo ? mo.moNumber : product.reference,
      action: 'Update',
      fieldChanged: `Extra Material Usage: ${product.name}`,
      oldValue: `${product.onHandQty} On Hand`,
      newValue: `${adj.product.onHandQty} On Hand (-${qty} via ${commandCode})`,
      actor,
    });

    updatedBalances.push({
      name: product.name,
      qty,
      unit: product.unit,
      freeToUseQty: Math.max(
        0,
        Number((adj.product.onHandQty - adj.product.reservedQty).toFixed(4))
      ),
    });
  }

  if (mo) {
    await mo.save();
    linkedRecords.unshift({
      recordType: 'ManufacturingOrder',
      recordId: mo._id,
      recordCode: mo.moNumber,
    });
  }

  return { linkedRecords, updatedBalances, mo };
}

function formatExecutionReply({ intent, lang = 'gu', summaryData }) {
  const balText = (summaryData.updatedBalances || [])
    .map((b) => `${b.name}: -${b.qty} ${b.unit} (બાકી Free: ${b.freeToUseQty})`)
    .join(', ');

  if (lang === 'en') {
    switch (intent) {
      case 'START_WORK_ORDER':
        return `Done! Started '${summaryData.workOrderName}' on ${summaryData.moNumber} (Status: ${summaryData.moStatus}).`;
      case 'COMPLETE_WORK_ORDER':
        return `Done! Completed '${summaryData.workOrderName}' on ${summaryData.moNumber} (Status: ${summaryData.moStatus}).`;
      case 'EXTRA_MATERIAL_CONSUMPTION':
        return `Done! Recorded extra material consumption (${summaryData.updatedBalances
          .map((b) => `${b.name} -${b.qty} ${b.unit}, Free: ${b.freeToUseQty}`)
          .join(', ')}).`;
      case 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION':
        return `Done! '${summaryData.workOrderName}' on ${summaryData.moNumber} is Done (${summaryData.moStatus}), and stock adjusted: ${summaryData.updatedBalances
          .map((b) => `${b.name} -${b.qty} ${b.unit} (Free: ${b.freeToUseQty})`)
          .join(', ')}.`;
      case 'PRODUCE_MO':
        return `Done! ${summaryData.moNumber} completed and finished goods (${summaryData.finishedQty}) added to stock.`;
      case 'RECEIVE_PO':
        return `Done! Received goods on ${summaryData.poNumber} (Status: ${summaryData.poStatus}).`;
      default:
        return 'Done!';
    }
  }

  if (lang === 'hi') {
    switch (intent) {
      case 'START_WORK_ORDER':
        return `हो गया! ${summaryData.moNumber} में '${summaryData.workOrderName}' शुरू हो गया है।`;
      case 'COMPLETE_WORK_ORDER':
        return `हो गया! ${summaryData.moNumber} में '${summaryData.workOrderName}' Done हो गया है (स्टेटस: ${summaryData.moStatus})।`;
      case 'EXTRA_MATERIAL_CONSUMPTION':
        return `हो गया! अतिरिक्त खपत दर्ज हो गई: ${balText}`;
      case 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION':
        return `हो गया! ${summaryData.moNumber} में '${summaryData.workOrderName}' Done हो गया और स्टॉक से खपत कट गई: ${balText}`;
      case 'PRODUCE_MO':
        return `हो गया! ${summaryData.moNumber} पूरा हो गया और ${summaryData.finishedQty} तैयार यूनिट स्टॉक में जुड़ गए।`;
      case 'RECEIVE_PO':
        return `हो गया! ${summaryData.poNumber} का माल रिसीव हो गया (स्टेटस: ${summaryData.poStatus})।`;
      default:
        return 'हो गया!';
    }
  }

  // Gujarati ('gu')
  switch (intent) {
    case 'START_WORK_ORDER':
      return `થઈ ગયું! ${summaryData.moNumber} માં '${summaryData.workOrderName}' શરૂ (In-Progress) થઈ ગયું છે.`;
    case 'COMPLETE_WORK_ORDER':
      return `થઈ ગયું! ${summaryData.moNumber} માં '${summaryData.workOrderName}' પૂરું (Done) થઈ ગયું છે (સ્ટેટસ: ${summaryData.moStatus}).`;
    case 'EXTRA_MATERIAL_CONSUMPTION':
      return `થઈ ગયું! વધારાનો વપરાશ નોંધાઈ ગયો: ${balText}`;
    case 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION':
      return `થઈ ગયું! ${summaryData.moNumber} માં '${summaryData.workOrderName}' Done થઈ ગયું છે અને સ્ટોકમાંથી ઓછું થયું: ${balText}`;
    case 'PRODUCE_MO':
      return `થઈ ગયું! ${summaryData.moNumber} પૂરો થયો અને ${summaryData.finishedQty} તૈયાર યુનિટ સ્ટોકમાં ઉમેરાઈ ગયા.`;
    case 'RECEIVE_PO':
      return `થઈ ગયું! ${summaryData.poNumber} નો માલ Receive થઈ ગયો છે (સ્ટેટસ: ${summaryData.poStatus}).`;
    default:
      return 'થઈ ગયું!';
  }
}

/**
 * Step 1 of Voice/WhatsApp Assistant Pipeline:
 * Transcribe (if audio), ground against live ERP entities, check RBAC, and either
 * execute read-only queries or stage a 2-step confirmation plan in AiCommandLog.
 */
export async function interpretAssistantCommand(payload, actor = null, hooks = {}) {
  const {
    text = '',
    audioBase64 = '',
    mimeType = 'audio/ogg',
    channel = 'simulator',
    fromPhone = '',
    whatsappMessageId,
    languageHint,
    autoConfirm = false,
  } = payload;

  if (whatsappMessageId) {
    const existing = await AiCommandLog.findOne({ whatsappMessageId }).populate(
      'user',
      'loginId name position whatsappNumber preferredLanguage'
    );
    if (existing) {
      return {
        duplicate: true,
        log: existing,
        requiresConfirmation: existing.confirmationState === 'PendingConfirmation',
        executed: existing.confirmationState === 'Executed',
        reply: existing.botReplyText,
      };
    }
  }

  let worker = actor;
  if (fromPhone) {
    const normalizedIncoming = normalizeWhatsAppPhone(fromPhone);
    if (!actor || actor.roleType === ROLE_TYPES.SYSTEM_ADMIN) {
      worker = await resolveWorkerByPhone(fromPhone);
    } else if (
      normalizedIncoming &&
      normalizeWhatsAppPhone(actor.whatsappNumber || actor.mobileNumber) !== normalizedIncoming
    ) {
      throw new AppError('Cannot impersonate another worker phone number', 403);
    }
  }

  if (!worker) {
    throw new AppError('Worker authentication required', 401);
  }
  if (!worker.isActive || worker.voiceAssistantEnabled === false) {
    throw new AppError('Voice/WhatsApp Assistant is disabled for this user', 403);
  }

  const effectiveLangHint = languageHint || worker.preferredLanguage || 'gu';
  const baseCatalog = await resolveErpEntitiesByText('');
  const vocabularyHints = [
    ...(baseCatalog.catalogSummary?.products || []).flatMap((p) => [p.name, ...(p.aliases || [])]),
    ...(baseCatalog.catalogSummary?.workCenters || []).flatMap((w) => [w.name, ...(w.aliases || [])]),
  ];

  const sttResult = await transcribeVoiceOrText({
    text,
    audioBase64,
    mimeType,
    languageHint: effectiveLangHint,
    vocabularyHints,
    sttProvider: hooks.sttProvider || null,
  });

  const { parsed } = await parseWorkerIntent({
    rawText: sttResult.transcript,
    languageHint: sttResult.detectedLanguage || effectiveLangHint,
    intentProvider: hooks.intentProvider || null,
  });

  const permCheck = checkUserPermissionForIntent(worker, parsed.intent);
  if (!permCheck.allowed) {
    const deniedReply =
      parsed.detectedLanguage === 'en'
        ? `Access denied: you lack permission (${permCheck.missingPermissions.join(', ')}) for ${parsed.intent}.`
        : `પરવાનગી નથી (${worker.position}): આ કામ માટે જરૂરી અધિકાર (${permCheck.missingPermissions.join(', ')}) નથી.`;

    await createCommandLog({
      whatsappMessageId,
      channel,
      fromPhone: fromPhone || worker.whatsappNumber || worker.mobileNumber,
      user: worker._id,
      rawText: sttResult.transcript,
      audioMeta: {
        mimeType: audioBase64 ? mimeType : '',
        transcriptSource: sttResult.transcriptSource,
      },
      detectedLanguage: parsed.detectedLanguage,
      parsedIntent: parsed.intent,
      confidence: parsed.confidence,
      resolvedEntities: parsed.entities,
      confirmationState: 'Failed',
      errorMessage: `Missing permissions: ${permCheck.missingPermissions.join(', ')}`,
      botReplyText: deniedReply,
    });

    throw new AppError(
      `Permission denied for ${parsed.intent} (requires: ${permCheck.missingPermissions.join(', ')})`,
      403
    );
  }

  if (parsed.intent === 'UNKNOWN') {
    const reply = localizeUnknownReply(parsed.detectedLanguage);
    const { log } = await createCommandLog({
      whatsappMessageId,
      channel,
      fromPhone: fromPhone || worker.whatsappNumber || worker.mobileNumber,
      user: worker._id,
      rawText: sttResult.transcript,
      audioMeta: {
        mimeType: audioBase64 ? mimeType : '',
        transcriptSource: sttResult.transcriptSource,
      },
      detectedLanguage: parsed.detectedLanguage,
      parsedIntent: 'UNKNOWN',
      confidence: parsed.confidence,
      resolvedEntities: parsed.entities,
      confirmationState: 'Failed',
      errorMessage: 'Intent could not be recognized',
      botReplyText: reply,
    });
    return {
      duplicate: false,
      log,
      executed: false,
      requiresConfirmation: false,
      reply,
    };
  }

  if (parsed.ambiguities?.length > 0) {
    const reply = parsed.ambiguities[0].message;
    const { log } = await createCommandLog({
      whatsappMessageId,
      channel,
      fromPhone: fromPhone || worker.whatsappNumber || worker.mobileNumber,
      user: worker._id,
      rawText: sttResult.transcript,
      audioMeta: {
        mimeType: audioBase64 ? mimeType : '',
        transcriptSource: sttResult.transcriptSource,
      },
      detectedLanguage: parsed.detectedLanguage,
      parsedIntent: parsed.intent,
      confidence: parsed.confidence,
      resolvedEntities: parsed.entities,
      pendingPayload: {
        intent: parsed.intent,
        entities: parsed.entities,
        ambiguities: parsed.ambiguities,
      },
      confirmationState: 'NeedsDisambiguation',
      expiresAt: new Date(Date.now() + env.ASSISTANT_CONFIRM_TTL_MINUTES * 60_000),
      botReplyText: reply,
    });

    return {
      duplicate: false,
      log,
      executed: false,
      requiresConfirmation: true,
      needsDisambiguation: true,
      ambiguities: parsed.ambiguities,
      reply,
    };
  }

  // Auto-execute safe read-only queries when enabled
  if (READ_ONLY_INTENTS.has(parsed.intent) && env.ASSISTANT_AUTO_EXECUTE_READS) {
    const queryRes = await executeReadOnlyQuery(parsed, parsed.detectedLanguage);
    const { log } = await createCommandLog({
      whatsappMessageId,
      channel,
      fromPhone: fromPhone || worker.whatsappNumber || worker.mobileNumber,
      user: worker._id,
      rawText: sttResult.transcript,
      audioMeta: {
        mimeType: audioBase64 ? mimeType : '',
        transcriptSource: sttResult.transcriptSource,
      },
      detectedLanguage: parsed.detectedLanguage,
      parsedIntent: parsed.intent,
      confidence: parsed.confidence,
      resolvedEntities: parsed.entities,
      confirmationState: 'Executed',
      linkedRecords: queryRes.linkedRecords,
      executedAt: new Date(),
      botReplyText: queryRes.reply,
    });

    return {
      duplicate: false,
      log,
      executed: true,
      requiresConfirmation: false,
      data: queryRes.data,
      reply: queryRes.reply,
    };
  }

  const { log } = await createCommandLog({
    whatsappMessageId,
    channel,
    fromPhone: fromPhone || worker.whatsappNumber || worker.mobileNumber,
    user: worker._id,
    rawText: sttResult.transcript,
    audioMeta: {
      mimeType: audioBase64 ? mimeType : '',
      transcriptSource: sttResult.transcriptSource,
    },
    detectedLanguage: parsed.detectedLanguage,
    parsedIntent: parsed.intent,
    confidence: parsed.confidence,
    resolvedEntities: parsed.entities,
    pendingPayload: {
      intent: parsed.intent,
      entities: parsed.entities,
    },
    confirmationState: 'PendingConfirmation',
    expiresAt: new Date(Date.now() + env.ASSISTANT_CONFIRM_TTL_MINUTES * 60_000),
    botReplyText: parsed.previewText,
  });

  if (autoConfirm) {
    return confirmAssistantCommand(log._id, { confirm: true }, worker);
  }

  return {
    duplicate: false,
    log,
    executed: false,
    requiresConfirmation: true,
    reply: parsed.previewText,
  };
}

/**
 * Step 2 of Voice/WhatsApp Assistant Pipeline:
 * Confirm (or cancel/disambiguate) a staged AiCommandLog and execute it atomically via ERP services.
 */
export async function confirmAssistantCommand(logId, { confirm, selectedCandidateId }, actor = null) {
  const log = await AiCommandLog.findById(logId);
  if (!log) {
    throw new AppError('Assistant command log not found', 404);
  }

  const worker = log.user ? await User.findById(log.user) : actor;
  if (!worker) {
    throw new AppError('Associated worker account not found', 404);
  }

  if (
    actor &&
    actor.roleType !== ROLE_TYPES.SYSTEM_ADMIN &&
    actor._id.toString() !== worker._id.toString()
  ) {
    throw new AppError('You can only confirm or cancel your own assistant commands', 403);
  }

  if (!['PendingConfirmation', 'NeedsDisambiguation'].includes(log.confirmationState)) {
    throw new AppError(
      `Command ${log.commandCode} is already in "${log.confirmationState}" state`,
      400
    );
  }

  if (log.expiresAt && Date.now() > new Date(log.expiresAt).getTime()) {
    log.confirmationState = 'Expired';
    await log.save();
    throw new AppError('Confirmation window expired; please re-send your command', 400);
  }

  const lang = log.detectedLanguage || worker.preferredLanguage || 'gu';

  if (!confirm) {
    log.confirmationState = 'Rejected';
    log.botReplyText = localizeRejectedReply(lang);
    await log.save();
    return {
      log,
      executed: false,
      reply: log.botReplyText,
    };
  }

  // Handle disambiguation selection (e.g., worker picked option #1 MO or WO)
  const pending = log.pendingPayload || { intent: log.parsedIntent, entities: log.resolvedEntities || {} };
  const entities = { ...(pending.entities || {}) };

  if (log.confirmationState === 'NeedsDisambiguation') {
    const firstAmb = pending.ambiguities?.[0];
    if (!firstAmb?.candidates?.length) {
      throw new AppError('This command requires clearer order details before execution', 400);
    }
    const chosen =
      firstAmb.candidates.find((c) => c.id === selectedCandidateId) ||
      (!selectedCandidateId ? null : firstAmb.candidates[Number(selectedCandidateId) - 1]);

    if (!chosen) {
      throw new AppError('Please select a valid candidate option from the disambiguation list', 400);
    }

    if (chosen.meta?.moId) {
      const moDoc = await ManufacturingOrder.findById(chosen.meta.moId).populate(
        'workOrders.workCenter',
        'code name aliases'
      );
      if (moDoc) {
        entities.moId = moDoc._id.toString();
        entities.moNumber = moDoc.moNumber;

        if (
          !entities.workOrderId &&
          [
            'START_WORK_ORDER',
            'COMPLETE_WORK_ORDER',
            'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION',
          ].includes(pending.intent || log.parsedIntent)
        ) {
          const woMatch = matchWorkOrderOnMo(moDoc, (log.rawText || '').toLowerCase());
          if (woMatch?.workOrder) {
            entities.workOrderId = woMatch.workOrder._id.toString();
            entities.workOrderName = woMatch.workOrder.operationName;
          } else {
            const pendingWos = (moDoc.workOrders || []).filter((w) => w.status !== 'Done');
            if (pendingWos.length === 1) {
              entities.workOrderId = pendingWos[0]._id.toString();
              entities.workOrderName = pendingWos[0].operationName;
            } else if (pendingWos.length > 1) {
              const ambMsg =
                lang === 'en'
                  ? `Which work order on ${moDoc.moNumber} did you mean?`
                  : `${moDoc.moNumber} ના કયા Work Order ની વાત છે?\n` +
                    pendingWos.map((w, i) => `${i + 1}) ${w.operationName} (${w.status})`).join('\n');
              const ambiguities = [
                {
                  type: 'MULTIPLE_WOS',
                  message: ambMsg,
                  candidates: pendingWos.map((w) => ({
                    id: w._id.toString(),
                    label: `${w.operationName} (${w.status})`,
                    meta: { moId: moDoc._id.toString(), workOrderId: w._id.toString() },
                  })),
                },
              ];
              log.resolvedEntities = entities;
              log.pendingPayload = { intent: pending.intent || log.parsedIntent, entities, ambiguities };
              log.botReplyText = ambMsg;
              await log.save();
              return {
                log,
                executed: false,
                requiresConfirmation: true,
                needsDisambiguation: true,
                ambiguities,
                reply: ambMsg,
              };
            }
          }
        }
      }
    }
    if (chosen.meta?.workOrderId) {
      entities.workOrderId = chosen.meta.workOrderId;
      entities.workOrderName = chosen.label || entities.workOrderName;
    }

    log.resolvedEntities = entities;
    log.pendingPayload = { intent: pending.intent, entities };
    if (!log.botReplyText) {
      log.botReplyText = formatAssistantPreview({ intent: pending.intent, entities }, lang);
    }
  }

  const intent = pending.intent || log.parsedIntent;
  assertWorkerPermissionForIntent(worker, intent);

  try {
    let linkedRecords = [];
    const summaryData = { updatedBalances: [] };

    if (intent === 'START_WORK_ORDER') {
      if (!entities.moId || !entities.workOrderId) {
        throw new AppError('Manufacturing Order and Work Order are required to start operation', 400);
      }
      const mo = await startWorkOrder(entities.moId, entities.workOrderId, worker);
      const wo = mo.workOrders.find((w) => w._id.toString() === entities.workOrderId.toString());
      summaryData.moNumber = mo.moNumber;
      summaryData.moStatus = mo.status;
      summaryData.workOrderName = wo?.operationName || entities.workOrderName || 'Work Order';
      linkedRecords.push({ recordType: 'ManufacturingOrder', recordId: mo._id, recordCode: mo.moNumber });
    } else if (intent === 'COMPLETE_WORK_ORDER') {
      if (!entities.moId || !entities.workOrderId) {
        throw new AppError('Manufacturing Order and Work Order are required to complete operation', 400);
      }
      const mo = await completeWorkOrder(
        entities.moId,
        entities.workOrderId,
        entities.realDurationMinutes != null ? { realDurationMinutes: entities.realDurationMinutes } : {},
        worker
      );
      const wo = mo.workOrders.find((w) => w._id.toString() === entities.workOrderId.toString());
      summaryData.moNumber = mo.moNumber;
      summaryData.moStatus = mo.status;
      summaryData.workOrderName = wo?.operationName || entities.workOrderName || 'Work Order';
      linkedRecords.push({ recordType: 'ManufacturingOrder', recordId: mo._id, recordCode: mo.moNumber });
    } else if (intent === 'EXTRA_MATERIAL_CONSUMPTION') {
      const matRes = await applyExtraMaterialConsumption({
        moId: entities.moId,
        items: entities.items || [],
        commandCode: log.commandCode,
        actor: worker,
      });
      linkedRecords = matRes.linkedRecords;
      summaryData.updatedBalances = matRes.updatedBalances;
    } else if (intent === 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION') {
      if (!entities.moId || !entities.workOrderId) {
        throw new AppError('Manufacturing Order and Work Order are required', 400);
      }
      const matRes = await applyExtraMaterialConsumption({
        moId: entities.moId,
        items: entities.items || [],
        commandCode: log.commandCode,
        actor: worker,
      });
      const mo = await completeWorkOrder(
        entities.moId,
        entities.workOrderId,
        entities.realDurationMinutes != null ? { realDurationMinutes: entities.realDurationMinutes } : {},
        worker
      );
      const wo = mo.workOrders.find((w) => w._id.toString() === entities.workOrderId.toString());
      summaryData.moNumber = mo.moNumber;
      summaryData.moStatus = mo.status;
      summaryData.workOrderName = wo?.operationName || entities.workOrderName || 'Work Order';
      summaryData.updatedBalances = matRes.updatedBalances;
      linkedRecords = matRes.linkedRecords;
    } else if (intent === 'PRODUCE_MO') {
      if (!entities.moId) {
        throw new AppError('Manufacturing Order is required to complete production', 400);
      }
      const mo = await produceManufacturingOrder(
        entities.moId,
        entities.finishedQuantity ? { finishedQuantity: entities.finishedQuantity } : {},
        worker
      );
      summaryData.moNumber = mo.moNumber;
      summaryData.finishedQty = mo.finishedQuantity;
      linkedRecords.push({ recordType: 'ManufacturingOrder', recordId: mo._id, recordCode: mo.moNumber });
    } else if (intent === 'RECEIVE_PO') {
      if (!entities.poId) {
        throw new AppError('Purchase Order is required to receive goods', 400);
      }
      const receivePayload =
        entities.items?.length > 0
          ? {
              items: entities.items.map((it) => ({
                product: it.productId,
                receiveQty: it.qty,
              })),
            }
          : { receiveAllRemaining: true };

      const po = await receivePurchaseOrder(entities.poId, receivePayload, worker);
      summaryData.poNumber = po.poNumber;
      summaryData.poStatus = po.status;
      linkedRecords.push({ recordType: 'PurchaseOrder', recordId: po._id, recordCode: po.poNumber });
    } else if (READ_ONLY_INTENTS.has(intent)) {
      const queryRes = await executeReadOnlyQuery({ intent, entities }, lang);
      log.confirmationState = 'Executed';
      log.executedAt = new Date();
      log.linkedRecords = queryRes.linkedRecords;
      log.botReplyText = queryRes.reply;
      await log.save();
      return { log, executed: true, data: queryRes.data, reply: queryRes.reply };
    } else {
      throw new AppError(`Unsupported intent for confirmation: ${intent}`, 400);
    }

    const reply = formatExecutionReply({ intent, lang, summaryData });
    log.confirmationState = 'Executed';
    log.executedAt = new Date();
    log.linkedRecords = linkedRecords;
    log.botReplyText = reply;
    await log.save();

    return {
      log,
      executed: true,
      reply,
    };
  } catch (err) {
    log.confirmationState = 'Failed';
    log.errorMessage = err.message || 'Execution failed';
    await log.save();
    throw err;
  }
}
