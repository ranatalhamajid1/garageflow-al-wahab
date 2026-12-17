import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { NodeSqliteDriver } from '../src/server/db/driver.js';
import { runMigrations } from '../src/server/db/migrator.js';

describe('Phase 26 — Al Wahab First Real-World Activation Suite', () => {
  let tempDir: string;
  let dbPath: string;
  let backupDir: string;
  let db: NodeSqliteDriver;
  let prevAllowDemo: string | undefined;

  beforeEach(() => {
    prevAllowDemo = process.env.ALLOW_DEMO_MODE;
    process.env.ALLOW_DEMO_MODE = 'true';
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-phase26-'));
    dbPath = path.join(tempDir, 'alwahab-pilot.db');
    backupDir = path.join(tempDir, 'backups');
    db = new NodeSqliteDriver(dbPath);
    runMigrations(db);
  });

  afterEach(() => {
    if (prevAllowDemo === undefined) {
      delete process.env.ALLOW_DEMO_MODE;
    } else {
      process.env.ALLOW_DEMO_MODE = prevAllowDemo;
    }
    try {
      db.close();
    } catch {
      // Ignore already closed DB
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('enforces activation gate, feedback RBAC, import confirmation, SHA-256 backup check, and zero-PII diagnostics', async () => {
    const app = createApp(db, {
      loginRateLimitMax: 50,
      backupOptions: { backupDir },
    });

    // 1. Setup real workshop leaving profile_verified_by_owner = false (UNVERIFIED default)
    const setupRes = await request(app)
      .post('/api/setup/initialize')
      .send({
        workshop: {
          name: 'Al Wahab Workshop',
          brand_tagline: 'Powered by GarageFlow',
          city: 'Multan',
          address: 'Railway Colony / Jalilabad Road, Multan (Synthetic Test)',
          phone: '0300-7778888',
          currency: 'PKR',
          timezone: 'Asia/Karachi',
          profile_verified_by_owner: false,
          weekly_holidays: ['sunday'],
        },
        owner: {
          name: 'Owner Test (Real Setup)',
          email: 'owner@alwahab.pk.test',
          password: 'RealOwner#2026Strong!',
        },
        staff: [
          {
            name: 'Mechanic Test',
            email: 'mech@alwahab.pk.test',
            role: 'mechanic',
            password: 'RealMech#2026Strong!',
          },
        ],
        starterServiceCategories: [],
        starterInventoryCategories: [],
      });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body.workshop.profile_verified_by_owner).toBe(0);

    // Readiness confirms schema 004
    const readyRes = await request(app).get('/api/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.schemaVersion).toBe('004');

    const ownerAgent = request.agent(app);
    const ownerLogin = await ownerAgent
      .post('/api/auth/login')
      .send({ email: 'owner@alwahab.pk.test', password: 'RealOwner#2026Strong!' });
    expect(ownerLogin.status).toBe(200);
    ownerAgent.set('X-CSRF-Token', ownerLogin.body.csrfToken);

    const mechAgent = request.agent(app);
    const mechLogin = await mechAgent
      .post('/api/auth/login')
      .send({ email: 'mech@alwahab.pk.test', password: 'RealMech#2026Strong!' });
    expect(mechLogin.status).toBe(200);
    mechAgent.set('X-CSRF-Token', mechLogin.body.csrfToken);

    // 2. Owner can save Google Maps link & WhatsApp contact while keeping UNVERIFIED status
    const mapsRes = await ownerAgent.patch('/api/settings/workshop').send({
      google_maps_url: 'https://maps.app.goo.gl/sm1PARwYe7PqCiak9',
      whatsapp_phone: '0300-7778899',
    });
    expect(mapsRes.status).toBe(200);
    expect(mapsRes.body.workshop.google_maps_url).toBe('https://maps.app.goo.gl/sm1PARwYe7PqCiak9');
    expect(mapsRes.body.workshop.whatsapp_phone).toBe('0300-7778899');
    expect(mapsRes.body.workshop.profile_verified_by_owner).toBe(0);

    // 3. Import execute MUST fail (400) without explicit confirmed: true
    const csv = 'name,phone,email,address\nSynthetic Customer,0301-9988776,,Multan';
    const unconfirmedImport = await ownerAgent.post('/api/imports/execute').send({
      entityType: 'customers',
      filename: 'test.csv',
      csvText: csv,
    });
    expect(unconfirmedImport.status).toBe(400);

    const confirmedImport = await ownerAgent.post('/api/imports/execute').send({
      entityType: 'customers',
      filename: 'test.csv',
      csvText: csv,
      confirmed: true,
    });
    expect(confirmedImport.status).toBe(201);
    expect(confirmedImport.body.createdCount).toBe(1);

    // 4. Staff feedback lifecycle + strict RBAC enforcement
    const mechFeedbackRes = await mechAgent.post('/api/pilot/feedback').send({
      category: 'workflow',
      module_area: 'Job Cards',
      severity: 'medium',
      message: 'Need quick search for spare part codes inside bay view.',
    });
    expect(mechFeedbackRes.status).toBe(201);
    const fbId = mechFeedbackRes.body.feedback.id as number;

    const myFbRes = await mechAgent.get('/api/pilot/feedback/mine');
    expect(myFbRes.status).toBe(200);
    expect(myFbRes.body.items.length).toBe(1);

    // Mechanic cannot access owner pilot endpoints
    expect((await mechAgent.get('/api/pilot/overview')).status).toBe(403);
    expect((await mechAgent.get('/api/pilot/feedback')).status).toBe(403);
    expect(
      (await mechAgent.patch(`/api/pilot/feedback/${fbId}`).send({ status: 'resolved' })).status
    ).toBe(403);
    expect(
      (await mechAgent.patch('/api/pilot/controls').send({ staff_accounts_approved: true })).status
    ).toBe(403);
    expect(
      (
        await mechAgent
          .post('/api/pilot/activate')
          .send({ confirmation: 'ACTIVATE_PRODUCTION', ownerName: 'Mech' })
      ).status
    ).toBe(403);
    expect((await mechAgent.get('/api/pilot/diagnostics')).status).toBe(403);

    // Owner triages & resolves mechanic feedback
    const triageRes = await ownerAgent.patch(`/api/pilot/feedback/${fbId}`).send({
      status: 'resolved',
      owner_notes: 'Showed mechanic the part code filter in Job Card modal.',
    });
    expect(triageRes.status).toBe(200);
    expect(triageRes.body.feedback.status).toBe('resolved');

    // 5. Parallel Pilot Mode & Reconciliation logging
    const ctrlRes = await ownerAgent.patch('/api/pilot/controls').send({
      pilot_mode_enabled: true,
    });
    expect(ctrlRes.status).toBe(200);
    expect(ctrlRes.body.workshop.pilot_mode_enabled).toBe(1);

    const recRes = await ownerAgent.post('/api/pilot/reconciliations').send({
      check_date: '2026-12-13',
      area: 'job_cards',
      records_checked: 5,
      mismatches_found: 0,
      status: 'matched',
      notes: 'Synthetic walkthrough comparison check.',
    });
    expect(recRes.status).toBe(201);

    // 6. Production Activation Gate blocks when prerequisites are missing
    const blockedActivate = await ownerAgent.post('/api/pilot/activate').send({
      confirmation: 'ACTIVATE_PRODUCTION',
      ownerName: 'Owner Test (Real Setup)',
    });
    expect(blockedActivate.status).toBe(409);
    expect(blockedActivate.body.code).toBe('ACTIVATION_GATE_BLOCKED');

    // 7. Create manual backup, verify SHA-256 passes, then test tampering detection without deleting files
    const bkpRes = await ownerAgent.post('/api/backups').send({});
    expect(bkpRes.status).toBe(201);
    const bkpFile = bkpRes.body.backup.filename as string;

    const valOk = await ownerAgent.post(`/api/backups/${encodeURIComponent(bkpFile)}/validate`);
    expect(valOk.status).toBe(200);
    expect(valOk.body.validation.valid).toBe(true);
    expect(valOk.body.validation.checksumMatches).toBe(true);

    // Create a second good backup BEFORE corrupting the first copy so we can verify SHA mismatch blocks restore/validation AND never deletes backups
    const bkp2Res = await ownerAgent.post('/api/backups').send({});
    expect(bkp2Res.status).toBe(201);
    const bkp2File = bkp2Res.body.backup.filename as string;

    // Tamper 1 byte in bkp2File to confirm SHA-256 mismatch is caught and file is still preserved
    const bkp2Path = path.join(backupDir, bkp2File);
    const buf = fs.readFileSync(bkp2Path);
    buf[buf.length - 1] = buf[buf.length - 1] ^ 0xff;
    fs.writeFileSync(bkp2Path, buf);

    const valTampered = await ownerAgent.post(`/api/backups/${encodeURIComponent(bkp2File)}/validate`);
    expect(valTampered.status).toBe(200);
    expect(valTampered.body.validation.valid).toBe(false);
    expect(valTampered.body.validation.checksumMatches).toBe(false);
    expect(fs.existsSync(bkp2Path)).toBe(true); // Never delete backups automatically

    // 8. Satisfy remaining prerequisites: verify owner profile, approve staff & permissions, disable demo mode
    await ownerAgent.patch('/api/settings/workshop').send({
      profile_verified_by_owner: true,
    });
    await ownerAgent.patch('/api/pilot/controls').send({
      staff_accounts_approved: true,
      permissions_verified: true,
    });
    process.env.ALLOW_DEMO_MODE = 'false';

    const diagRes = await ownerAgent.get('/api/pilot/diagnostics');
    expect(diagRes.status).toBe(200);
    expect(diagRes.body.sanitized).toBe(true);
    const diagText = JSON.stringify(diagRes.body);
    // Strict PII & secret exclusion assertions
    expect(diagText).not.toContain('Synthetic Customer');
    expect(diagText).not.toContain('0301-9988776');
    expect(diagText).not.toContain('owner@alwahab.pk.test');
    expect(diagText).not.toContain('Owner Test (Real Setup)');
    expect(diagText).not.toContain('Mechanic Test');
    expect(diagText).not.toContain('scrypt$');
    expect(diagText).not.toContain(backupDir);

    // 9. Now all 10 blocking activation prerequisites pass -> final Owner Activation succeeds
    const ovReady = await ownerAgent.get('/api/pilot/overview');
    expect(ovReady.status).toBe(200);
    expect(ovReady.body.prerequisitesPassed).toBe(true);
    expect(ovReady.body.ownerVerification.length).toBe(15);
    expect(ovReady.body.firstJobChecklist.length).toBe(13);

    const activateOk = await ownerAgent.post('/api/pilot/activate').send({
      confirmation: 'ACTIVATE_PRODUCTION',
      ownerName: 'Owner Test (Real Setup)',
    });
    expect(activateOk.status).toBe(200);
    expect(activateOk.body.workshop.owner_activation_approved_by).toBe('Owner Test (Real Setup)');
    expect(activateOk.body.workshop.owner_activation_approved_at).toBeTruthy();
  });
});
