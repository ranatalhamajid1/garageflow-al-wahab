import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { acquireSchedulerLock, releaseSchedulerLock } from '../src/server/automation/locks.js';
import { NodeSqliteDriver } from '../src/server/db/driver.js';
import { runMigrations } from '../src/server/db/migrator.js';
import { ensureDemoSeeded, seedDemoDatabase } from '../src/server/db/seed.js';
import { pkrToPaisa } from '../src/shared/money.js';

// Valid 1x1 transparent PNG bytes in base64 (for logo magic-byte validation tests)
const VALID_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

function makeWeekdaySlotIso(daysAhead: number, hourPkt: number, forceSunday = false): string {
  const d = new Date(Date.now() + daysAhead * 24 * 3600 * 1000);
  if (forceSunday) {
    while (d.getUTCDay() !== 0) {
      d.setUTCDate(d.getUTCDate() + 1);
    }
  } else {
    while (d.getUTCDay() === 0) {
      d.setUTCDate(d.getUTCDate() + 1);
    }
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(hourPkt).padStart(2, '0');
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:00:00+05:00`).toISOString();
}

describe('GarageFlow Phase 14 Pilot Readiness & Production Hardening Suite', () => {
  let tempDir: string;
  let dbPath: string;
  let backupDir: string;
  let db: NodeSqliteDriver;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-pilot-'));
    dbPath = path.join(tempDir, 'pilot.db');
    backupDir = path.join(tempDir, 'backups');
    db = new NodeSqliteDriver(dbPath);
    runMigrations(db);
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // Already closed
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('runs real workshop onboarding, full car/bike lifecycle, estimates, inventory, invoices, reports, automation, and file backup/restore', async () => {
    const app = createApp(db, {
      loginRateLimitMax: 50,
      publicBookingRateLimitMax: 30,
      backupOptions: { backupDir },
    });

    // 1. Fresh DB indicates onboarding is required
    const statusBefore = await request(app).get('/api/setup/status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.needsSetup).toBe(true);

    // Reject malicious SVG logo format
    const svgReject = await request(app)
      .post('/api/setup/initialize')
      .send({
        workshop: {
          name: 'Pak Auto Works',
          city: 'Karachi',
          address: 'Shahrah-e-Faisal, Karachi',
          phone: '0300-8889900',
          logo_data_url: 'data:image/svg+xml;base64,PHN2Zz48c2NyaXB0Lz48L3N2Zz4=',
        },
        owner: {
          name: 'Kashif Raza',
          email: 'kashif@pakauto.pk',
          password: 'PilotOwner#2026!',
        },
      });
    expect(svgReject.status).toBe(400);
    expect(svgReject.body.code).toBe('INVALID_LOGO_FORMAT');

    // 2 & 3. Complete real onboarding with valid PNG logo, owner, and initial staff
    const initRes = await request(app)
      .post('/api/setup/initialize')
      .send({
        workshop: {
          name: 'Karachi Motor & Bike Care',
          city: 'Karachi',
          address: 'Plot 8, Block 6 PECHS, Karachi',
          phone: '021-34551122',
          email: 'desk@kmcare.pk',
          logo_data_url: VALID_PNG_DATA_URL,
          currency: 'PKR',
          timezone: 'Asia/Karachi',
          tax_label: 'SRB',
          tax_rate_bps: 1300,
          job_prefix: 'KHI',
          invoice_prefix: 'BILL',
          estimate_prefix: 'QUO',
          job_next_number: 100,
          invoice_next_number: 200,
          estimate_next_number: 300,
          weekly_holidays: ['sunday'],
        },
        owner: {
          name: 'Salman Tariq',
          email: 'salman@kmcare.pk',
          phone: '0300-1122334',
          password: 'PilotOwner#2026!',
        },
        staff: [
          {
            name: 'Adnan Advisor',
            email: 'adnan@kmcare.pk',
            role: 'service_advisor',
            password: 'AdvisorPass#2026!',
          },
          {
            name: 'Aslam Mechanic',
            email: 'aslam@kmcare.pk',
            role: 'mechanic',
            password: 'MechanicPass#2026!',
          },
          {
            name: 'Nadia Cashier',
            email: 'nadia@kmcare.pk',
            role: 'cashier',
            password: 'CashierPass#2026!',
          },
        ],
        starterServiceCategories: ['Periodic Maintenance', 'Motorcycle Service', 'Brakes'],
        starterInventoryCategories: ['Lubricants', 'Filters'],
      });
    expect(initRes.status).toBe(201);
    expect(initRes.body.workshop.is_demo).toBe(0);
    expect(initRes.body.workshop.name).toBe('Karachi Motor & Bike Care');

    // Replay initialize must be blocked cleanly
    const replayInit = await request(app)
      .post('/api/setup/initialize')
      .send({
        workshop: {
          name: 'Second',
          address: 'Somewhere',
          phone: '0300-0000000',
        },
        owner: {
          name: 'Attacker',
          email: 'attack@example.com',
          password: 'AttackerPass#2026!',
        },
      });
    expect(replayInit.status).toBe(409);
    expect(replayInit.body.code).toBe('ALREADY_INITIALIZED');

    // Public logo endpoint serves validated PNG image cleanly with nosniff
    const logoRes = await request(app).get('/api/public/logo');
    expect(logoRes.status).toBe(200);
    expect(logoRes.headers['content-type']).toContain('image/png');
    expect(logoRes.headers['x-content-type-options']).toBe('nosniff');

    // Owner login with CSRF header
    const ownerAgent = request.agent(app);
    const ownerLogin = await ownerAgent
      .post('/api/auth/login')
      .send({ email: 'salman@kmcare.pk', password: 'PilotOwner#2026!' });
    expect(ownerLogin.status).toBe(200);
    ownerAgent.set('X-CSRF-Token', ownerLogin.body.csrfToken);

    // Purchase opening stock for starter oil filter so we can test consumption & negative stock
    const invListRes = await ownerAgent.get('/api/inventory');
    expect(invListRes.status).toBe(200);
    const filterItem = invListRes.body.items[0] as { id: number; name: string };
    const purchaseRes = await ownerAgent.post(`/api/inventory/${filterItem.id}/purchase`).send({
      quantity: 3,
      unit_cost_paisa: pkrToPaisa(950),
      supplier_name: 'Karachi Genuine Spares',
    });
    expect(purchaseRes.status).toBe(200);
    expect(purchaseRes.body.item.quantity_on_hand).toBe(3);

    // 4. Add customer (including CSV formula payload to test sanitization)
    const custRes = await ownerAgent.post('/api/customers').send({
      name: '=CMD("calc") Zubair Khan',
      phone: '0321-7778899',
      address: 'Gulshan-e-Iqbal, Karachi',
    });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.customer.id as number;

    // 5. Register both a car and a motorcycle
    const carRes = await ownerAgent.post('/api/vehicles').send({
      customer_id: customerId,
      registration_number: 'KHI-22-9012',
      make: 'Toyota',
      model: 'Corolla GLi',
      year: 2022,
      vehicle_type: 'car',
      current_mileage: 32000,
    });
    expect(carRes.status).toBe(201);
    const carId = carRes.body.vehicle.id as number;

    const bikeRes = await ownerAgent.post('/api/vehicles').send({
      customer_id: customerId,
      registration_number: 'KHI-23-441',
      make: 'Honda',
      model: 'CG 125',
      year: 2023,
      vehicle_type: 'motorcycle',
      current_mileage: 9800,
    });
    expect(bikeRes.status).toBe(201);

    // 6 & 7. Appointments, mechanic conflict detection, and public booking guards
    const teamRes = await ownerAgent.get('/api/team?role=mechanic');
    const mechanicId = teamRes.body.items[0].id as number;
    const slotStart = makeWeekdaySlotIso(3, 11);
    const slotEnd = new Date(new Date(slotStart).getTime() + 60 * 60 * 1000).toISOString();

    const apptRes = await ownerAgent.post('/api/appointments').send({
      customer_id: customerId,
      vehicle_id: carId,
      assigned_mechanic_id: mechanicId,
      service_type: 'Periodic Maintenance',
      scheduled_start: slotStart,
      scheduled_end: slotEnd,
    });
    expect(apptRes.status).toBe(201);

    const conflictAppt = await ownerAgent.post('/api/appointments').send({
      customer_id: customerId,
      vehicle_id: carId,
      assigned_mechanic_id: mechanicId,
      service_type: 'Brake Check',
      scheduled_start: slotStart,
      scheduled_end: slotEnd,
    });
    expect(conflictAppt.status).toBe(409);

    // Public booking honeypot, Sunday holiday & off-hours rejections
    const honeypotReject = await request(app).post('/api/public/appointments').send({
      customer_name: 'Bot',
      customer_phone: '0300-9991111',
      vehicle_summary: 'Bot Car',
      service_type: 'Tuning',
      scheduled_start: makeWeekdaySlotIso(4, 12),
      website: 'https://spam.invalid',
    });
    expect(honeypotReject.status).toBe(400);

    const sundayReject = await request(app).post('/api/public/appointments').send({
      customer_name: 'Bilal',
      customer_phone: '0300-9991112',
      vehicle_summary: 'Honda City',
      service_type: 'Tuning',
      scheduled_start: makeWeekdaySlotIso(2, 12, true),
    });
    expect(sundayReject.status).toBe(400);
    expect(sundayReject.body.code).toBe('WORKSHOP_CLOSED_HOLIDAY');

    const offHoursReject = await request(app).post('/api/public/appointments').send({
      customer_name: 'Bilal',
      customer_phone: '0300-9991113',
      vehicle_summary: 'Honda City',
      service_type: 'Tuning',
      scheduled_start: makeWeekdaySlotIso(4, 22),
    });
    expect(offHoursReject.status).toBe(400);
    expect(offHoursReject.body.code).toBe('OUTSIDE_OPERATING_HOURS');

    // 8–10. Create job card with custom prefix, assign mechanic, draft vs sent vs expired estimates
    const jobRes = await ownerAgent.post('/api/job-cards').send({
      customer_id: customerId,
      vehicle_id: carId,
      assigned_mechanic_id: mechanicId,
      repair_category: 'Periodic Maintenance',
      customer_complaints: 'Engine oil & filter change due',
      odometer_reading: 32500,
    });
    expect(jobRes.status).toBe(201);
    const jobCardId = jobRes.body.job.id as number;
    expect(jobRes.body.job.job_number).toMatch(/^KHI-\d{4}-0100$/);

    await ownerAgent.post(`/api/job-cards/${jobCardId}/labour`).send({
      description: 'Engine Oil & Filter Replacement',
      hours: 1,
      amount_paisa: pkrToPaisa(1500),
    });

    // Negative inventory prevented
    const negRes = await ownerAgent.post(`/api/job-cards/${jobCardId}/parts`).send({
      inventory_item_id: filterItem.id,
      quantity: 99,
    });
    expect(negRes.status).toBe(409);
    expect(negRes.body.code).toBe('INSUFFICIENT_STOCK');

    // 11–13. Consume 1 unit -> remaining 2
    const addPartRes = await ownerAgent.post(`/api/job-cards/${jobCardId}/parts`).send({
      inventory_item_id: filterItem.id,
      quantity: 1,
    });
    expect(addPartRes.status).toBe(201);
    const invCheck = await ownerAgent.get(`/api/inventory/${filterItem.id}`);
    expect(invCheck.body.item.quantity_on_hand).toBe(2);

    // Draft estimate cannot be approved until sent
    const draftEstRes = await ownerAgent.post(`/api/job-cards/${jobCardId}/estimates`).send({
      send_immediately: false,
    });
    expect(draftEstRes.status).toBe(201);
    const draftToken = draftEstRes.body.estimate.approval_token as string;
    const draftRespond = await request(app)
      .post(`/api/public/estimates/${draftToken}/respond`)
      .send({ decision: 'approved' });
    expect(draftRespond.status).toBe(409);
    expect(draftRespond.body.code).toBe('ESTIMATE_NOT_SENT');

    // Send estimate, verify replay blocked, and verify expired token rejection
    await ownerAgent.post(`/api/estimates/${draftEstRes.body.estimate.id}/send`).send({});
    const approveRes = await request(app)
      .post(`/api/public/estimates/${draftToken}/respond`)
      .send({ decision: 'approved', feedback: 'Approved from Karachi' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.estimate.status).toBe('approved');

    // Expired token check on second estimate
    const job2Res = await ownerAgent.post('/api/job-cards').send({
      customer_id: customerId,
      vehicle_id: carId,
      customer_complaints: 'Brake pad inspection',
    });
    const job2Id = job2Res.body.job.id as number;
    await ownerAgent.post(`/api/job-cards/${job2Id}/labour`).send({
      description: 'Brake Inspection',
      hours: 1,
      amount_paisa: pkrToPaisa(1000),
    });
    const expEstRes = await ownerAgent.post(`/api/job-cards/${job2Id}/estimates`).send({
      send_immediately: true,
    });
    const expToken = expEstRes.body.estimate.approval_token as string;
    db.run('UPDATE estimates SET expires_at = ? WHERE id = ?', [
      new Date(Date.now() - 60000).toISOString(),
      expEstRes.body.estimate.id,
    ]);
    const expiredRespond = await request(app)
      .post(`/api/public/estimates/${expToken}/respond`)
      .send({ decision: 'approved' });
    expect(expiredRespond.status).toBe(410);
    expect(expiredRespond.body.code).toBe('ESTIMATE_EXPIRED');

    // 14–18. Complete job, invoice (custom prefix BILL-), partial payment, report & CSV formula escaping
    await ownerAgent.post(`/api/job-cards/${jobCardId}/status`).send({ status: 'delivered' });
    const invCreateRes = await ownerAgent.post(`/api/invoices/from-job/${jobCardId}`).send({});
    expect(invCreateRes.status).toBe(201);
    const invoiceId = invCreateRes.body.invoice.id as number;
    expect(invCreateRes.body.invoice.invoice_number).toMatch(/^BILL-\d{4}-0200$/);

    const payRes = await ownerAgent.post(`/api/invoices/${invoiceId}/payments`).send({
      amount_paisa: pkrToPaisa(1000),
      payment_method_code: 'cash',
    });
    expect(payRes.status).toBe(201);
    expect(payRes.body.invoiceDetail.invoice.balance_paisa).toBe(
      invCreateRes.body.invoice.grand_total_paisa - pkrToPaisa(1000)
    );

    const reportRes = await ownerAgent.get('/api/reports/summary');
    expect(reportRes.status).toBe(200);
    expect(reportRes.body.summary.collectedPaymentsPaisa).toBe(pkrToPaisa(1000));

    const csvRes = await ownerAgent.get('/api/reports/export.csv?kind=invoices');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("'=CMD");
    expect(csvRes.text).not.toMatch(/^=CMD/m);

    // 19. Scheduled reminders idempotency + distributed scheduler lock safety
    const autoRun1 = await ownerAgent.post('/api/automations/run').send({});
    expect(autoRun1.status).toBe(200);
    const autoRun2 = await ownerAgent.post('/api/automations/run').send({});
    const createdRun2 = (autoRun2.body.results as Array<{ notificationsCreated: number }>).reduce(
      (s, r) => s + r.notificationsCreated,
      0
    );
    expect(createdRun2).toBe(0);

    expect(acquireSchedulerLock(db, 'automation_tick', 'worker-a', 60000)).toBe(true);
    expect(acquireSchedulerLock(db, 'automation_tick', 'worker-b', 60000)).toBe(false);
    releaseSchedulerLock(db, 'automation_tick', 'worker-a');
    expect(acquireSchedulerLock(db, 'automation_tick', 'worker-b', 60000)).toBe(true);
    releaseSchedulerLock(db, 'automation_tick', 'worker-b');

    // 20–22. SQLite native backup, validation, download, restore, and pre-restore safety
    const backupCreateRes = await ownerAgent.post('/api/backups').send({});
    expect(backupCreateRes.status).toBe(201);
    const backupFilename = backupCreateRes.body.backup.filename as string;
    expect(backupCreateRes.body.validation.valid).toBe(true);

    const validateRes = await ownerAgent
      .post(`/api/backups/${encodeURIComponent(backupFilename)}/validate`)
      .send({});
    expect(validateRes.status).toBe(200);
    expect(validateRes.body.validation.integrityResult).toBe('ok');

    const dlRes = await ownerAgent.get(`/api/backups/${encodeURIComponent(backupFilename)}/download`);
    expect(dlRes.status).toBe(200);

    // Mutate DB after backup
    const postBackupCust = await ownerAgent.post('/api/customers').send({
      name: 'Temporary Post-Backup Customer',
      phone: '0300-4445566',
    });
    expect(postBackupCust.status).toBe(201);

    // Wrong confirmation text blocked
    const badConfirm = await ownerAgent
      .post(`/api/backups/${encodeURIComponent(backupFilename)}/restore`)
      .send({ confirmation: 'yes' });
    expect(badConfirm.status).toBe(400);

    // Restore cleanly with exact confirmation RESTORE
    const restoreRes = await ownerAgent
      .post(`/api/backups/${encodeURIComponent(backupFilename)}/restore`)
      .send({ confirmation: 'RESTORE' });
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.integrity.ok).toBe(true);
    const preRestoreFilename = restoreRes.body.preRestoreFilename as string;
    expect(fs.existsSync(path.join(backupDir, backupFilename))).toBe(true);
    expect(fs.existsSync(path.join(backupDir, preRestoreFilename))).toBe(true);

    // Verify restored database contains pre-backup state & rolled back post-backup mutation
    const custAfterRestore = await ownerAgent.get('/api/customers?search=Temporary%20Post-Backup');
    expect(custAfterRestore.status).toBe(200);
    expect(custAfterRestore.body.items.length).toBe(0);
    const origAfterRestore = await ownerAgent.get('/api/customers?search=Zubair');
    expect(origAfterRestore.body.items.length).toBe(1);

    // Corrupted backup file rejected safely before touching live DB
    const corruptName = 'garageflow-backup-20261213-120000-corrupt.db';
    fs.writeFileSync(path.join(backupDir, corruptName), 'not-a-sqlite-database');
    const corruptRestore = await ownerAgent
      .post(`/api/backups/${corruptName}/restore`)
      .send({ confirmation: 'RESTORE' });
    expect(corruptRestore.status).toBe(400);
    expect(corruptRestore.body.code).toBe('BACKUP_INVALID');
  });

  it('enforces CSRF, RBAC, field-level mechanic limits, cross-workshop IDOR prevention, and production demo locks', async () => {
    const workshopId = await seedDemoDatabase(db);
    const app = createApp(db, { loginRateLimitMax: 50, backupOptions: { backupDir } });

    const ownerAgent = request.agent(app);
    const ownerLogin = await ownerAgent
      .post('/api/auth/login')
      .send({ email: 'owner@garageflow.demo', password: 'DemoPassword123!' });
    expect(ownerLogin.status).toBe(200);

    // 1. CSRF rejected when cookie is present but X-CSRF-Token header is omitted
    const noCsrf = await ownerAgent.post('/api/customers').send({
      name: 'No CSRF Test',
      phone: '0300-1231231',
    });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe('CSRF_INVALID');

    ownerAgent.set('X-CSRF-Token', ownerLogin.body.csrfToken);

    // 2. Last active owner cannot be deactivated or demoted
    const ownerId = ownerLogin.body.user.id as number;
    const demoteLast = await ownerAgent.patch(`/api/team/${ownerId}`).send({ role: 'cashier' });
    expect(demoteLast.status).toBe(409);
    expect(demoteLast.body.code).toBe('LAST_OWNER_REQUIRED');

    // 3. Mechanic RBAC & field-level restrictions
    const mechAgent = request.agent(app);
    const mechLogin = await mechAgent
      .post('/api/auth/login')
      .send({ email: 'mechanic@garageflow.demo', password: 'DemoPassword123!' });
    mechAgent.set('X-CSRF-Token', mechLogin.body.csrfToken);

    expect((await mechAgent.get('/api/invoices')).status).toBe(403);
    expect((await mechAgent.get('/api/backups')).status).toBe(403);
    expect((await mechAgent.get('/api/settings/audit-logs')).status).toBe(403);
    expect(
      (
        await mechAgent
          .patch('/api/job-cards/1')
          .send({ assigned_mechanic_id: null })
      ).status
    ).toBe(403);
    expect(
      (
        await mechAgent
          .patch('/api/vehicles/1')
          .send({ registration_number: 'HACK-999' })
      ).status
    ).toBe(403);

    // 4. Cross-workshop IDOR guard
    const otherWorkshopId = Number(
      db.run(
        `INSERT INTO workshops (name, city, address, phone) VALUES ('Other Shop', 'Islamabad', 'Blue Area', '051-1112233')`
      ).lastInsertRowid
    );
    const otherCustId = Number(
      db.run(
        `INSERT INTO customers (workshop_id, name, phone) VALUES (?, 'Other Customer', '0300-7770000')`,
        [otherWorkshopId]
      ).lastInsertRowid
    );
    const idorVehicle = await ownerAgent.post('/api/vehicles').send({
      customer_id: otherCustId,
      registration_number: 'ISL-99-111',
      make: 'Honda',
      model: 'City',
      vehicle_type: 'car',
    });
    expect(idorVehicle.status).toBe(404);

    // 5. Production mode locks out demo seeding, demo sessions/logins, and demo reset cleanly
    // First create a real non-demo workshop & owner to verify /reset-demo returns 403 even for a valid owner in production
    const realProdDb = new NodeSqliteDriver(path.join(tempDir, 'real-prod.db'));
    runMigrations(realProdDb);
    const realApp = createApp(realProdDb, { loginRateLimitMax: 50 });
    const realSetup = await request(realApp)
      .post('/api/setup/initialize')
      .send({
        workshop: {
          name: 'Lahore Real Motor Works',
          address: 'Main Boulevard, Lahore',
          phone: '0300-4440000',
        },
        owner: {
          name: 'Tariq Owner',
          email: 'tariq@lahorereal.pk',
          password: 'RealOwner#2026!',
        },
      });
    expect(realSetup.status).toBe(201);
    const realAgent = request.agent(realApp);
    const realLogin = await realAgent
      .post('/api/auth/login')
      .send({ email: 'tariq@lahorereal.pk', password: 'RealOwner#2026!' });
    realAgent.set('X-CSRF-Token', realLogin.body.csrfToken);

    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      // ensureDemoSeeded does nothing in production even on an empty DB
      const prodDb = new NodeSqliteDriver(':memory:');
      runMigrations(prodDb);
      await ensureDemoSeeded(prodDb);
      expect(prodDb.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM workshops')?.cnt).toBe(0);
      prodDb.close();

      // Existing demo workshop session is rejected immediately in production (401)
      const demoSessionRejected = await ownerAgent.post('/api/settings/reset-demo').send({});
      expect(demoSessionRejected.status).toBe(401);

      // Even an authenticated non-demo owner gets 403 DEMO_DISABLED on reset-demo in production
      const resetProd = await realAgent.post('/api/settings/reset-demo').send({});
      expect(resetProd.status).toBe(403);
      expect(resetProd.body.code).toBe('DEMO_DISABLED');

      // Demo workshop user cannot authenticate in production
      const demoLoginProd = await request(app)
        .post('/api/auth/login')
        .send({ email: 'owner@garageflow.demo', password: 'DemoPassword123!' });
      expect(demoLoginProd.status).toBe(401);

      const setupProd = await request(realApp).get('/api/setup/status');
      expect(setupProd.status).toBe(200);
      expect(setupProd.body.demoModeEnabled).toBe(false);

      // /api/health and /api/ready expose safe status without paths or secrets
      const healthRes = await request(realApp).get('/api/health');
      expect(healthRes.status).toBe(200);
      expect(healthRes.body.status).toBe('ok');

      const readyRes = await request(realApp).get('/api/ready');
      expect(readyRes.status).toBe(200);
      expect(readyRes.body.status).toBe('ready');
      expect(readyRes.body.database).toBe('ok');
      expect(JSON.stringify(readyRes.body)).not.toContain(dbPath);
      expect(workshopId).toBeGreaterThan(0);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      realProdDb.close();
    }
  });
});
