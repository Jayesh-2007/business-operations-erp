import mongoose from 'mongoose';

export const SO_STATUSES = [
  'Draft',
  'Confirmed',
  'Partially Delivered',
  'Fully Delivered',
  'Cancelled',
];

const soItemSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    orderedQty: {
      type: Number,
      required: true,
      min: 0.0001,
    },
    reservedQty: {
      type: Number,
      min: 0,
      default: 0,
    },
    deliveredQty: {
      type: Number,
      min: 0,
      default: 0,
    },
    unit: {
      type: String,
      trim: true,
      default: 'Units',
    },
    salesUnitPrice: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    lineTotal: {
      type: Number,
      min: 0,
      default: 0,
    },
    availabilityStatus: {
      type: String,
      enum: ['Available', 'Partial', 'Not Available'],
      default: 'Available',
    },
  },
  { _id: true }
);

const salesOrderSchema = new mongoose.Schema(
  {
    soNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      maxlength: 24,
    },
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    customerAddress: {
      type: String,
      trim: true,
      maxlength: 300,
      default: '',
    },
    creationDate: {
      type: Date,
      default: () => new Date(),
    },
    expectedDate: {
      type: Date,
      default: () => new Date(),
    },
    salesPerson: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    status: {
      type: String,
      enum: SO_STATUSES,
      default: 'Draft',
      index: true,
    },
    items: {
      type: [soItemSchema],
      default: [],
    },
    totalAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    deliveredAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    linkedPurchaseOrders: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'PurchaseOrder',
      },
    ],
    linkedManufacturingOrders: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'ManufacturingOrder',
      },
    ],
    notes: {
      type: String,
      trim: true,
      maxlength: 400,
      default: '',
    },
  },
  { timestamps: true }
);

export const SalesOrder = mongoose.model('SalesOrder', salesOrderSchema);
