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
import { seedAll } from '../src/seed/seedAll.js';

const LOCAL_MONGOD = 'C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe';

describe('Module 8: Real-Time Operational Dashboard, Risk Radar & Global Search', () => {
  let mongod;
  let app;
  let adminToken;
  let salesToken;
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

    await seedAll();

    const [adminRes, salesRes, purchaseRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ loginId: 'sysadmin', password: 'Admin@1234' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'mahesh01', password: 'Sales@1234' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'vijay001', password: 'Purchase@1' }),
    ]);

    adminToken = adminRes.body.token;
    salesToken = salesRes.body.token;
    purchaseToken = purchaseRes.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('computes KPIs, All vs My breakdowns, Delayed Orders, and Risk Radar alerts', async () => {
    // Create a late/at-risk Confirmed MTO Sales Order due yesterday
    const [diningTable, customer] = await Promise.all([
      Product.findOne({ name: 'Dining Table' }),
      Customer.findOne({ name: 'Suzuki India' }),
    ]);

    const soRes = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${salesToken}`)
      .send({
        customer: customer._id,
        expectedDate: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
        items: [{ product: diningTable._id.toString(), orderedQty: 12 }],
      });
    await request(app)
      .post(`/api/v1/sales-orders/${soRes.body.salesOrder._id}/confirm`)
      .set('Authorization', `Bearer ${salesToken}`);

    const summaryRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(summaryRes.status).toBe(200);
    const { kpis, breakdowns, riskAlerts, lowStockProducts } = summaryRes.body;

    expect(kpis.totalSalesOrders).toBe(3);
    expect(kpis.pendingDeliveries).toBe(2);
    expect(kpis.delayedOrders).toBeGreaterThanOrEqual(1);
    expect(kpis.totalPurchaseOrders).toBe(2);
    expect(breakdowns.sales.all.Confirmed).toBe(2);
    expect(breakdowns.sales.all.Late).toBe(1);
    expect(riskAlerts.length).toBeGreaterThanOrEqual(1);
    expect(riskAlerts[0].severity).toBe('high');
    expect(lowStockProducts.some((p) => p.name === 'Dining Table')).toBe(true);

    // Sales Manager sees Sales breakdown & "My" counts, not Purchase breakdown
    const salesDash = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${salesToken}`);
    expect(salesDash.body.breakdowns.sales.my.Confirmed).toBe(2);
    expect(salesDash.body.breakdowns.purchase).toBeNull();
  });

  it('filters global Ctrl+K search results strictly by user RBAC permissions', async () => {
    const adminSearch = await request(app)
      .get('/api/v1/dashboard/search?q=SO-')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminSearch.status).toBe(200);
    expect(adminSearch.body.results.some((r) => r.type === 'Sales Order')).toBe(true);

    // Purchase User has sales: None -> cannot see Sales Orders in global search
    const purchaseSearch = await request(app)
      .get('/api/v1/dashboard/search?q=SO-')
      .set('Authorization', `Bearer ${purchaseToken}`);
    expect(purchaseSearch.status).toBe(200);
    expect(purchaseSearch.body.results.some((r) => r.type === 'Sales Order')).toBe(false);
  });
});
