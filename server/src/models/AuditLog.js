import mongoose from 'mongoose';

export const AUDIT_MODULES = [
  'Product',
  'BoM',
  'Sales',
  'Purchase',
  'Manufacturing',
  'Users',
];

export const AUDIT_ACTIONS = ['Create', 'Update', 'Delete'];

const auditLogSchema = new mongoose.Schema(
  {
    module: {
      type: String,
      enum: AUDIT_MODULES,
      required: true,
      index: true,
    },
    recordType: {
      type: String,
      required: true,
      trim: true,
    },
    recordId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      index: true,
    },
    recordReference: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    action: {
      type: String,
      enum: AUDIT_ACTIONS,
      required: true,
      index: true,
    },
    fieldChanged: {
      type: String,
      required: true,
      trim: true,
    },
    oldValue: {
      type: String,
      default: '—',
    },
    newValue: {
      type: String,
      default: '—',
    },
    performedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    performedByName: {
      type: String,
      default: 'System',
    },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });

export const AuditLog = mongoose.model('AuditLog', auditLogSchema);
