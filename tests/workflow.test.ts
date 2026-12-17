import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/server/app.js';
import { createAutomationEngine } from '../src/server/automation/engine.js';
import { NodeSqliteDriver } from '../src/server/db/driver.js';
import { runMigrations } from '../src/server/db/migrator.js';
import { seedDemoDatabase } from '../src/server/db/seed.js';
import { pkrToPaisa } from '../src/shared/money.js';

function nextOpenWeekdaySlotIso(daysAhead = 2, hourPkt = 11): string {
  const d = new Date(Date.now() + daysAhead * 24 * 3600 * 1000);
  // Skip Sunday weekly holiday
  if (d.getUTCDay() === 0) {
    d.setUTCDate(d.getUTCDate() + 1);
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(hourPkt).padStart(2, '0');
  return new Date(`${yyyy}-${mm}-${dd}T${hh}:00:00+05:00`).toISOString();
}

describe('GarageFlow full business workflow, RBAC, automation & integrity tests', () => {
  let db: NodeSqliteDriver;
  let workshopId: number;

  beforeEach(async () => {
    db = new NodeSqliteDriver(':memory:');
    runMigrations(db);
    workshopId = await seedDemoDatabase(db);
  });

  afterEach(() => {
    db.close();
  });

  it('completes the full acceptance workflow end-to-end without rounding or stock bugs', async () => {
    const app = createApp(db, { loginRateLimitMax: 50 });
    const ownerAgent = request.agent(app);

    // 1. Login as owner
    const loginRes = await ownerAgent
      .post('/api/auth/login')
      .send({ email: 'owner@garageflow.demo', password: 'DemoPassword123!' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.role).toBe('owner');
    const cookies = loginRes.headers['set-cookie'];
    expect(cookies?.[0]).toContain('HttpOnly');
    ownerAgent.set('X-CSRF-Token', loginRes.body.csrfToken);

    // 2. Create a customer
    const custRes = await ownerAgent.post('/api/customers').send({
      name: 'Waqar Ahmed (Test)',
      phone: '0300-5551122',
      email: 'waqar.test@example.invalid',
      address: 'Wapda Town, Lahore',
    });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.customer.id as number;

    // 3. Register a vehicle for that customer
    const vehRes = await ownerAgent.post('/api/vehicles').send({
      customer_id: customerId,
      registration_number: 'LEJ-24-8899',
      make: 'Suzuki',
      model: 'GS 150',
      year: 2024,
      vehicle_type: 'motorcycle',
      engine_details: '150cc 4-Stroke',
      current_mileage: 4200,
    });
    expect(vehRes.status).toBe(201);
    const vehicleId = vehRes.body.vehicle.id as number;

    // Find a mechanic
    const teamRes = await ownerAgent.get('/api/team?role=mechanic');
    expect(teamRes.status).toBe(200);
    const mechanicId = teamRes.body.items[0].id as number;

    // 4. Book an appointment (open weekday slot)
    const startIso = nextOpenWeekdaySlotIso(4, 11);
    const endIso = new Date(new Date(startIso).getTime() + 60 * 60 * 1000).toISOString();
    const apptRes = await ownerAgent.post('/api/appointments').send({
      customer_id: customerId,
      vehicle_id: vehicleId,
      assigned_mechanic_id: mechanicId,
      service_type: 'Engine Tuning & Spark Plug Service',
      scheduled_start: startIso,
      scheduled_end: endIso,
    });
    expect(apptRes.status).toBe(201);
    const appointmentId = apptRes.body.appointment.id as number;

    // 4b. Verify booking conflict detection blocks overlapping mechanic slot
    const conflictRes = await ownerAgent.post('/api/appointments').send({
      customer_id: customerId,
      vehicle_id: vehicleId,
      assigned_mechanic_id: mechanicId,
      service_type: 'Another Job',
      scheduled_start: new Date(new Date(startIso).getTime() + 15 * 60 * 1000).toISOString(),
      scheduled_end: new Date(new Date(startIso).getTime() + 45 * 60 * 1000).toISOString(),
    });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.code).toBe('BOOKING_CONFLICT');

    // 5. Convert appointment into a job card & assign mechanic
    const convertRes = await ownerAgent
      .post(`/api/appointments/${appointmentId}/convert`)
      .send({ assigned_mechanic_id: mechanicId, odometer_reading: 4250 });
    expect(convertRes.status).toBe(201);
    const jobCardId = convertRes.body.job.id as number;
    expect(convertRes.body.job.job_number).toMatch(/^JC-\d{4}-\d{4}$/);

    // 6. Add labour and spare parts, verify inventory decrements
    const invBeforeRes = await ownerAgent.get('/api/inventory');
    const sparkPlug = invBeforeRes.body.items.find(
      (i: { sku: string }) => i.sku === 'SPK-NGK-CR7'
    );
    expect(sparkPlug).toBeDefined();
    const initialStock = sparkPlug.quantity_on_hand as number;

    const labourRes = await ownerAgent
      .post(`/api/job-cards/${jobCardId}/labour`)
      .send({ description: 'Carburetor & Valve Tuning', hours: 1, amount_paisa: pkrToPaisa(1200) });
    expect(labourRes.status).toBe(201);

    const partRes = await ownerAgent
      .post(`/api/job-cards/${jobCardId}/parts`)
      .send({ inventory_item_id: sparkPlug.id, quantity: 2 });
    expect(partRes.status).toBe(201);

    const invAfterRes = await ownerAgent.get(`/api/inventory/${sparkPlug.id}`);
    expect(invAfterRes.body.item.quantity_on_hand).toBe(initialStock - 2);
    expect(invAfterRes.body.movements[0].movement_type).toBe('job_consumption');
    expect(invAfterRes.body.movements[0].quantity_delta).toBe(-2);

    // 7. Generate an estimate (Labour 1200 + 2x750 = 2700; discount 200 -> taxable 2500; 16% tax = 400 -> 2900 PKR)
    const estRes = await ownerAgent
      .post(`/api/job-cards/${jobCardId}/estimates`)
      .send({ discount_paisa: pkrToPaisa(200), send_immediately: true });
    expect(estRes.status).toBe(201);
    expect(estRes.body.estimate.grand_total_paisa).toBe(pkrToPaisa(2900));
    const approvalToken = estRes.body.estimate.approval_token as string;

    // 8. Approve estimate through public customer link WITHOUT authentication
    const publicClient = request(app);
    const pubGet = await publicClient.get(`/api/public/estimates/${approvalToken}`);
    expect(pubGet.status).toBe(200);
    expect(pubGet.body.estimate.grand_total_paisa).toBe(pkrToPaisa(2900));

    const pubApprove = await publicClient
      .post(`/api/public/estimates/${approvalToken}/respond`)
      .send({ decision: 'approved', feedback: 'Please proceed before 5pm.' });
    expect(pubApprove.status).toBe(200);
    expect(pubApprove.body.estimate.status).toBe('approved');

    // Double response must be blocked cleanly
    const pubDouble = await publicClient
      .post(`/api/public/estimates/${approvalToken}/respond`)
      .send({ decision: 'rejected' });
    expect(pubDouble.status).toBe(409);

    // Verify job card moved to in_progress
    const jobAfterApproval = await ownerAgent.get(`/api/job-cards/${jobCardId}`);
    expect(jobAfterApproval.body.job.status).toBe('in_progress');

    // 9. Complete the job
    const completeRes = await ownerAgent
      .post(`/api/job-cards/${jobCardId}/status`)
      .send({ status: 'ready_for_collection', note: 'Road tested' });
    expect(completeRes.status).toBe(200);

    // 10. Generate invoice & record partial payment
    const invCreateRes = await ownerAgent.post(`/api/invoices/from-job/${jobCardId}`).send({});
    expect(invCreateRes.status).toBe(201);
    const invoiceId = invCreateRes.body.invoice.id as number;
    expect(invCreateRes.body.invoice.grand_total_paisa).toBe(pkrToPaisa(2900));

    const payRes = await ownerAgent.post(`/api/invoices/${invoiceId}/payments`).send({
      amount_paisa: pkrToPaisa(1500),
      payment_method_code: 'cash',
      notes: 'Advance collection',
    });
    expect(payRes.status).toBe(201);
    expect(payRes.body.invoiceDetail.invoice.status).toBe('partial');
    expect(payRes.body.invoiceDetail.invoice.paid_paisa).toBe(pkrToPaisa(1500));
    expect(payRes.body.invoiceDetail.invoice.balance_paisa).toBe(pkrToPaisa(1400));

    // Overpayment must be rejected
    const overPay = await ownerAgent.post(`/api/invoices/${invoiceId}/payments`).send({
      amount_paisa: pkrToPaisa(1500),
      payment_method_code: 'cash',
    });
    expect(overPay.status).toBe(400);

    // 11. Verify customer service history and outstanding balance
    const custDetail = await ownerAgent.get(`/api/customers/${customerId}`);
    expect(custDetail.status).toBe(200);
    expect(custDetail.body.customer.outstanding_balance_paisa).toBe(pkrToPaisa(1400));
    expect(custDetail.body.jobCards.length).toBe(1);
    expect(custDetail.body.invoices.length).toBe(1);

    // 12. Verify automation notifications & dashboard live stats
    const notifRes = await ownerAgent.get('/api/automations/notifications');
    expect(notifRes.status).toBe(200);
    expect(
      notifRes.body.items.some((n: { rule_key: string; title: string }) =>
        n.title.includes('EST-') && n.title.includes('approved')
      )
    ).toBe(true);

    const dashRes = await ownerAgent.get('/api/dashboard/overview');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.kpis.totalCollectedPaisa).toBeGreaterThan(0);
    expect(dashRes.body.kpis.outstandingPaymentsPaisa).toBeGreaterThanOrEqual(pkrToPaisa(1400));
  });

  it('enforces authentication, session revocation, rate limiting, and role permissions', async () => {
    const app = createApp(db, { loginRateLimitMax: 3 });

    // Unauthenticated request denied
    const unauth = await request(app).get('/api/customers');
    expect(unauth.status).toBe(401);

    // Invalid login returns 401 and triggers rate limiter on 4th try
    for (let i = 0; i < 3; i += 1) {
      const bad = await request(app)
        .post('/api/auth/login')
        .send({ email: 'owner@garageflow.demo', password: 'wrong' });
      expect(bad.status).toBe(401);
    }
    const limited = await request(app)
      .post('/api/auth/login')
      .send({ email: 'owner@garageflow.demo', password: 'wrong' });
    expect(limited.status).toBe(429);

    // Separate app instance for clean RBAC checks
    const rbacApp = createApp(db, { loginRateLimitMax: 20 });
    const mechAgent = request.agent(rbacApp);
    const mechLogin = await mechAgent
      .post('/api/auth/login')
      .send({ email: 'mechanic@garageflow.demo', password: 'DemoPassword123!' });
    expect(mechLogin.status).toBe(200);
    mechAgent.set('X-CSRF-Token', mechLogin.body.csrfToken);

    // Mechanic cannot create team members, update settings, view financial ledger, or record payments
    expect((await mechAgent.post('/api/team').send({})).status).toBe(403);
    expect((await mechAgent.patch('/api/settings/workshop').send({ name: 'X' })).status).toBe(403);
    expect((await mechAgent.get('/api/invoices')).status).toBe(403);
    expect(
      (
        await mechAgent.post('/api/invoices/1/payments').send({
          amount_paisa: 100,
          payment_method_code: 'cash',
        })
      ).status
    ).toBe(403);

    // Cashier can record payments but cannot adjust inventory or edit automation rules
    const cashierAgent = request.agent(rbacApp);
    const cashierLogin = await cashierAgent
      .post('/api/auth/login')
      .send({ email: 'cashier@garageflow.demo', password: 'DemoPassword123!' });
    cashierAgent.set('X-CSRF-Token', cashierLogin.body.csrfToken);
    expect(
      (
        await cashierAgent
          .patch('/api/automations/rules/low_stock_detection')
          .send({ is_enabled: false })
      ).status
    ).toBe(403);
    expect(
      (await cashierAgent.post('/api/inventory/1/adjust').send({ quantity_delta: -1, note: 'x' }))
        .status
    ).toBe(403);

    // Session revocation on logout
    await cashierAgent.post('/api/auth/logout');
    expect((await cashierAgent.get('/api/auth/me')).status).toBe(401);
  });

  it('prevents negative inventory, duplicate automation alerts, invalid forms, and unsafe customer delete', async () => {
    const app = createApp(db);
    const ownerAgent = request.agent(app);
    const loginRes = await ownerAgent
      .post('/api/auth/login')
      .send({ email: 'owner@garageflow.demo', password: 'DemoPassword123!' });
    ownerAgent.set('X-CSRF-Token', loginRes.body.csrfToken);

    // Invalid form payload -> 400 validation error
    const badCustomer = await ownerAgent.post('/api/customers').send({ name: 'A', phone: '1' });
    expect(badCustomer.status).toBe(400);
    expect(badCustomer.body.code).toBe('VALIDATION_ERROR');

    // Negative inventory blocked on job card part consumption
    const invRes = await ownerAgent.get('/api/inventory');
    const lowItem = invRes.body.items.find((i: { sku: string }) => i.sku === 'CLT-YBR-125');
    const jobsRes = await ownerAgent.get('/api/job-cards');
    const jobId = jobsRes.body.items[0].id as number;

    const overConsume = await ownerAgent
      .post(`/api/job-cards/${jobId}/parts`)
      .send({ inventory_item_id: lowItem.id, quantity: lowItem.quantity_on_hand + 10 });
    expect(overConsume.status).toBe(409);
    expect(overConsume.body.code).toBe('INSUFFICIENT_STOCK');

    // Duplicate automation run does not create duplicate notifications
    const engine = createAutomationEngine(db);
    const firstRun = await engine.runAllEnabled(workshopId, 'manual', new Date());
    const secondRun = await engine.runAllEnabled(workshopId, 'manual', new Date());
    const totalCreatedSecond = secondRun.reduce((acc, r) => acc + r.notificationsCreated, 0);
    expect(firstRun.every((r) => r.status === 'success')).toBe(true);
    expect(totalCreatedSecond).toBe(0);

    // Customer with vehicles/invoices cannot be deleted
    const custs = await ownerAgent.get('/api/customers');
    const firstCustId = custs.body.items[0].id as number;
    const delRes = await ownerAgent.delete(`/api/customers/${firstCustId}`);
    expect(delRes.status).toBe(409);

    // Public booking without authentication works during operating hours on open weekday
    const pubBook = await request(app)
      .post('/api/public/appointments')
      .send({
        customer_name: 'Public Walkin',
        customer_phone: '0333-1112233',
        vehicle_summary: 'Honda CG 125 (LEZ-22-111)',
        vehicle_type: 'motorcycle',
        service_type: 'General Tuning',
        scheduled_start: nextOpenWeekdaySlotIso(3, 12),
      });
    expect(pubBook.status).toBe(201);
    expect(pubBook.body.appointment.status).toBe('requested');

    // CSV export works cleanly
    const csvRes = await ownerAgent.get('/api/reports/export.csv?kind=invoices');
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('INV-2026-0001');
  });
});
