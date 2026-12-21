import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Bom } from '../src/models/Bom.js';
import { Counter } from '../src/models/Counter.js';
import { Customer } from '../src/models/Customer.js';
import { ManufacturingOrder } from '../src/models/ManufacturingOrder.js';
import { Product } from '../src/models/Product.js';
import { PurchaseOrder } from '../src/models/PurchaseOrder.js';
import { SalesOrder } from '../src/models/SalesOrder.js';
import { StockLedger } from '../src/models/StockLedger.js';
import { User } from '../src/models/User.js';
import { Vendor } from '../src/models/Vendor.js';
import { WorkCenter } from '../src/models/WorkCenter.js';
import { seedBoms } from '../src/seed/seedBoms.js';
import { seedPurchases } from '../src/seed/seedPurchases.js';

const LOCAL_MONGOD = 'C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe';

describe('Module 5: Sales Orders & Automated Procurement Engine (MTS / MTO)', () => {
  let mongod;
  let app;
  let salesToken;
  let purchaseToken;
  let customer;

  beforeAll(async () => {
    const options = fs.existsSync(LOCAL_MONGOD)
      ? { binary: { systemBinary: LOCAL_MONGOD } }
      : {};
    mongod = await MongoMemoryServer.create(options);
    await mongoose.connect(mongod.getUri());
    app = createApp();
  }, 60000);

  beforeEach(async () => {
    await Promise.all([
      User.deleteMany({}),
      Product.deleteMany({}),
      StockLedger.deleteMany({}),
      WorkCenter.deleteMany({}),
      Bom.deleteMany({}),
      Vendor.deleteMany({}),
      PurchaseOrder.deleteMany({}),
      Customer.deleteMany({}),
      SalesOrder.deleteMany({}),
      ManufacturingOrder.deleteMany({}),
      Counter.deleteMany({}),
    ]);

    await seedPurchases();
    await seedBoms();

    const [salesRes, purchaseRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ loginId: 'mahesh01', password: 'Sales@1234' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'vijay001', password: 'Purchase@1' }),
    ]);

    salesToken = salesRes.body.token;
    purchaseToken = purchaseRes.body.token;

    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ name: 'Suzuki India', address: 'Gurugram' });
    customer = custRes.body.customer;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('MTS flow: reserves stock on confirm without spawning MO/PO, then handles partial & full delivery', async () => {
    const chair = await Product.findOne({ name: 'Office Chair' }); // 100 in stock, MTS

    const createRes = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customer: customer._id,
        items: [{ product: chair._id.toString(), orderedQty: 10 }],
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.salesOrder.soNumber).toBe('SO-000001');
    const soId = createRes.body.salesOrder._id;

    const confirmRes = await request(app)
      .post(`/api/v1/sales-orders/${soId}/confirm`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.salesOrder.status).toBe('Confirmed');
    expect(confirmRes.body.salesOrder.items[0].reservedQty).toBe(10);
    expect(confirmRes.body.salesOrder.linkedPurchaseOrders).toHaveLength(0);
    expect(confirmRes.body.salesOrder.linkedManufacturingOrders).toHaveLength(0);

    let refreshedChair = await Product.findById(chair._id);
    expect(refreshedChair.reservedQty).toBe(10);
    expect(refreshedChair.freeToUseQty).toBe(90);

    // Partial delivery: 3 of 10
    const partRes = await request(app)
      .post(`/api/v1/sales-orders/${soId}/deliver`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ items: [{ product: chair._id.toString(), deliverQty: 3 }] });
    expect(partRes.status).toBe(200);
    expect(partRes.body.salesOrder.status).toBe('Partially Delivered');
    expect(partRes.body.salesOrder.items[0].deliveredQty).toBe(3);

    refreshedChair = await Product.findById(chair._id);
    expect(refreshedChair.onHandQty).toBe(97);
    expect(refreshedChair.reservedQty).toBe(7);

    // Full delivery of remaining 7
    const fullRes = await request(app)
      .post(`/api/v1/sales-orders/${soId}/deliver`)
      .set('Authorization', `Bearer ${salesToken}`)
      .send({ deliverAllRemaining: true });
    expect(fullRes.status).toBe(200);
    expect(fullRes.body.salesOrder.status).toBe('Fully Delivered');

    refreshedChair = await Product.findById(chair._id);
    expect(refreshedChair.onHandQty).toBe(90);
    expect(refreshedChair.reservedQty).toBe(0);
  });

  it('MTO Manufacturing flow (PDF scenario): 20 Dining Tables ordered, 5 available -> reserves 5 & auto-creates MO for 15 with scaled BoM', async () => {
    const diningTable = await Product.findOne({ name: 'Dining Table' }); // 5 in stock, MTO Manufacturing

    const soRes = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customer: customer._id,
        items: [{ product: diningTable._id.toString(), orderedQty: 20 }],
      });
    const soId = soRes.body.salesOrder._id;

    // Pre-confirm impact preview
    const previewRes = await request(app)
      .get(`/api/v1/sales-orders/${soId}/preview-impact`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.impact.hasShortages).toBe(true);
    expect(previewRes.body.impact.lines[0].willReserve).toBe(5);
    expect(previewRes.body.impact.lines[0].shortage).toBe(15);
    expect(previewRes.body.impact.lines[0].autoAction.type).toBe('ManufacturingOrder');

    // Confirm triggers reservation + auto-MO
    const confirmRes = await request(app)
      .post(`/api/v1/sales-orders/${soId}/confirm`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.salesOrder.items[0].reservedQty).toBe(5);
    expect(confirmRes.body.salesOrder.linkedManufacturingOrders).toHaveLength(1);

    const moId = confirmRes.body.salesOrder.linkedManufacturingOrders[0]._id;
    const mo = await ManufacturingOrder.findById(moId);
    expect(mo.moNumber).toBe('MO-000001');
    expect(mo.quantity).toBe(15);
    expect(mo.autoGenerated).toBe(true);
    expect(mo.linkedSalesOrder.toString()).toBe(soId);
    // Dining Table BoM has 6 legs/unit -> 15 * 6 = 90 legs
    expect(mo.components[0].toConsumeQty).toBe(90);
    // Dining Table BoM Assembly is 90 mins -> 15 * 90 = 1350 mins
    expect(mo.workOrders[0].expectedDurationMinutes).toBe(1350);
  });

  it('MTO Purchase flow: auto-creates PO for shortage with configured Vendor', async () => {
    const legs = await Product.findOne({ name: 'Wooden Legs' }); // 80 in stock, MTO Purchase (Plastofact IN)

    const soRes = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customer: customer._id,
        items: [{ product: legs._id.toString(), orderedQty: 95 }],
      });
    const soId = soRes.body.salesOrder._id;

    const confirmRes = await request(app)
      .post(`/api/v1/sales-orders/${soId}/confirm`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.salesOrder.items[0].reservedQty).toBe(80);
    expect(confirmRes.body.salesOrder.linkedPurchaseOrders).toHaveLength(1);

    const poId = confirmRes.body.salesOrder.linkedPurchaseOrders[0]._id;
    const po = await PurchaseOrder.findById(poId).populate('vendor');
    expect(po.vendor.name).toBe('Plastofact IN');
    expect(po.items[0].orderedQty).toBe(15);
    expect(po.autoGenerated).toBe(true);
    expect(po.linkedSalesOrder.toString()).toBe(soId);
  });

  it('releases reserved stock when cancelling a Confirmed Sales Order and enforces RBAC', async () => {
    const denied = await request(app)
      .get('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${purchaseToken}`);
    expect(denied.status).toBe(403);

    const chair = await Product.findOne({ name: 'Office Chair' });
    const soRes = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customer: customer._id,
        items: [{ product: chair._id.toString(), orderedQty: 12 }],
      });
    const soId = soRes.body.salesOrder._id;

    await request(app)
      .post(`/api/v1/sales-orders/${soId}/confirm`)
      .set('Authorization', `Bearer ${salesToken}`);

    let refreshed = await Product.findById(chair._id);
    expect(refreshed.reservedQty).toBe(12);

    const cancelRes = await request(app)
      .post(`/api/v1/sales-orders/${soId}/cancel`)
      .set('Authorization', `Bearer ${salesToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.salesOrder.status).toBe('Cancelled');

    refreshed = await Product.findById(chair._id);
    expect(refreshed.reservedQty).toBe(0);
    expect(refreshed.freeToUseQty).toBe(100);
  });
});
