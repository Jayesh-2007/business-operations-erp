import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AiCommandLog } from '../src/models/AiCommandLog.js';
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
import { seedManufacturing } from '../src/seed/seedManufacturing.js';
import { seedPurchases } from '../src/seed/seedPurchases.js';
import { seedSales } from '../src/seed/seedSales.js';
import { seedUsers } from '../src/seed/seedUsers.js';
import { setIntentParserProvider } from '../src/services/aiIntent.service.js';
import { setSttProvider } from '../src/services/stt.service.js';

const LOCAL_MONGOD = 'C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe';

describe('Module 9.2: AI Brain (STT, Intent Parser & Transactional Executor)', () => {
  let mongod;
  let app;
  let adminToken;
  let raviToken;
  let vijayToken;
  let maheshToken;

  beforeAll(async () => {
    const options = fs.existsSync(LOCAL_MONGOD)
      ? { binary: { systemBinary: LOCAL_MONGOD }, instance: { launchTimeout: 30000 } }
      : { instance: { launchTimeout: 30000 } };
    mongod = await MongoMemoryServer.create(options);
    await mongoose.connect(mongod.getUri());
    app = createApp();
  }, 60000);

  beforeEach(async () => {
    setSttProvider(null);
    setIntentParserProvider(null);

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
      AiCommandLog.deleteMany({}),
      Counter.deleteMany({}),
    ]);

    await seedUsers();
    await seedPurchases();
    await seedBoms();
    await seedSales();
    await seedManufacturing();

    const [adminRes, raviRes, vijayRes, maheshRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ loginId: 'sysadmin', password: 'Admin@1234' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'ravi0001', password: 'MfgUser@12' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'vijay001', password: 'Purchase@1' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'mahesh01', password: 'Sales@1234' }),
    ]);

    adminToken = adminRes.body.token;
    raviToken = raviRes.body.token;
    vijayToken = vijayRes.body.token;
    maheshToken = maheshRes.body.token;
  });

  afterEach(() => {
    setSttProvider(null);
    setIntentParserProvider(null);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('transcribes Gujarati voice note, completes Work Order, deducts extra raw material, and writes StockLedger & AuditLog', async () => {
    const customer = await Customer.findOne();
    const diningTable = await Product.findOne({ name: 'Dining Table' }); // 5 free, MTO Manufacturing
    const woodenTop = await Product.findOne({ name: 'Wooden Top' });
    const initialTopOnHand = woodenTop.onHandQty;

    // Create & Confirm MTO Sales Order for 7 Dining Tables -> spawns auto-MO for 2
    const soCreate = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${maheshToken}`)
      .send({
        customer: customer._id,
        items: [{ product: diningTable._id, orderedQty: 7, salesUnitPrice: 12500 }],
      });
    expect(soCreate.status).toBe(201);
    const soConfirm = await request(app)
      .post(`/api/v1/sales-orders/${soCreate.body.salesOrder._id}/confirm`)
      .set('Authorization', `Bearer ${maheshToken}`);
    expect(soConfirm.status).toBe(200);

    const linkedMoId = soConfirm.body.salesOrder.linkedManufacturingOrders[0]._id;
    const soNumber = soConfirm.body.salesOrder.soNumber;
    const shortSo = soNumber.replace(/^SO-0*/, 'SO-');

    // Confirm auto-spawned MO so raw materials are reserved & shop floor can work on it
    const moConfirm = await request(app)
      .post(`/api/v1/manufacturing-orders/${linkedMoId}/confirm`)
      .set('Authorization', `Bearer ${raviToken}`);
    expect(moConfirm.status).toBe(200);

    // Mock audio Speech-to-Text provider returning Gujarati utterance with Indic numeral '૨'
    setSttProvider(async () => ({
      transcript: `${shortSo} માટે ટેબલનું કટિંગ પૂરું થયું, ૨ સીટ સાગવાન વધારે વપરાઈ`,
      detectedLanguage: 'gu',
    }));

    // Step 1: Interpret voice clip -> staged in PendingConfirmation
    const step1 = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${raviToken}`)
      .send({
        audioBase64: Buffer.from('fake-ogg-voice-note').toString('base64'),
        mimeType: 'audio/ogg',
        channel: 'web_mic',
      });

    expect(step1.status).toBe(200);
    expect(step1.body.requiresConfirmation).toBe(true);
    expect(step1.body.executed).toBe(false);
    expect(step1.body.log.parsedIntent).toBe('COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION');
    expect(step1.body.log.confirmationState).toBe('PendingConfirmation');
    expect(step1.body.log.resolvedEntities.moId).toBe(linkedMoId);
    expect(step1.body.log.resolvedEntities.items[0].qty).toBe(2);
    expect(step1.body.reply).toContain('Work Order -> Done');

    // Step 2: Confirm staged action -> executes MO Work Order completion + extra material deduction
    const step2 = await request(app)
      .post(`/api/v1/assistant/confirm/${step1.body.log._id}`)
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ confirm: true });

    expect(step2.status).toBe(200);
    expect(step2.body.executed).toBe(true);
    expect(step2.body.log.confirmationState).toBe('Executed');
    expect(step2.body.log.linkedRecords.some((r) => r.recordType === 'ManufacturingOrder')).toBe(true);
    expect(step2.body.log.linkedRecords.some((r) => r.recordType === 'StockLedger')).toBe(true);

    const updatedMo = await ManufacturingOrder.findById(linkedMoId);
    const assemblyWo = updatedMo.workOrders.find((w) => w.operationName === 'Assembly');
    expect(assemblyWo.status).toBe('Done');

    const topComp = updatedMo.components.find(
      (c) => c.product.toString() === woodenTop._id.toString()
    );
    expect(topComp.consumedQty).toBeGreaterThanOrEqual(4); // 2 planned + 2 extra

    const updatedTop = await Product.findById(woodenTop._id);
    expect(updatedTop.onHandQty).toBe(initialTopOnHand - 2);

    const ledgerEntry = await StockLedger.findOne({
      product: woodenTop._id,
      note: { $regex: step1.body.log.commandCode },
    });
    expect(ledgerEntry).toBeTruthy();
    expect(ledgerEntry.quantityDelta).toBe(-2);
  });

  it('auto-executes read-only Gujarati stock and order status queries', async () => {
    const firstSo = await SalesOrder.findOne().sort({ createdAt: 1 });
    const shortSo = firstSo.soNumber.replace(/^SO-0*/, 'SO-');

    const stockQuery = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${raviToken}`)
      .send({
        text: 'ગોડાઉનમાં સાગવાન કેટલું ખાલી પડ્યું છે?',
        channel: 'simulator',
      });

    expect(stockQuery.status).toBe(200);
    expect(stockQuery.body.executed).toBe(true);
    expect(stockQuery.body.requiresConfirmation).toBe(false);
    expect(stockQuery.body.log.parsedIntent).toBe('QUERY_STOCK');
    expect(stockQuery.body.log.confirmationState).toBe('Executed');
    expect(stockQuery.body.data.products.some((p) => p.name === 'Wooden Top')).toBe(true);

    const statusQuery = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${maheshToken}`)
      .send({
        text: `${shortSo} નું સ્ટેટસ ક્યાં પહોંચ્યું?`,
        channel: 'simulator',
      });

    expect(statusQuery.status).toBe(200);
    expect(statusQuery.body.executed).toBe(true);
    expect(statusQuery.body.log.parsedIntent).toBe('QUERY_ORDER_STATUS');
    expect(statusQuery.body.reply).toContain(firstSo.soNumber);
  });

  it('supports PO receiving via Purchase User, blocks unauthorized workers, and handles cancellation', async () => {
    const vendor = await Vendor.findOne();
    const woodenLegs = await Product.findOne({ name: 'Wooden Legs' });
    const legsBefore = woodenLegs.onHandQty;

    const poCreate = await request(app)
      .post('/api/v1/purchase-orders')
      .set('Authorization', `Bearer ${vijayToken}`)
      .send({
        vendor: vendor._id,
        items: [{ product: woodenLegs._id, orderedQty: 15, costUnitPrice: 280 }],
      });
    const poId = poCreate.body.purchaseOrder._id;

    // Purchase User lacks purchase:approve by default -> Admin confirms PO
    await request(app)
      .post(`/api/v1/purchase-orders/${poId}/confirm`)
      .set('Authorization', `Bearer ${adminToken}`);

    const po = await PurchaseOrder.findById(poId);
    const shortPo = po.poNumber.replace(/^PO-0*/, 'PO-');

    // Manufacturing User Ravi tries to receive PO -> blocked 403 and logged as Failed
    const deniedRes = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ text: `${shortPo} ના 15 પાયા આવી ગયા` });
    expect(deniedRes.status).toBe(403);

    // Vijay interprets & cancels first
    const cancelStage = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${vijayToken}`)
      .send({ text: `${shortPo} ના 15 પાયા આવી ગયા` });
    expect(cancelStage.status).toBe(200);
    expect(cancelStage.body.log.parsedIntent).toBe('RECEIVE_PO');

    const cancelExec = await request(app)
      .post(`/api/v1/assistant/confirm/${cancelStage.body.log._id}`)
      .set('Authorization', `Bearer ${vijayToken}`)
      .send({ confirm: false });
    expect(cancelExec.status).toBe(200);
    expect(cancelExec.body.log.confirmationState).toBe('Rejected');

    // Vijay interprets & confirms -> PO Fully Received & +15 Wooden Legs
    const okStage = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${vijayToken}`)
      .send({ text: `${shortPo} ના 15 પાયા આવી ગયા` });

    const okExec = await request(app)
      .post(`/api/v1/assistant/confirm/${okStage.body.log._id}`)
      .set('Authorization', `Bearer ${vijayToken}`)
      .send({ confirm: true });

    expect(okExec.status).toBe(200);
    expect(okExec.body.executed).toBe(true);

    const updatedPo = await PurchaseOrder.findById(poId);
    expect(updatedPo.status).toBe('Fully Received');
    const updatedLegs = await Product.findById(woodenLegs._id);
    expect(updatedLegs.onHandQty).toBe(legsBefore + 15);
  });

  it('disambiguates multiple MOs under one Sales Order and protects reserved stock from over-consumption', async () => {
    const customer = await Customer.findOne();
    const diningTable = await Product.findOne({ name: 'Dining Table' });
    const woodenTable = await Product.findOne({ name: 'Wooden Table' });
    const screws = await Product.findOne({ name: 'Screws' });

    // Order both MTO tables on one SO -> spawns 2 linked MOs
    const soCreate = await request(app)
      .post('/api/v1/sales-orders')
      .set('Authorization', `Bearer ${maheshToken}`)
      .send({
        customer: customer._id,
        items: [
          { product: diningTable._id, orderedQty: 6, salesUnitPrice: 12500 },
          { product: woodenTable._id, orderedQty: 3, salesUnitPrice: 6500 },
        ],
      });
    const soConfirm = await request(app)
      .post(`/api/v1/sales-orders/${soCreate.body.salesOrder._id}/confirm`)
      .set('Authorization', `Bearer ${maheshToken}`);

    // Confirm both auto-spawned MOs for shop-floor execution
    for (const moRef of soConfirm.body.salesOrder.linkedManufacturingOrders) {
      await request(app)
        .post(`/api/v1/manufacturing-orders/${moRef._id}/confirm`)
        .set('Authorization', `Bearer ${raviToken}`);
    }

    const soNumber = soConfirm.body.salesOrder.soNumber;
    const shortSo = soNumber.replace(/^SO-0*/, 'SO-');

    const ambRes = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ text: `${shortSo} નું પોલિશિંગ પૂરું થયું` });

    expect(ambRes.status).toBe(200);
    expect(ambRes.body.needsDisambiguation).toBe(true);
    expect(ambRes.body.log.confirmationState).toBe('NeedsDisambiguation');
    expect(ambRes.body.ambiguities[0].type).toBe('MULTIPLE_MOS');
    expect(ambRes.body.ambiguities[0].candidates.length).toBe(2);

    const pickedCandidate = ambRes.body.ambiguities[0].candidates[0];
    const resolvedExec = await request(app)
      .post(`/api/v1/assistant/confirm/${ambRes.body.log._id}`)
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ confirm: true, selectedCandidateId: pickedCandidate.id });

    expect(resolvedExec.status).toBe(200);
    expect(resolvedExec.body.executed).toBe(true);

    const chosenMo = await ManufacturingOrder.findById(pickedCandidate.id);
    const paintWo = chosenMo.workOrders.find((w) => w.operationName === 'Painting');
    expect(paintWo.status).toBe('Done');

    // Attempt extra consumption exceeding Free To Use stock -> rejected cleanly without changing stock
    const excessiveQty = screws.onHandQty - screws.reservedQty + 50;
    const overStage = await request(app)
      .post('/api/v1/assistant/interpret')
      .set('Authorization', `Bearer ${raviToken}`)
      .send({
        text: `${chosenMo.moNumber} માં ${excessiveQty} સ્ક્રૂ વધારે વપરાઈ`,
      });
    expect(overStage.status).toBe(200);

    const overExec = await request(app)
      .post(`/api/v1/assistant/confirm/${overStage.body.log._id}`)
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ confirm: true });

    expect(overExec.status).toBe(400);
    expect(overExec.body.message).toMatch(/Insufficient Free To Use/i);

    const failedLog = await AiCommandLog.findById(overStage.body.log._id);
    expect(failedLog.confirmationState).toBe('Failed');
  });
});
