import { z } from 'zod';
import { env } from '../config/env.js';
import { ASSISTANT_INTENTS } from '../models/AiCommandLog.js';
import { resolveErpEntitiesByText } from './assistantContext.service.js';
import { detectLanguageFromText } from './stt.service.js';

let customIntentProvider = null;

/**
 * Override the LLM intent parser (used by Vitest or custom LLM routing).
 */
export function setIntentParserProvider(providerFn) {
  customIntentProvider = typeof providerFn === 'function' ? providerFn : null;
}

export const parsedEntityItemSchema = z.object({
  productId: z.string(),
  productName: z.string(),
  qty: z.coerce.number().positive(),
  unit: z.string().optional().default('Units'),
});

export const parsedAmbiguitySchema = z.object({
  type: z.enum([
    'MULTIPLE_MOS',
    'MULTIPLE_WOS',
    'MISSING_ORDER',
    'MISSING_PRODUCT',
    'MISSING_QTY',
    'UNRECOGNIZED',
  ]),
  message: z.string(),
  candidates: z
    .array(
      z.object({
        id: z.string(),
        label: z.string(),
        meta: z.record(z.any()).optional(),
      })
    )
    .optional()
    .default([]),
});

export const parsedIntentSchema = z.object({
  intent: z.enum(ASSISTANT_INTENTS),
  confidence: z.coerce.number().min(0).max(1),
  detectedLanguage: z.enum(['gu', 'hi', 'en']),
  entities: z.object({
    salesOrderId: z.string().nullable().optional().default(null),
    salesOrderCode: z.string().nullable().optional().default(null),
    moId: z.string().nullable().optional().default(null),
    moNumber: z.string().nullable().optional().default(null),
    workOrderId: z.string().nullable().optional().default(null),
    workOrderName: z.string().nullable().optional().default(null),
    poId: z.string().nullable().optional().default(null),
    poNumber: z.string().nullable().optional().default(null),
    items: z.array(parsedEntityItemSchema).optional().default([]),
    finishedQuantity: z.coerce.number().positive().nullable().optional().default(null),
    realDurationMinutes: z.coerce.number().min(0).nullable().optional().default(null),
  }),
  ambiguities: z.array(parsedAmbiguitySchema).optional().default([]),
  previewText: z.string().optional().default(''),
});

const GUJARATI_DIGITS = '૦૧૨૩૪૫૬૭૮૯';
const DEVANAGARI_DIGITS = '०१२३४५६७८९';

/**
 * Convert Gujarati / Devanagari numerals into ASCII digits for numeric quantity extraction.
 */
export function normalizeIndicDigits(text = '') {
  return String(text)
    .replace(/[૦-૯]/g, (ch) => String(GUJARATI_DIGITS.indexOf(ch)))
    .replace(/[०-९]/g, (ch) => String(DEVANAGARI_DIGITS.indexOf(ch)));
}

function stripOrderCodes(normalizedText) {
  return normalizedText.replace(/\b(SO|MO|PO)[\s#-]*0*\d+\b/gi, ' ');
}

function extractNumbersNearMatches(normalizedText, matchedProducts = []) {
  const withoutOrderCodes = stripOrderCodes(normalizedText);
  const allNumbers = [...withoutOrderCodes.matchAll(/\b(\d+(?:\.\d+)?)\b/g)].map((m) => ({
    value: Number(m[1]),
    index: m.index,
  }));

  if (!matchedProducts.length) return [];

  return matchedProducts.map((prod, idx) => {
    const term = (prod.matchedTerm || prod.name || '').toLowerCase();
    const termIdx = withoutOrderCodes.toLowerCase().indexOf(term);
    let chosenQty = null;

    if (termIdx >= 0 && allNumbers.length > 0) {
      let bestDist = Infinity;
      for (const num of allNumbers) {
        const dist = Math.abs(num.index - termIdx);
        if (dist < bestDist) {
          bestDist = dist;
          chosenQty = num.value;
        }
      }
    } else if (allNumbers[idx]) {
      chosenQty = allNumbers[idx].value;
    }

    return {
      productId: prod._id.toString(),
      productName: prod.name,
      unit: prod.unit || 'Units',
      qty: chosenQty,
    };
  });
}

export function matchWorkOrderOnMo(mo, lowerText, matchedWorkCenters = []) {
  if (!mo || !Array.isArray(mo.workOrders) || mo.workOrders.length === 0) {
    return null;
  }

  const wcMatchIds = new Set(matchedWorkCenters.map((wc) => wc._id.toString()));

  // First try exact operationName or WorkCenter alias match
  const candidates = mo.workOrders.filter((wo) => {
    const opName = (wo.operationName || '').toLowerCase();
    const wcId = wo.workCenter?._id?.toString() || wo.workCenter?.toString();
    const wcAliases = wo.workCenter?.aliases || [];
    const opMatches = opName && lowerText.includes(opName);
    const wcAliasMatches = wcAliases.some((a) => lowerText.includes(String(a).toLowerCase()));
    return opMatches || wcAliasMatches || (wcId && wcMatchIds.has(wcId));
  });

  if (candidates.length === 1) return { workOrder: candidates[0], multiple: [] };
  if (candidates.length > 1) return { workOrder: null, multiple: candidates };

  // Fallback Gujarati/Hindi common operation hints
  const opHints = [
    { regex: /(કટિંગ|cutting|જડતર|એસેમ્બલી|assembly|jod)/i, targets: ['assembly', 'cutting'] },
    { regex: /(પોલિશ|polish|પેઇન્ટ|paint|રંગ)/i, targets: ['paint', 'polish'] },
    { regex: /(પેકિંગ|pack|ડિસ્પેચ|dispatch)/i, targets: ['pack', 'dispatch'] },
  ];

  for (const hint of opHints) {
    if (hint.regex.test(lowerText)) {
      const found = mo.workOrders.find((wo) =>
        hint.targets.some((t) => (wo.operationName || '').toLowerCase().includes(t))
      );
      if (found) return { workOrder: found, multiple: [] };
    }
  }

  return null;
}

/**
 * Build a localized (Gujarati/Hindi/English) preview & confirmation prompt for parsed intents.
 */
export function formatAssistantPreview(parsed, lang = 'gu') {
  if (parsed.ambiguities?.length > 0) {
    return parsed.ambiguities[0].message;
  }

  const e = parsed.entities;
  const refLabel = [e.salesOrderCode, e.moNumber, e.poNumber].filter(Boolean).join(' / ');
  const itemSummary = (e.items || [])
    .map((it) => `${it.productName}: ${it.qty} ${it.unit}`)
    .join(', ');

  if (lang === 'en') {
    const confirmFooter = "\nReply 'YES' (1) to confirm or 'NO' (2) to cancel.";
    switch (parsed.intent) {
      case 'START_WORK_ORDER':
        return `Confirm (${refLabel}): Start '${e.workOrderName}' work order.${confirmFooter}`;
      case 'COMPLETE_WORK_ORDER':
        return `Confirm (${refLabel}): Mark '${e.workOrderName}' work order as Done.${confirmFooter}`;
      case 'EXTRA_MATERIAL_CONSUMPTION':
        return `Confirm (${refLabel || 'Inventory'}): Record extra consumption (${itemSummary}).${confirmFooter}`;
      case 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION':
        return `Confirm (${refLabel}):\n• '${e.workOrderName}' -> Done\n• Extra material consumed: ${itemSummary}${confirmFooter}`;
      case 'PRODUCE_MO':
        return `Confirm (${e.moNumber || refLabel}): Complete Manufacturing Order & produce ${e.finishedQuantity || 'remaining'} units.${confirmFooter}`;
      case 'RECEIVE_PO':
        return `Confirm (${e.poNumber}): Receive goods${itemSummary ? ` (${itemSummary})` : ' (all remaining items)'}.${confirmFooter}`;
      default:
        return '';
    }
  }

  if (lang === 'hi') {
    const confirmFooter = "\nकन्फर्म करने के लिए 'हाँ' (1) लिखें या रद्द करने के लिए 'ना' (2) लिखें।";
    switch (parsed.intent) {
      case 'START_WORK_ORDER':
        return `जाँचें और कन्फर्म करें (${refLabel}):\n• '${e.workOrderName}' वर्क ऑर्डर शुरू होगा${confirmFooter}`;
      case 'COMPLETE_WORK_ORDER':
        return `जाँचें और कन्फर्म करें (${refLabel}):\n• '${e.workOrderName}' वर्क ऑर्डर Done होगा${confirmFooter}`;
      case 'EXTRA_MATERIAL_CONSUMPTION':
        return `जाँचें और कन्फर्म करें (${refLabel || 'स्टॉक'}):\n• अतिरिक्त खपत दर्ज होगी: ${itemSummary}${confirmFooter}`;
      case 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION':
        return `जाँचें और कन्फर्म करें (${refLabel}):\n• '${e.workOrderName}' वर्क ऑर्डर -> Done\n• अतिरिक्त खपत: ${itemSummary} (स्टॉक कम होगा)${confirmFooter}`;
      case 'PRODUCE_MO':
        return `जाँचें और कन्फर्म करें (${e.moNumber || refLabel}):\n• उत्पादन पूरा होगा (${e.finishedQuantity || 'तय'} यूनिट)${confirmFooter}`;
      case 'RECEIVE_PO':
        return `जाँचें और कन्फर्म करें (${e.poNumber}):\n• माल रिसीव होगा${itemSummary ? ` (${itemSummary})` : ' (पूरा बाकी माल)'}${confirmFooter}`;
      default:
        return '';
    }
  }

  // Default Gujarati ('gu')
  const confirmFooter = "\nકન્ફર્મ કરવા 'હા' (1) લખો, રદ કરવા 'ના' (2) લખો.";
  switch (parsed.intent) {
    case 'START_WORK_ORDER':
      return `તપાસો અને કન્ફર્મ કરો (${refLabel}):\n• '${e.workOrderName}' Work Order -> In-Progress (શરૂ) થશે${confirmFooter}`;
    case 'COMPLETE_WORK_ORDER':
      return `તપાસો અને કન્ફર્મ કરો (${refLabel}):\n• '${e.workOrderName}' Work Order -> Done (પૂરું) થશે${confirmFooter}`;
    case 'EXTRA_MATERIAL_CONSUMPTION':
      return `તપાસો અને કન્ફર્મ કરો (${refLabel || 'Stock'}):\n• વધારાનો વપરાશ નોંધાશે: ${itemSummary} (Stock માંથી ઓછું થશે)${confirmFooter}`;
    case 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION':
      return `તપાસો અને કન્ફર્મ કરો (${refLabel}):\n• '${e.workOrderName}' Work Order -> Done\n• વધારાનો વપરાશ: ${itemSummary} (Stock માંથી ઓછું થશે)${confirmFooter}`;
    case 'PRODUCE_MO':
      return `તપાસો અને કન્ફર્મ કરો (${e.moNumber || refLabel}):\n• Manufacturing Order પૂરો થશે અને તૈયાર માલ (${e.finishedQuantity || 'નક્કી મુજબ'} units) સ્ટોકમાં ઉમેરાશે${confirmFooter}`;
    case 'RECEIVE_PO':
      return `તપાસો અને કન્ફર્મ કરો (${e.poNumber}):\n• Purchase Order નો માલ Receive થશે${itemSummary ? ` (${itemSummary})` : ' (બાકી બધો માલ)'}${confirmFooter}`;
    default:
      return '';
  }
}

/**
 * Deterministic multilingual heuristic parser grounded against live MongoDB ERP context.
 */
export function parseWithDeterministicRules(rawText, context, langHint = 'gu') {
  const normalizedText = normalizeIndicDigits(rawText).trim();
  const lower = normalizedText.toLowerCase();
  const lang = detectLanguageFromText(normalizedText, langHint);

  const hasStartCue = /(ચાલુ|શરૂ|start|begin|shuru|chalu)/i.test(normalizedText);
  const hasCompleteCue = /(પૂરું|પૂરી|પૂરા|થઈ ગયું|થયું|પતી|done|complete|finished|finish|khatam)/i.test(
    normalizedText
  );
  const hasExtraMaterialCue = /(વધારે|વધુ|એક્સ્ટ્રા|બગાડ|વપરાઈ|વપરાયું|વપરાયો|extra|scrap|wastage|consumed|more used|jyada|kharch)/i.test(
    normalizedText
  );
  const hasReceiveCue = /(આવી ગય|મળી ગય|મળ્યા|ઉતરી|રિસીવ|receive|received|arrived|aa gay|mila)/i.test(
    normalizedText
  );
  const hasProduceCue = /(તૈયાર|બની ગય|બનાવી|produce|production complete|taiyar|ban gay)/i.test(
    normalizedText
  );
  const hasStockQueryCue = /(કેટલું|કેટલા|સ્ટોક|ખાલી|પડ્યું|બાકી|available|stock|free|kitna|kitni|how much|balance)/i.test(
    normalizedText
  );
  const hasStatusQueryCue = /(ક્યાં|કયા સ્ટેજ|સ્ટેટસ|સ્થિતિ|ક્યારે|status|where|stage|progress|kahan)/i.test(
    normalizedText
  );

  // Resolve SalesOrder / ManufacturingOrder / PurchaseOrder
  const matchedSo = context.extractedReferences?.SO?.length
    ? context.salesOrders?.[0] || null
    : null;
  const matchedPo = context.extractedReferences?.PO?.length
    ? context.purchaseOrders?.[0] || null
    : null;

  let candidateMos = [];
  if (context.extractedReferences?.MO?.length) {
    candidateMos = context.manufacturingOrders || [];
  } else if (matchedSo) {
    candidateMos = (context.manufacturingOrders || []).filter(
      (m) => m.linkedSalesOrder?._id?.toString() === matchedSo._id.toString()
    );
  }

  // Narrow active MOs first
  const activeMos = candidateMos.filter((m) =>
    ['Confirmed', 'In-Progress', 'To Close'].includes(m.status)
  );
  if (activeMos.length > 0) {
    candidateMos = activeMos;
  }

  // If multiple MOs share the SalesOrder, narrow by finishedProduct alias/name if mentioned
  if (candidateMos.length > 1) {
    const narrowed = candidateMos.filter((m) => {
      const fp = m.finishedProduct;
      if (!fp) return false;
      const fpTerms = [fp.name, fp.reference, ...(fp.aliases || [])].filter(Boolean);
      return fpTerms.some((t) => lower.includes(String(t).toLowerCase()));
    });
    if (narrowed.length > 0) {
      candidateMos = narrowed;
    }
  }

  const matchedMo = candidateMos.length === 1 ? candidateMos[0] : null;
  const productQuantities = extractNumbersNearMatches(normalizedText, context.matchedProducts);

  // Exclude the finished product itself from extra-consumed raw materials if a raw material also matched
  const moFinishedProdId = matchedMo?.finishedProduct?._id?.toString();
  const nonFinishedItems = productQuantities.filter((it) => it.productId !== moFinishedProdId);
  const effectiveMaterialItems = (nonFinishedItems.length ? nonFinishedItems : productQuantities).filter(
    (it) => typeof it.qty === 'number' && it.qty > 0
  );

  let intent = 'UNKNOWN';
  let confidence = 0.4;
  const ambiguities = [];

  if (matchedPo && hasReceiveCue) {
    intent = 'RECEIVE_PO';
    confidence = 0.92;
  } else if (hasStatusQueryCue && (matchedSo || matchedMo || matchedPo)) {
    intent = 'QUERY_ORDER_STATUS';
    confidence = 0.91;
  } else if (hasStockQueryCue && context.matchedProducts?.length > 0 && !hasCompleteCue && !hasReceiveCue && !hasExtraMaterialCue) {
    intent = 'QUERY_STOCK';
    confidence = 0.9;
  } else if (hasCompleteCue && hasExtraMaterialCue) {
    intent = 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION';
    confidence = 0.93;
  } else if (hasExtraMaterialCue && effectiveMaterialItems.length > 0 && !hasStartCue) {
    intent = 'EXTRA_MATERIAL_CONSUMPTION';
    confidence = 0.89;
  } else if (hasCompleteCue) {
    intent = 'COMPLETE_WORK_ORDER';
    confidence = 0.9;
  } else if (hasStartCue) {
    intent = 'START_WORK_ORDER';
    confidence = 0.89;
  } else if (hasProduceCue && (matchedMo || matchedSo)) {
    intent = 'PRODUCE_MO';
    confidence = 0.88;
  } else if (hasReceiveCue && !matchedPo) {
    intent = 'RECEIVE_PO';
    confidence = 0.65;
  }

  // Work Order matching when an MO is resolved
  let resolvedWo = null;
  if (
    matchedMo &&
    ['START_WORK_ORDER', 'COMPLETE_WORK_ORDER', 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION'].includes(
      intent
    )
  ) {
    const woMatch = matchWorkOrderOnMo(matchedMo, lower, context.matchedWorkCenters);
    if (woMatch?.workOrder) {
      resolvedWo = woMatch.workOrder;
    } else if (woMatch?.multiple?.length > 1) {
      ambiguities.push({
        type: 'MULTIPLE_WOS',
        message:
          lang === 'en'
            ? `Multiple operations matched on ${matchedMo.moNumber}. Please choose one.`
            : `${matchedMo.moNumber} માં એક કરતાં વધુ Work Orders મળ્યા છે, કયું પસંદ કરવું?`,
        candidates: woMatch.multiple.map((w) => ({
          id: w._id.toString(),
          label: `${w.operationName} (${w.status})`,
          meta: { moId: matchedMo._id.toString(), workOrderId: w._id.toString() },
        })),
      });
    } else {
      // Fall back to the first non-Done work order if unambiguous
      const pendingWos = (matchedMo.workOrders || []).filter((w) => w.status !== 'Done');
      if (pendingWos.length === 1) {
        resolvedWo = pendingWos[0];
      } else if (pendingWos.length > 1) {
        ambiguities.push({
          type: 'MULTIPLE_WOS',
          message:
            lang === 'en'
              ? `Which work order on ${matchedMo.moNumber} did you mean?`
              : `${matchedMo.moNumber} ના કયા Work Order ની વાત છે?\n` +
                pendingWos.map((w, i) => `${i + 1}) ${w.operationName} (${w.status})`).join('\n'),
          candidates: pendingWos.map((w) => ({
            id: w._id.toString(),
            label: `${w.operationName} (${w.status})`,
            meta: { moId: matchedMo._id.toString(), workOrderId: w._id.toString() },
          })),
        });
      }
    }
  }

  // Disambiguation checks
  if (
    candidateMos.length > 1 &&
    [
      'START_WORK_ORDER',
      'COMPLETE_WORK_ORDER',
      'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION',
      'PRODUCE_MO',
    ].includes(intent)
  ) {
    ambiguities.unshift({
      type: 'MULTIPLE_MOS',
      message:
        lang === 'en'
          ? `${matchedSo?.soNumber || 'This order'} has ${candidateMos.length} Manufacturing Orders. Choose one:`
          : `${matchedSo?.soNumber || 'આ ઓર્ડર'} માટે ${candidateMos.length} વસ્તુ બને છે, કઈ વસ્તુ માટે?:\n` +
            candidateMos
              .map(
                (m, idx) =>
                  `${idx + 1}) ${m.moNumber} — ${m.finishedProduct?.name || 'Product'} (${m.status})`
              )
              .join('\n'),
      candidates: candidateMos.map((m) => ({
        id: m._id.toString(),
        label: `${m.moNumber} — ${m.finishedProduct?.name || 'Item'}`,
        meta: { moId: m._id.toString() },
      })),
    });
  }

  if (
    ['START_WORK_ORDER', 'COMPLETE_WORK_ORDER', 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION', 'PRODUCE_MO'].includes(
      intent
    ) &&
    candidateMos.length === 0
  ) {
    ambiguities.push({
      type: 'MISSING_ORDER',
      message:
        lang === 'en'
          ? 'Could not find a matching active Manufacturing Order (mention SO- or MO- number).'
          : 'કયો Manufacturing Order કે Sales Order (દા.ત. SO-1 અથવા MO-1) છે તે સ્પષ્ટ લખો.',
      candidates: [],
    });
  }

  if (intent === 'RECEIVE_PO' && !matchedPo) {
    ambiguities.push({
      type: 'MISSING_ORDER',
      message:
        lang === 'en'
          ? 'Please specify the Purchase Order number (e.g., PO-000001).'
          : 'કયો Purchase Order (દા.ત. PO-1) આવ્યો તે નંબર લખો.',
      candidates: [],
    });
  }

  if (
    ['EXTRA_MATERIAL_CONSUMPTION', 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION'].includes(
      intent
    ) &&
    effectiveMaterialItems.length === 0
  ) {
    ambiguities.push({
      type: 'MISSING_QTY',
      message:
        lang === 'en'
          ? 'Please specify the material name and extra quantity consumed.'
          : 'કયો કાચો માલ અને કેટલી સંખ્યા (દા.ત. 2 સાગવાન) વધારે વપરાઈ તે સ્પષ્ટ જણાવો.',
      candidates: [],
    });
  }

  // Extract finished quantity if PRODUCE_MO
  let finishedQuantity = null;
  if (intent === 'PRODUCE_MO' && matchedMo) {
    const nums = [...stripOrderCodes(normalizedText).matchAll(/\b(\d+(?:\.\d+)?)\b/g)];
    if (nums.length > 0) {
      finishedQuantity = Number(nums[0][1]);
    }
  }

  // Determine items list cleanly depending on intent
  let items = [];
  if (intent === 'QUERY_STOCK') {
    items = (context.matchedProducts || []).slice(0, 3).map((p) => ({
      productId: p._id.toString(),
      productName: p.name,
      qty: 1,
      unit: p.unit || 'Units',
    }));
  } else if (
    ['EXTRA_MATERIAL_CONSUMPTION', 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION', 'RECEIVE_PO'].includes(
      intent
    )
  ) {
    items = effectiveMaterialItems.map((it) => ({
      productId: it.productId,
      productName: it.productName,
      qty: it.qty,
      unit: it.unit,
    }));
  }

  const result = {
    intent,
    confidence: intent === 'UNKNOWN' ? 0.25 : ambiguities.length ? 0.72 : confidence,
    detectedLanguage: lang,
    entities: {
      salesOrderId: matchedSo?._id?.toString() || null,
      salesOrderCode: matchedSo?.soNumber || null,
      moId: matchedMo?._id?.toString() || null,
      moNumber: matchedMo?.moNumber || null,
      workOrderId: resolvedWo?._id?.toString() || null,
      workOrderName: resolvedWo?.operationName || null,
      poId: matchedPo?._id?.toString() || null,
      poNumber: matchedPo?.poNumber || null,
      items,
      finishedQuantity,
      realDurationMinutes: null,
    },
    ambiguities,
    previewText: '',
  };

  result.previewText = formatAssistantPreview(result, lang);
  return parsedIntentSchema.parse(result);
}

async function parseWithGemini(rawText, context, langHint = 'gu') {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(env.GEMINI_API_KEY)}`;

  const compactContext = {
    salesOrders: (context.salesOrders || []).map((s) => ({
      _id: s._id.toString(),
      soNumber: s.soNumber,
      status: s.status,
    })),
    manufacturingOrders: (context.manufacturingOrders || []).map((m) => ({
      _id: m._id.toString(),
      moNumber: m.moNumber,
      status: m.status,
      linkedSalesOrder: m.linkedSalesOrder?.soNumber || null,
      finishedProduct: m.finishedProduct?.name || null,
      workOrders: (m.workOrders || []).map((w) => ({
        _id: w._id.toString(),
        operationName: w.operationName,
        status: w.status,
      })),
    })),
    purchaseOrders: (context.purchaseOrders || []).map((p) => ({
      _id: p._id.toString(),
      poNumber: p.poNumber,
      status: p.status,
      items: (p.items || []).map((i) => ({
        productId: i.product?._id?.toString(),
        productName: i.product?.name,
        remaining: i.orderedQty - i.receivedQty,
      })),
    })),
    products: (context.catalogSummary?.products || []).slice(0, 40),
  };

  const prompt = [
    'You are the Shiv Furniture Works ERP AI Assistant.',
    `Allowed intents: ${ASSISTANT_INTENTS.join(', ')}.`,
    'Ground ALL IDs strictly from the JSON context below. Never invent MongoDB ObjectIds.',
    `Worker utterance (${langHint}): "${rawText}"`,
    `Live ERP Context JSON:\n${JSON.stringify(compactContext)}`,
    'Return ONLY valid JSON matching schema: { intent, confidence, detectedLanguage, entities: { salesOrderId, salesOrderCode, moId, moNumber, workOrderId, workOrderName, poId, poNumber, items: [{ productId, productName, qty, unit }], finishedQuantity, realDurationMinutes }, ambiguities: [] }.',
  ].join('\n\n');

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!response.ok) return null;
  const payload = await response.json();
  const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const json = JSON.parse(text);
  const validated = parsedIntentSchema.safeParse(json);
  if (!validated.success) return null;

  const parsed = validated.data;
  if (!parsed.previewText) {
    parsed.previewText = formatAssistantPreview(parsed, parsed.detectedLanguage);
  }
  return parsed;
}

/**
 * Parse a worker's text command against live grounded ERP data.
 */
export async function parseWorkerIntent({
  rawText,
  languageHint = 'gu',
  context = null,
  intentProvider = null,
}) {
  const liveContext = context || (await resolveErpEntitiesByText(rawText));
  const activeProvider = intentProvider || customIntentProvider;

  if (activeProvider) {
    const customResult = await activeProvider({
      rawText,
      languageHint,
      context: liveContext,
    });
    const validated = parsedIntentSchema.parse(customResult);
    if (!validated.previewText) {
      validated.previewText = formatAssistantPreview(validated, validated.detectedLanguage);
    }
    return { parsed: validated, context: liveContext, parserSource: 'custom_provider' };
  }

  if (env.GEMINI_API_KEY) {
    try {
      const llmResult = await parseWithGemini(rawText, liveContext, languageHint);
      if (llmResult && llmResult.intent !== 'UNKNOWN') {
        return { parsed: llmResult, context: liveContext, parserSource: `gemini:${env.GEMINI_MODEL}` };
      }
    } catch {
      // Fall back cleanly to deterministic parser if remote LLM is transiently unavailable
    }
  }

  const ruleParsed = parseWithDeterministicRules(rawText, liveContext, languageHint);
  return { parsed: ruleParsed, context: liveContext, parserSource: 'deterministic_rules' };
}
