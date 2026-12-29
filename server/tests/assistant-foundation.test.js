import fs from 'node:fs';
import mongoose from 'mongoose';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
import {
  assertWorkerPermissionForIntent,
  createCommandLog,
  resolveWorkerByPhone,
} from '../src/services/assistantContext.service.js';
import { normalizeAliases, normalizeWhatsAppPhone } from '../src/utils/phone.js';

const LOCAL_MONGOD = 'C:/Program Files/MongoDB/Server/8.0/bin/mongod.exe';

describe('Module 9.1: Assistant Foundation (Phone Auth, Aliases & Command Ledger)', () => {
  let mongod;
  let app;
  let adminToken;
  let raviToken;
  let vijayToken;

  beforeAll(async () => {
    const options = fs.existsSync(LOCAL_MONGOD)
      ? { binary: { systemBinary: LOCAL_MONGOD }, instance: { launchTimeout: 30000 } }
      : { instance: { launchTimeout: 30000 } };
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
      AiCommandLog.deleteMany({}),
      Counter.deleteMany({}),
    ]);

    await seedUsers();
    await seedPurchases();
    await seedBoms();
    await seedSales();
    await seedManufacturing();

    const [adminRes, raviRes, vijayRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ loginId: 'sysadmin', password: 'Admin@1234' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'ravi0001', password: 'MfgUser@12' }),
      request(app).post('/api/v1/auth/login').send({ loginId: 'vijay001', password: 'Purchase@1' }),
    ]);

    adminToken = adminRes.body.token;
    raviToken = raviRes.body.token;
    vijayToken = vijayRes.body.token;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongod) await mongod.stop();
  });

  it('normalizes phone formats, resolves workers by WhatsApp number, and enforces RBAC', async () => {
    expect(normalizeWhatsAppPhone('9800000004')).toBe('+919800000004');
    expect(normalizeWhatsAppPhone('09800000004')).toBe('+919800000004');
    expect(normalizeWhatsAppPhone('whatsapp:+91 98000-00004')).toBe('+919800000004');
    expect(normalizeWhatsAppPhone('919800000004')).toBe('+919800000004');
    expect(normalizeWhatsAppPhone('invalid')).toBe('');

    expect(normalizeAliases('સાગવાન, sagwan,  Sagwan ,  પાટિયું ')).toEqual([
      'સાગવાન',
      'sagwan',
      'પાટિયું',
    ]);

    // Admin resolves Ravi via raw 10-digit WhatsApp phone and verifies RBAC intents
    const okRes = await request(app)
      .post('/api/v1/assistant/resolve-worker')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ phone: '9800000004', intent: 'COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION' });

    expect(okRes.status).toBe(200);
    expect(okRes.body.worker.loginId).toBe('ravi0001');
    expect(okRes.body.permissionCheck.allowed).toBe(true);
    expect(okRes.body.permittedIntents).toContain('COMPLETE_WORK_ORDER');
    expect(okRes.body.permittedIntents).not.toContain('RECEIVE_PO');

    // Non-admin cannot invoke admin-only resolve-worker diagnostics
    const forbiddenResolve = await request(app)
      .post('/api/v1/assistant/resolve-worker')
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ phone: '9800000004' });
    expect(forbiddenResolve.status).toBe(403);

    // RBAC cross-check: Manufacturing user cannot RECEIVE_PO; Purchase user cannot COMPLETE_WORK_ORDER
    const raviUser = await resolveWorkerByPhone('whatsapp:+919800000004');
    const vijayUser = await resolveWorkerByPhone('9800000003');

    expect(() => assertWorkerPermissionForIntent(raviUser, 'RECEIVE_PO')).toThrow(/Permission denied/);
    expect(() => assertWorkerPermissionForIntent(vijayUser, 'COMPLETE_WORK_ORDER')).toThrow(
      /Permission denied/
    );
    expect(assertWorkerPermissionForIntent(vijayUser, 'RECEIVE_PO').allowed).toBe(true);

    // Duplicate WhatsApp number update rejected with 409
    const dupProfile = await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${vijayToken}`)
      .send({ whatsappNumber: '+91 9800000004' });
    expect(dupProfile.status).toBe(409);

    // Disabled voice assistant blocks resolution
    await request(app)
      .patch('/api/v1/auth/profile')
      .set('Authorization', `Bearer ${raviToken}`)
      .send({ voiceAssistantEnabled: false });

    await expect(resolveWorkerByPhone('9800000004')).rejects.toThrow(/disabled/i);

    // Unregistered phone returns 404
    await expect(resolveWorkerByPhone('9999988888')).rejects.toThrow(/No ERP worker registered/);
  });

  it('matches Gujarati vernacular aliases and Sales/MO order numbers into grounded ERP context', async () => {
    const firstSo = await SalesOrder.findOne().sort({ createdAt: 1 });
    expect(firstSo).toBeTruthy();

    // Extract numeric digits from SO-000001 -> e.g. "SO-1" or exact soNumber
    const shortSoCode = firstSo.soNumber.replace(/^SO-0*/, 'SO-');
    const gujaratiUtterance = `${shortSoCode} માટે ટેબલનું કટિંગ પૂરું થયું, 2 સીટ સાગવાન વધારે વપરાઈ`;

    const ctxRes = await request(app)
      .get('/api/v1/assistant/context')
      .query({ q: gujaratiUtterance })
      .set('Authorization', `Bearer ${raviToken}`);

    expect(ctxRes.status).toBe(200);
    expect(ctxRes.body.worker.loginId).toBe('ravi0001');
    expect(ctxRes.body.permittedIntents).toContain('COMPLETE_WORK_ORDER_AND_ADJUST_CONSUMPTION');

    const { context } = ctxRes.body;
    expect(context.matchedProducts.some((p) => p.name === 'Wooden Top')).toBe(true);
    expect(context.matchedWorkCenters.some((wc) => wc.name === 'Assembly Line')).toBe(true);
    expect(context.salesOrders.some((so) => so.soNumber === firstSo.soNumber)).toBe(true);

    // Verify Product aliases can be updated via existing Product API and searched
    const woodenLegs = await Product.findOne({ name: 'Wooden Legs' });
    const patchRes = await request(app)
      .patch(`/api/v1/products/${woodenLegs._id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ aliases: ['પાયા', 'ટેબલ પાયા', 'custom-leg-alias'] });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.product.aliases).toContain('custom-leg-alias');

    const searchByAlias = await request(app)
      .get('/api/v1/products?search=custom-leg-alias')
      .set('Authorization', `Bearer ${raviToken}`);
    expect(searchByAlias.status).toBe(200);
    expect(searchByAlias.body.products.some((p) => p._id === woodenLegs._id.toString())).toBe(true);
  });

  it('enforces whatsappMessageId idempotency and role-scoped visibility on AiCommandLog', async () => {
    const ravi = await User.findOne({ loginId: 'ravi0001' });
    const vijay = await User.findOne({ loginId: 'vijay001' });

    const first = await createCommandLog({
      whatsappMessageId: 'wamid.HBgMOTE5ODAwMDAwMDA0FQIAERgSNjM5',
      channel: 'whatsapp',
      fromPhone: '+91 9800000004',
      user: ravi._id,
      rawText: 'SO-1 નું કટિંગ પૂરું થયું',
      detectedLanguage: 'gu',
      parsedIntent: 'COMPLETE_WORK_ORDER',
      confidence: 0.93,
      confirmationState: 'PendingConfirmation',
      botReplyText: 'કન્ફર્મ કરો',
    });

    expect(first.duplicate).toBe(false);
    expect(first.log.commandCode).toMatch(/^AI-/);

    // Retried webhook with identical whatsappMessageId returns existing record instead of duplicating
    const retry = await createCommandLog({
      whatsappMessageId: 'wamid.HBgMOTE5ODAwMDAwMDA0FQIAERgSNjM5',
      channel: 'whatsapp',
      fromPhone: '+91 9800000004',
      user: ravi._id,
      rawText: 'SO-1 નું કટિંગ પૂરું થયું',
      parsedIntent: 'COMPLETE_WORK_ORDER',
    });

    expect(retry.duplicate).toBe(true);
    expect(retry.log._id.toString()).toBe(first.log._id.toString());

    const second = await createCommandLog({
      channel: 'simulator',
      fromPhone: '+919800000003',
      user: vijay._id,
      rawText: 'PO-1 ના 50 નંગ આવી ગયા',
      detectedLanguage: 'gu',
      parsedIntent: 'RECEIVE_PO',
      confidence: 0.91,
      confirmationState: 'Executed',
      executedAt: new Date(),
    });
    expect(second.duplicate).toBe(false);

    // Worker Ravi sees only his own log
    const raviLogs = await request(app)
      .get('/api/v1/assistant/logs')
      .set('Authorization', `Bearer ${raviToken}`);
    expect(raviLogs.status).toBe(200);
    expect(raviLogs.body.total).toBe(1);
    expect(raviLogs.body.logs[0]._id).toBe(first.log._id.toString());

    // Worker Ravi gets 403 reading Vijay's log
    const deniedOther = await request(app)
      .get(`/api/v1/assistant/logs/${second.log._id}`)
      .set('Authorization', `Bearer ${raviToken}`);
    expect(deniedOther.status).toBe(403);

    // Admin sees all logs and KPIs
    const adminLogs = await request(app)
      .get('/api/v1/assistant/logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminLogs.status).toBe(200);
    expect(adminLogs.body.total).toBe(2);
    expect(adminLogs.body.kpis.totalCommands).toBe(2);
    expect(adminLogs.body.kpis.pendingConfirmations).toBe(1);
    expect(adminLogs.body.kpis.executedCommands).toBe(1);
  });
});
