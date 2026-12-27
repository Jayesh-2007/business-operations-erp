import mongoose from 'mongoose';

export const ASSISTANT_CHANNELS = ['whatsapp', 'web_mic', 'simulator'];
export const ASSISTANT_LANGUAGES = ['gu', 'hi', 'en'];

export const ASSISTANT_INTENTS = [
  'START_WORK_ORDER',
  'COMPLETE_WORK_ORDER',
  'EXTRA_MATERIAL_CONSUMPTION',
  'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION',
  'PRODUCE_MO',
  'RECEIVE_PO',
  'QUERY_STOCK',
  'QUERY_ORDER_STATUS',
  'UNKNOWN',
];

export const CONFIRMATION_STATES = [
  'PendingConfirmation',
  'Confirmed',
  'Rejected',
  'Expired',
  'Executed',
  'Failed',
  'NeedsDisambiguation',
];

const linkedRecordSchema = new mongoose.Schema(
  {
    recordType: { type: String, required: true, trim: true },
    recordId: { type: mongoose.Schema.Types.ObjectId, required: true },
    recordCode: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const audioMetaSchema = new mongoose.Schema(
  {
    mediaId: { type: String, trim: true, default: '' },
    mimeType: { type: String, trim: true, default: '' },
    durationSeconds: { type: Number, min: 0, default: 0 },
    transcriptSource: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const aiCommandLogSchema = new mongoose.Schema(
  {
    commandCode: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 24,
    },
    whatsappMessageId: {
      type: String,
      trim: true,
      default: undefined,
    },
    channel: {
      type: String,
      enum: ASSISTANT_CHANNELS,
      required: true,
      index: true,
    },
    fromPhone: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    rawText: {
      type: String,
      trim: true,
      default: '',
    },
    audioMeta: {
      type: audioMetaSchema,
      default: () => ({}),
    },
    detectedLanguage: {
      type: String,
      enum: ASSISTANT_LANGUAGES,
      default: 'gu',
    },
    parsedIntent: {
      type: String,
      enum: ASSISTANT_INTENTS,
      default: 'UNKNOWN',
      index: true,
    },
    confidence: {
      type: Number,
      min: 0,
      max: 1,
      default: 0,
    },
    resolvedEntities: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({}),
    },
    pendingPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    confirmationState: {
      type: String,
      enum: CONFIRMATION_STATES,
      default: 'PendingConfirmation',
      index: true,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    botReplyText: {
      type: String,
      trim: true,
      default: '',
    },
    errorMessage: {
      type: String,
      trim: true,
      default: '',
    },
    linkedRecords: {
      type: [linkedRecordSchema],
      default: [],
    },
    executedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

aiCommandLogSchema.index({ whatsappMessageId: 1 }, { unique: true, sparse: true });
aiCommandLogSchema.index({ createdAt: -1 });
aiCommandLogSchema.index({ fromPhone: 1, confirmationState: 1, createdAt: -1 });

export const AiCommandLog = mongoose.model('AiCommandLog', aiCommandLogSchema);
