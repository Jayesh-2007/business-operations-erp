import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Bom } from '../src/models/Bom.js';
import { Counter } from '../src/models/Counter.js';
import { ManufacturingOrder } from '../src/models/ManufacturingOrder.js';
import { Product } from '../src/models/Product.js';
import { StockLedger } from '../src/models/StockLedger.js';
import { User } from '../src/models/User.js';
import { WorkCenter } from '../src/models/WorkCenter.js';
import { seedBoms } from '../src/seed/seedBoms.js';
import { seedUsers } from '../src/seed/seedUsers.js';

const LOCAL_MONGOD = 'C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe';

describe('Module 6: Manufacturing Orders (MO) & Work Orders', () => {
  let mongod;
  let app;
  let mfgToken;
  let salesToken;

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
      ManufacturingOrder.deleteMany({}),
      Counter.deleteMany({}),
    ]);
    await seedUsers();
    await seedBoms();

    const [mfgRes, salesRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ loginId: 'ravi0001', password: 'MfgUser@12' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'mahesh01', password: 'Sales@1234' }),
    ]);

    mfgToken = mfgRes.body.token;
    salesToken = salesRes.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('PDF Scenario (10 Tables): scales BoM, reserves components, executes Work Orders, consumes -40/-10/-120, produces +10', async () => {
    const [table, legs, top, screws] = await Promise.all([
      Product.findOne({ name: 'Wooden Table' }), // start: 2
      Product.findOne({ name: 'Wooden Legs' }),  // start: 80
      Product.findOne({ name: 'Wooden Top' }),   // start: 25
      Product.findOne({ name: 'Screws' }),       // start: 500
    ]);
    const tableBom = await Bom.findOne({ finishedProduct: table._id });

    // Step 1-2: Create MO for 10 Wooden Tables
    const createRes = await request(app)
      .post('/api/v1/manufacturing-orders')
      .set('Authorization', `Bearer ${mfgToken}`)
      .send({
        finishedProduct: table._id.toString(),
        quantity: 10,
        bom: tableBom._id.toString(),
      });

    expect(createRes.status).toBe(201);
    const mo = createRes.body.manufacturingOrder;
    expect(mo.moNumber).toBe('MO-000001');
    expect(mo.status).toBe('Draft');
    expect(mo.componentStatus).toBe('Available');
    expect(mo.components.map((c) => c.toConsumeQty)).toEqual([40, 10, 120]);
    expect(mo.workOrders.map((w) => w.expectedDurationMinutes)).toEqual([600, 300, 200]);

    // Step 3: Confirm MO -> reserves components
    const confirmRes = await request(app)
      .post(`/api/v1/manufacturing-orders/${mo._id}/confirm`)
      .set('Authorization', `Bearer ${mfgToken}`);
    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.manufacturingOrder.status).toBe('Confirmed');

    const reservedLegs = await Product.findById(legs._id);
    expect(reservedLegs.reservedQty).toBe(40);
    expect(reservedLegs.freeToUseQty).toBe(40);

    // Step 4: Execute all 3 Work Orders (Assembly -> Painting -> Packing)
    let latestMo = confirmRes.body.manufacturingOrder;
    for (const wo of latestMo.workOrders) {
      const startWo = await request(app)
        .post(`/api/v1/manufacturing-orders/${mo._id}/work-orders/${wo._id}/start`)
        .set('Authorization', `Bearer ${mfgToken}`);
      expect(startWo.status).toBe(200);

      const doneWo = await request(app)
        .post(`/api/v1/manufacturing-orders/${mo._id}/work-orders/${wo._id}/complete`)
        .set('Authorization', `Bearer ${mfgToken}`)
        .send({ realDurationMinutes: wo.expectedDurationMinutes });
      expect(doneWo.status).toBe(200);
      latestMo = doneWo.body.manufacturingOrder;
    }

    expect(latestMo.status).toBe('To Close');

    // Step 5-6: Produce finished goods
    const produceRes = await request(app)
      .post(`/api/v1/manufacturing-orders/${mo._id}/produce`)
      .set('Authorization', `Bearer ${mfgToken}`)
      .send({});
    expect(produceRes.status).toBe(200);
    expect(produceRes.body.manufacturingOrder.status).toBe('Done');
    expect(produceRes.body.manufacturingOrder.finishedQuantity).toBe(10);

    const [afterTable, afterLegs, afterTop, afterScrews] = await Promise.all([
      Product.findById(table._id),
      Product.findById(legs._id),
      Product.findById(top._id),
      Product.findById(screws._id),
    ]);

    expect(afterTable.onHandQty).toBe(12);   // 2 + 10
    expect(afterLegs.onHandQty).toBe(40);    // 80 - 40
    expect(afterLegs.reservedQty).toBe(0);
    expect(afterTop.onHandQty).toBe(15);     // 25 - 10
    expect(afterScrews.onHandQty).toBe(380); // 500 - 120

    const produceLedger = await StockLedger.findOne({
      referenceId: mo._id,
      movementType: 'MO_PRODUCE',
    });
    expect(produceLedger.quantityDelta).toBe(10);

    const consumeLedgers = await StockLedger.find({
      referenceId: mo._id,
      movementType: 'MO_CONSUME',
    });
    expect(consumeLedgers).toHaveLength(3);
  });

  it('releases component reservations when cancelling a Confirmed MO and enforces RBAC', async () => {
    const denied = await request(app)
      .get('/api/v1/manufacturing-orders')
      .set('Authorization', `Bearer ${salesToken}`);
    expect(denied.status).toBe(403);

    const [table, legs] = await Promise.all([
      Product.findOne({ name: 'Wooden Table' }),
      Product.findOne({ name: 'Wooden Legs' }),
    ]);
    const tableBom = await Bom.findOne({ finishedProduct: table._id });

    const createRes = await request(app)
      .post('/api/v1/manufacturing-orders')
      .set('Authorization', `Bearer ${mfgToken}`)
      .send({
        finishedProduct: table._id.toString(),
        quantity: 2,
        bom: tableBom._id.toString(),
      });
    const moId = createRes.body.manufacturingOrder._id;

    await request(app)
      .post(`/api/v1/manufacturing-orders/${moId}/confirm`)
      .set('Authorization', `Bearer ${mfgToken}`);

    let refreshedLegs = await Product.findById(legs._id);
    expect(refreshedLegs.reservedQty).toBe(8);

    const cancelRes = await request(app)
      .post(`/api/v1/manufacturing-orders/${moId}/cancel`)
      .set('Authorization', `Bearer ${mfgToken}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.manufacturingOrder.status).toBe('Cancelled');

    refreshedLegs = await Product.findById(legs._id);
    expect(refreshedLegs.reservedQty).toBe(0);
  });
});
