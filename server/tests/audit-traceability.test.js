import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AuditLog } from '../src/models/AuditLog.js';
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

describe('Module 7: Audit Logs & End-to-End Traceability', () => {
  let mongod;
  let app;
  let adminToken;
  let purchaseToken;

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
      AuditLog.deleteMany({}),
      Counter.deleteMany({}),
    ]);

    await seedPurchases();
    await seedBoms();

    const [adminRes, purchaseRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ loginId: 'sysadmin', password: 'Admin@1234' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'vijay001', password: 'Purchase@1' }),
    ]);

    adminToken = adminRes.body.token;
    purchaseToken = purchaseRes.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('records AuditLogs for Create, Price Update, Delete and enforces KPIs, filters & RBAC', async () => {
    const createdProd = await request(app)
      .post('/api/v1/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Audit Accent Stool',
        salesPrice: 1800,
        costPrice: 1000,
        onHandQty: 5,
      });
    const prodId = createdProd.body.product._id;

    await request(app)
      .patch(`/api/v1/products/${prodId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ salesPrice: 2100 });

    await request(app)
      .delete(`/api/v1/products/${prodId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    // Purchase User has auditLogs: None -> 403
    const denied = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', `Bearer ${purchaseToken}`);
    expect(denied.status).toBe(403);

    const auditRes = await request(app)
      .get('/api/v1/audit-logs?module=Product')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(auditRes.status).toBe(200);
    expect(auditRes.body.kpis.totalLogs).toBeGreaterThanOrEqual(3);
    expect(auditRes.body.kpis.createActions).toBeGreaterThanOrEqual(1);
    expect(auditRes.body.kpis.updateActions).toBeGreaterThanOrEqual(1);
    expect(auditRes.body.kpis.deleteActions).toBeGreaterThanOrEqual(1);

    const priceUpdateLog = auditRes.body.logs.find(
      (l) => l.recordId === prodId && l.fieldChanged === 'Sales Price'
    );
    expect(priceUpdateLog).toBeDefined();
    expect(priceUpdateLog.oldValue).toBe('1800');
    expect(priceUpdateLog.newValue).toBe('2100');
  });

  it('builds complete Demand-to-Delivery Traceability Tree (SO -> Auto-MO -> StockLedger -> AuditLog)', async () => {
    const diningTable = await Product.findOne({ name: 'Dining Table' }); // 5 free, MTO Manufacturing
    const custRes = await request(app)
      .post('/api/v1/customers')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'Traceability Corp' });

    const soRes = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customer: custRes.body.customer._id,
        items: [{ product: diningTable._id.toString(), orderedQty: 8 }],
      });
    const soId = soRes.body.salesOrder._id;

    // Confirm SO -> reserves 5, auto-creates MO for 3
    const confirmRes = await request(app)
      .post(`/api/v1/sales-orders/${soId}/confirm`)
      .set('Authorization', `Bearer ${adminToken}`);
    const moId = confirmRes.body.salesOrder.linkedManufacturingOrders[0]._id;

    // Confirm & Produce the auto-MO
    await request(app)
      .post(`/api/v1/manufacturing-orders/${moId}/confirm`)
      .set('Authorization', `Bearer ${adminToken}`);
    await request(app)
      .post(`/api/v1/manufacturing-orders/${moId}/produce`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});

    // Deliver all 8 Dining Tables on SO
    await request(app)
      .post(`/api/v1/sales-orders/${soId}/deliver`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ deliverAllRemaining: true });

    const traceRes = await request(app)
      .get(`/api/v1/sales-orders/${soId}/traceability`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(traceRes.status).toBe(200);
    const { salesOrder, manufacturingOrders, stockMovements, auditTrail } =
      traceRes.body.traceability;

    expect(salesOrder.status).toBe('Fully Delivered');
    expect(manufacturingOrders).toHaveLength(1);
    expect(manufacturingOrders[0].status).toBe('Done');
    expect(stockMovements.some((m) => m.movementType === 'MO_PRODUCE')).toBe(true);
    expect(stockMovements.some((m) => m.movementType === 'SALES_DELIVER')).toBe(true);
    expect(auditTrail.some((a) => a.fieldChanged === 'Manufacturing Completion')).toBe(true);
    expect(auditTrail.some((a) => a.fieldChanged === 'Delivery / Status')).toBe(true);
  });
});
