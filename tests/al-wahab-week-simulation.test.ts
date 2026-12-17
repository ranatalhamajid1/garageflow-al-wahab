import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { createAutomationEngine } from '../src/server/automation/engine.js';
import { NodeSqliteDriver } from '../src/server/db/driver.js';
import { runMigrations } from '../src/server/db/migrator.js';
import { pkrToPaisa } from '../src/shared/money.js';

function nextOpenWeekdaySlotIso(daysAhead: number, hourPkt: number): string {
  const d = new Date(Date.now() + daysAhead * 24 * 3600 * 1000);
  while (d.getUTCDay() === 0) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(hourPkt).padStart(2, '0');
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:00:00+05:00`).toISOString();
}

describe('Phase 24 — Al Wahab Workshop Simulated 1-Week Business Acceptance Suite', () => {
  let tempDir: string;
  let dbPath: string;
  let backupDir: string;
  let db: NodeSqliteDriver;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gf-alwahab-sim-'));
    dbPath = path.join(tempDir, 'alwahab-sim.db');
    backupDir = path.join(tempDir, 'backups');
    db = new NodeSqliteDriver(dbPath);
    runMigrations(db);
  });

  afterEach(() => {
    try {
      db.close();
    } catch {
      // Ignore if already closed
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('simulates one complete Al Wahab Workshop week with CSV migration, workflows, approvals, shortages, Urdu automation, reports, and backup restore', async () => {
    const app = createApp(db, {
      loginRateLimitMax: 50,
      publicBookingRateLimitMax: 25,
      backupOptions: { backupDir },
    });

    // 1. Onboard Al Wahab Workshop (Multan) cleanly with Owner, Advisor, Mechanic & Cashier
    const setupRes = await request(app)
      .post('/api/setup/initialize')
      .send({
        workshop: {
          name: 'Al Wahab Workshop',
          brand_tagline: 'Powered by GarageFlow',
          city: 'Multan',
          address: 'Main Workshop Road, Multan (Synthetic Test Address)',
          phone: '0300-0009999',
          currency: 'PKR',
          timezone: 'Asia/Karachi',
          ui_language: 'en',
          message_language: 'ur',
          supports_motorcycles: false,
          profile_verified_by_owner: true,
          job_prefix: 'AWJ',
          invoice_prefix: 'AWI',
          estimate_prefix: 'AWE',
          weekly_holidays: ['sunday'],
        },
        owner: {
          name: 'Workshop Owner (Test)',
          email: 'owner@alwahab.test',
          password: 'AlWahabOwner#2026!',
        },
        staff: [
          {
            name: 'Advisor Desk (Test)',
            email: 'advisor@alwahab.test',
            role: 'service_advisor',
            password: 'AlWahabAdvisor#2026!',
          },
          {
            name: 'Lead Mechanic (Test)',
            email: 'mech@alwahab.test',
            role: 'mechanic',
            password: 'AlWahabMech#2026!',
          },
          {
            name: 'Counter Cashier (Test)',
            email: 'cashier@alwahab.test',
            role: 'cashier',
            password: 'AlWahabCashier#2026!',
          },
        ],
        starterServiceCategories: [],
        starterInventoryCategories: [],
      });
    expect(setupRes.status).toBe(201);
    expect(setupRes.body.workshop.brand_tagline).toBe('Powered by GarageFlow');
    expect(setupRes.body.workshop.message_language).toBe('ur');

    // Login agents
    const ownerAgent = request.agent(app);
    const ownerLogin = await ownerAgent
      .post('/api/auth/login')
      .send({ email: 'owner@alwahab.test', password: 'AlWahabOwner#2026!' });
    ownerAgent.set('X-CSRF-Token', ownerLogin.body.csrfToken);

    const advisorAgent = request.agent(app);
    const advLogin = await advisorAgent
      .post('/api/auth/login')
      .send({ email: 'advisor@alwahab.test', password: 'AlWahabAdvisor#2026!' });
    advisorAgent.set('X-CSRF-Token', advLogin.body.csrfToken);

    const mechAgent = request.agent(app);
    const mechLogin = await mechAgent
      .post('/api/auth/login')
      .send({ email: 'mech@alwahab.test', password: 'AlWahabMech#2026!' });
    mechAgent.set('X-CSRF-Token', mechLogin.body.csrfToken);

    const cashierAgent = request.agent(app);
    const cashLogin = await cashierAgent
      .post('/api/auth/login')
      .send({ email: 'cashier@alwahab.test', password: 'AlWahabCashier#2026!' });
    cashierAgent.set('X-CSRF-Token', cashLogin.body.csrfToken);

    // Non-owner cannot use Import Center
    expect(
      (
        await advisorAgent.post('/api/imports/preview').send({
          entityType: 'customers',
          csvText: 'name,phone\nX,0300-1234567',
        })
      ).status
    ).toBe(403);

    // 2. Phase 19 Data Migration — CSV Templates, Preview, Duplicates, Errors, Execute & History
    const tplRes = await ownerAgent.get('/api/imports/templates/customers');
    expect(tplRes.status).toBe(200);
    expect(tplRes.text).toContain('name,phone,email,address');

    const custCsv = [
      'Customer Name,Mobile,Email,Location',
      'Faisal Mehmood (Test),0301-1002001,faisal@example.invalid,Cantt Multan',
      'Sadia Anwar (Test),0301-1002002,,Shah Rukn-e-Alam Multan',
      'Duplicate Faisal,03011002001,,Duplicate Phone Should Skip',
      'X,123,,Invalid Short Phone Error',
    ].join('\n');

    const custPreview = await ownerAgent.post('/api/imports/preview').send({
      entityType: 'customers',
      csvText: custCsv,
    });
    expect(custPreview.status).toBe(200);
    expect(custPreview.body.validCount).toBe(2);
    expect(custPreview.body.duplicateCount).toBe(1);
    expect(custPreview.body.errorCount).toBe(1);

    const custExec = await ownerAgent.post('/api/imports/execute').send({
      entityType: 'customers',
      filename: 'multan-customers.csv',
      csvText: custCsv,
      columnMapping: custPreview.body.suggestedMapping,
      confirmed: true,
    });
    expect(custExec.status).toBe(201);
    expect(custExec.body.createdCount).toBe(2);

    const vehCsv = [
      'registration_number,make,model,year,vehicle_type,customer_reference',
      'MNA-20-1101,Toyota,Corolla Altis,2020,car,0301-1002001',
      'MNA-21-2202,Honda,City Aspire,2021,car,Sadia Anwar (Test)',
    ].join('\n');
    const vehExec = await ownerAgent.post('/api/imports/execute').send({
      entityType: 'vehicles',
      filename: 'multan-vehicles.csv',
      csvText: vehCsv,
      confirmed: true,
    });
    expect(vehExec.status).toBe(201);
    expect(vehExec.body.createdCount).toBe(2);

    const invCsv = [
      'sku,name,purchase_cost,selling_price,quantity,reorder_level',
      'AW-OIL-5W30,Synthetic 5W-30 Oil (4L),6800,8500,6,3',
      'AW-PAD-COR,Corolla Front Brake Pad Set,4200,6000,1,2',
    ].join('\n');
    const invExec = await ownerAgent.post('/api/imports/execute').send({
      entityType: 'inventory',
      filename: 'multan-spares.csv',
      csvText: invCsv,
      confirmed: true,
    });
    expect(invExec.status).toBe(201);
    expect(invExec.body.createdCount).toBe(2);

    const svcCsv = [
      'name,description,default_labour_pkr,estimated_minutes,category',
      'Periodic Oil & Filter Change,Drain oil & replace OEM filter,1800,60,Oil Change',
      'Steering & Suspension Overhaul,Front bush & ball joint service,3500,120,Steering & Suspension',
    ].join('\n');
    const svcExec = await ownerAgent.post('/api/imports/execute').send({
      entityType: 'services',
      filename: 'multan-services.csv',
      csvText: svcCsv,
      confirmed: true,
    });
    expect(svcExec.status).toBe(201);
    expect(svcExec.body.createdCount).toBe(2);

    const histRes = await ownerAgent.get('/api/imports/history');
    expect(histRes.status).toBe(200);
    expect(histRes.body.items.length).toBe(4);

    // Export imported customers cleanly
    const expCustRes = await ownerAgent.get('/api/imports/export/customers');
    expect(expCustRes.status).toBe(200);
    expect(expCustRes.text).toContain('Faisal Mehmood (Test)');

    // 3. Day 1: Car repair booking + conflict check -> convert to job card
    const mechId = mechLogin.body.user.id as number;
    const custList = await advisorAgent.get('/api/customers?search=Faisal');
    const faisalId = custList.body.items[0].id as number;
    const vehList = await advisorAgent.get(`/api/vehicles?customerId=${faisalId}`);
    const corollaId = vehList.body.items[0].id as number;

    const slotStart = nextOpenWeekdaySlotIso(1, 10);
    const slotEnd = new Date(new Date(slotStart).getTime() + 60 * 60 * 1000).toISOString();
    const book1 = await advisorAgent.post('/api/appointments').send({
      customer_id: faisalId,
      vehicle_id: corollaId,
      assigned_mechanic_id: mechId,
      service_type: 'Steering & Suspension Overhaul',
      scheduled_start: slotStart,
      scheduled_end: slotEnd,
    });
    expect(book1.status).toBe(201);

    const bookConflict = await advisorAgent.post('/api/appointments').send({
      customer_id: faisalId,
      vehicle_id: corollaId,
      assigned_mechanic_id: mechId,
      service_type: 'Oil Change',
      scheduled_start: slotStart,
      scheduled_end: slotEnd,
    });
    expect(bookConflict.status).toBe(409);

    const job1Res = await advisorAgent
      .post(`/api/appointments/${book1.body.appointment.id}/convert`)
      .send({ assigned_mechanic_id: mechId, odometer_reading: 84500 });
    expect(job1Res.status).toBe(201);
    const job1Id = job1Res.body.job.id as number;

    // 4. Day 2: Walk-in customer via one-step quick-walkin (Sadia / City or new walk-in)
    const walkinRes = await advisorAgent.post('/api/customers/quick-walkin').send({
      customer_name: 'Raza Gillani (Test)',
      customer_phone: '0333-0001122',
      whatsapp_opt_in: false, // opted out of WhatsApp messages!
      registration_number: 'MNA-19-8877',
      make: 'Suzuki',
      model: 'Alto VXR',
      vehicle_type: 'car',
      current_mileage: 51200,
      repair_category: 'Brakes',
      customer_complaints: 'Front brake noise & vibration',
      assigned_mechanic_id: mechId,
    });
    expect(walkinRes.status).toBe(201);
    const job2Id = walkinRes.body.jobCard.job.id as number;

    // 5. Mechanic inspects job1, updates notes, adds labour, encounters parts shortage
    expect((await mechAgent.patch(`/api/job-cards/${job1Id}`).send({
      inspection_findings: 'Brake pads at 1mm, lower bushes worn',
      repair_notes: 'Replace front brake pad set',
    })).status).toBe(200);

    await mechAgent.post(`/api/job-cards/${job1Id}/labour`).send({
      description: 'Steering & Suspension Overhaul',
      hours: 2,
      amount_paisa: pkrToPaisa(3500),
    });

    const partsList = await ownerAgent.get('/api/inventory');
    const padItem = partsList.body.items.find((i: { sku: string }) => i.sku === 'AW-PAD-COR');
    expect(padItem.quantity_on_hand).toBe(1);

    // Attempt to consume 2 pads when stock is 1 -> 409 INSUFFICIENT_STOCK
    const shortageRes = await mechAgent.post(`/api/job-cards/${job1Id}/parts`).send({
      inventory_item_id: padItem.id,
      quantity: 2,
    });
    expect(shortageRes.status).toBe(409);

    // Mechanic marks job1 as parts_pending, then owner purchases +2 pads
    await mechAgent.post(`/api/job-cards/${job1Id}/status`).send({ status: 'parts_pending' });
    const dashPartsPending = await ownerAgent.get('/api/dashboard/overview');
    expect(dashPartsPending.body.kpis.awaitingParts).toBe(1);

    await ownerAgent.post(`/api/inventory/${padItem.id}/purchase`).send({
      quantity: 2,
      unit_cost_paisa: pkrToPaisa(4200),
      supplier_name: 'Multan Auto Traders (Test)',
    });
    const issuedPart = await mechAgent.post(`/api/job-cards/${job1Id}/parts`).send({
      inventory_item_id: padItem.id,
      quantity: 1,
    });
    expect(issuedPart.status).toBe(201);

    // 6. Day 3: Estimate -> Customer Rejection -> Revised Estimate -> Customer Approval
    const est1 = await advisorAgent
      .post(`/api/job-cards/${job1Id}/estimates`)
      .send({ discount_paisa: 0, send_immediately: true });
    expect(est1.status).toBe(201);

    const rejectRes = await request(app)
      .post(`/api/public/estimates/${est1.body.estimate.approval_token}/respond`)
      .send({ decision: 'rejected', feedback: 'Please apply PKR 500 regular customer discount.' });
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.estimate.status).toBe('rejected');

    const est2 = await advisorAgent
      .post(`/api/job-cards/${job1Id}/estimates`)
      .send({ discount_paisa: pkrToPaisa(500), send_immediately: true });
    expect(est2.status).toBe(201);

    const approveRes = await request(app)
      .post(`/api/public/estimates/${est2.body.estimate.approval_token}/respond`)
      .send({ decision: 'approved', feedback: 'Approved with discount.' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.estimate.status).toBe('approved');

    // 7. Day 4: Complete both jobs & second visit for Faisal (to verify repeat customer reporting!)
    await mechAgent.post(`/api/job-cards/${job1Id}/status`).send({ status: 'ready_for_collection' });
    await advisorAgent.post(`/api/job-cards/${job1Id}/status`).send({ status: 'delivered' });

    await mechAgent.post(`/api/job-cards/${job2Id}/labour`).send({
      description: 'Periodic Oil & Filter Change',
      hours: 1,
      amount_paisa: pkrToPaisa(1800),
    });
    await mechAgent.post(`/api/job-cards/${job2Id}/status`).send({ status: 'ready_for_collection' });

    // Second job for Faisal so Faisal is a Repeat Customer (2+ visits)
    const oilItem = partsList.body.items.find((i: { sku: string }) => i.sku === 'AW-OIL-5W30');
    const job3Res = await advisorAgent.post('/api/job-cards').send({
      customer_id: faisalId,
      vehicle_id: corollaId,
      assigned_mechanic_id: mechId,
      repair_category: 'Oil Change',
      customer_complaints: 'Engine oil change',
    });
    const job3Id = job3Res.body.job.id as number;
    await advisorAgent.post(`/api/job-cards/${job3Id}/labour`).send({
      description: 'Periodic Oil & Filter Change',
      hours: 1,
      amount_paisa: pkrToPaisa(1800),
    });
    await advisorAgent.post(`/api/job-cards/${job3Id}/parts`).send({
      inventory_item_id: oilItem.id,
      quantity: 1,
    });
    await advisorAgent.post(`/api/job-cards/${job3Id}/status`).send({ status: 'delivered' });

    // Create a 35-day-old delivered job for Sadia's Honda City (MNA-21-2202) so 30-day retention triggers cleanly
    const sadiaVehRes = await advisorAgent.get('/api/vehicles?search=MNA-21-2202');
    const sadiaVeh = sadiaVehRes.body.items[0] as { id: number; customer_id: number };
    const job4Res = await advisorAgent.post('/api/job-cards').send({
      customer_id: sadiaVeh.customer_id,
      vehicle_id: sadiaVeh.id,
      assigned_mechanic_id: mechId,
      repair_category: 'Periodic Maintenance',
      customer_complaints: 'Previous month 10,000km service',
    });
    const job4Id = job4Res.body.job.id as number;
    await advisorAgent.post(`/api/job-cards/${job4Id}/status`).send({ status: 'delivered' });
    const created36d = new Date(Date.now() - 36 * 24 * 3600 * 1000).toISOString();
    const delivered35d = new Date(Date.now() - 35 * 24 * 3600 * 1000).toISOString();
    db.run('UPDATE job_cards SET created_at = ?, delivered_at = ? WHERE id = ?', [
      created36d,
      delivered35d,
      job4Id,
    ]);

    // Verify mechanic server-side RBAC restrictions & /api/ready schemaVersion 004
    const mechInvoices = await mechAgent.get('/api/invoices');
    expect(mechInvoices.status).toBe(403);
    const mechReassign = await mechAgent
      .patch(`/api/job-cards/${job3Id}`)
      .send({ assigned_mechanic_id: mechId });
    expect(mechReassign.status).toBe(403);
    const readyRes = await ownerAgent.get('/api/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.schemaVersion).toBe('004');

    // 8. Day 5: Cashier invoices job1, collects partial payment, leaves balance overdue
    const inv1Res = await cashierAgent.post(`/api/invoices/from-job/${job1Id}`).send({
      due_date: '2026-01-01', // intentionally overdue for automation verification
    });
    expect(inv1Res.status).toBe(201);
    const inv1Id = inv1Res.body.invoice.id as number;

    const partPay = await cashierAgent.post(`/api/invoices/${inv1Id}/payments`).send({
      amount_paisa: pkrToPaisa(4000),
      payment_method_code: 'cash',
      notes: 'Partial settlement',
    });
    expect(partPay.status).toBe(201);
    expect(partPay.body.invoiceDetail.invoice.balance_paisa).toBe(
      inv1Res.body.invoice.grand_total_paisa - pkrToPaisa(4000)
    );

    // 9. Invoice & mark job2 with due date in past so overdue invoice + Urdu automation trigger,
    //    AND verify customer opted out of WhatsApp (job2 customer) gets NO whatsapp_url!
    const inv2Res = await cashierAgent.post(`/api/invoices/from-job/${job2Id}`).send({
      due_date: '2026-01-01',
    });
    expect(inv2Res.status).toBe(201);

    const engine = createAutomationEngine(db);
    await engine.runAllEnabled(1, 'manual', new Date());

    const notifRes = await ownerAgent.get('/api/automations/notifications');
    const items = notifRes.body.items as Array<{
      rule_key: string;
      title: string;
      entity_id: number;
      whatsapp_url: string | null;
    }>;

    // Overdue invoice #1 (consented) has Urdu-friendly WhatsApp link; #2 (opted out) has null!
    const overdue1 = items.find(
      (n) => n.rule_key === 'outstanding_invoice' && n.entity_id === inv1Id
    );
    const overdue2 = items.find(
      (n) => n.rule_key === 'outstanding_invoice' && n.entity_id === inv2Res.body.invoice.id
    );
    expect(overdue1).toBeDefined();
    expect(decodeURIComponent(overdue1?.whatsapp_url || '')).toContain('baqaya raqam');
    expect(overdue2).toBeDefined();
    expect(overdue2?.whatsapp_url).toBeNull();

    // 30-day repeat-service follow-up alert created
    expect(items.some((n) => n.rule_key === 'service_retention')).toBe(true);

    // 10. Verify Phase 20 Dashboard & Reports accuracy
    const dashFinal = await ownerAgent.get('/api/dashboard/overview');
    expect(dashFinal.body.kpis.todaysCollectedPaisa).toBe(pkrToPaisa(4000));
    expect(dashFinal.body.kpis.monthlyCollectedPaisa).toBe(pkrToPaisa(4000));

    const reportFinal = await ownerAgent.get('/api/reports/summary');
    expect(reportFinal.body.summary.completedJobsCount).toBeGreaterThanOrEqual(3);
    expect(reportFinal.body.repeatCustomers.length).toBe(1);
    expect(reportFinal.body.repeatCustomers[0].name).toContain('Faisal');
    expect(reportFinal.body.mechanicWorkload.length).toBe(1);
    expect(reportFinal.body.mostFrequentServices.length).toBeGreaterThanOrEqual(2);

    // 11. SQLite Backup & Restore verification at end of week
    const bkpRes = await ownerAgent.post('/api/backups').send({});
    expect(bkpRes.status).toBe(201);
    const bkpFile = bkpRes.body.backup.filename as string;

    // Mutate after backup
    await ownerAgent.post('/api/customers').send({ name: 'After Backup Test', phone: '0300-5559999' });

    const rstRes = await ownerAgent
      .post(`/api/backups/${encodeURIComponent(bkpFile)}/restore`)
      .send({ confirmation: 'RESTORE' });
    expect(rstRes.status).toBe(200);
    expect(rstRes.body.integrity.ok).toBe(true);

    const afterRestoreSearch = await ownerAgent.get('/api/customers?search=After%20Backup');
    expect(afterRestoreSearch.body.items.length).toBe(0);
    const faisalRestored = await ownerAgent.get('/api/customers?search=Faisal');
    expect(faisalRestored.body.items.length).toBe(1);
  });
});
