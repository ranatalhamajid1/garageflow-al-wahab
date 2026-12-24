import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pkrToPaisa } from '../../shared/money.js';
import { addDaysToDateString, karachiDateString } from '../../shared/time.js';
import { createAutomationEngine, ensureDefaultAutomationRules } from '../automation/engine.js';
import { isDemoModeAllowed } from '../config.js';
import { hashPassword, hashToken } from '../crypto.js';
import { AppError } from '../errors.js';
import { NodeSqliteDriver, type DatabaseDriver } from './driver.js';
import { runMigrations } from './migrator.js';

dotenv.config();

export const DEMO_USERS = [
  {
    name: 'Tariq Mahmood (Demo Owner)',
    email: 'owner@garageflow.demo',
    phone: '0300-0000001',
    role: 'owner' as const,
    password: 'DemoPassword123!',
  },
  {
    name: 'Sana Ullah (Demo Advisor)',
    email: 'advisor@garageflow.demo',
    phone: '0300-0000002',
    role: 'service_advisor' as const,
    password: 'DemoPassword123!',
  },
  {
    name: 'Ustad Bilal Raza (Demo Mechanic)',
    email: 'mechanic@garageflow.demo',
    phone: '0300-0000003',
    role: 'mechanic' as const,
    password: 'DemoPassword123!',
  },
  {
    name: 'Kamran Ali (Demo Bike Mechanic)',
    email: 'bike-tech@garageflow.demo',
    phone: '0300-0000004',
    role: 'mechanic' as const,
    password: 'DemoPassword123!',
  },
  {
    name: 'Faisal Qureshi (Demo Cashier)',
    email: 'cashier@garageflow.demo',
    phone: '0300-0000005',
    role: 'cashier' as const,
    password: 'DemoPassword123!',
  },
];

/** Phone and hours as given by the project owner. Both public pages and the booking check use them. */
const WORKSHOP_PHONE = '+92 333 6191567';
const WORKSHOP_HOURS = JSON.stringify(
  Object.fromEntries(
    ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [day, { open: '11:00', close: '21:00' }])
  )
);

/**
 * Labour rates in PKR, set no higher than the middle of published market ranges.
 * Sources and ranges: docs/pilot/al-wahab/MARKET_RATES.md
 */
const RATE = {
  oilService: 800,
  bikeTuning: 700,
  brakes: 2800,
  scanAndThrottle: 1800,
  acGas: 4000,
  suspension: 3000,
  alignment: 3000,
  chainAndBrake: 600,
} as const;

export async function seedDemoDatabase(db: DatabaseDriver): Promise<number> {
  const now = new Date();
  const todayStr = karachiDateString(now);

  const workshopId = db.transaction(() => {
    const wRes = db.run(
      `INSERT INTO workshops (
        name, city, address, phone, whatsapp_phone, google_maps_url, email, tax_label, tax_rate_bps,
        currency, timezone, job_prefix, invoice_prefix, estimate_prefix,
        invoice_due_days, brand_tagline, supports_motorcycles, profile_verified_by_owner,
        onboarding_completed, is_demo, operating_hours_json, weekly_holidays_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Powered by GarageFlow', 1, 1, 1, 1, ?, ?)`,
      [
        'Al Wahab Workshop (Demo)',
        'Multan',
        '5CMR+3HF, Railway Colony / Jalilabad Colony, Multan (Sample Demo Data)',
        WORKSHOP_PHONE,
        WORKSHOP_PHONE,
        'https://maps.app.goo.gl/sm1PARwYe7PqCiak9',
        'service@alwahab-demo.invalid',
        'PST',
        1600,
        'PKR',
        'Asia/Karachi',
        'JC',
        'INV',
        'EST',
        7,
        WORKSHOP_HOURS,
        '["friday"]', // as on the workshop's Google Maps listing, 24 December 2026
      ]
    );
    const wId = Number(wRes.lastInsertRowid);

    // Payment methods
    const methods = [
      ['cash', 'Cash Counter', 'Payable at workshop cash desk'],
      ['bank_transfer', 'Bank Transfer (IBFT)', 'Meezan Bank Demo IBAN PK00MEZN0000000000000000'],
      ['jazzcash', 'JazzCash / Easypaisa', 'Demo Merchant Till 00000'],
      ['card', 'POS Debit / Credit Card', 'Workshop counter POS terminal'],
    ];
    for (const [code, name, instructions] of methods) {
      db.run(
        `INSERT INTO payment_methods (workshop_id, code, name, instructions, is_active)
         VALUES (?, ?, ?, ?, 1)`,
        [wId, code, name, instructions]
      );
    }

    // Staff team
    const userIds: Record<string, number> = {};
    for (const u of DEMO_USERS) {
      const uRes = db.run(
        `INSERT INTO users (workshop_id, name, email, phone, role, password_hash, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 1)`,
        [wId, u.name, u.email, u.phone, u.role, hashPassword(u.password)]
      );
      userIds[u.email] = Number(uRes.lastInsertRowid);
    }
    const ownerId = userIds['owner@garageflow.demo'];
    const advisorId = userIds['advisor@garageflow.demo'];
    const carMechId = userIds['mechanic@garageflow.demo'];
    const bikeMechId = userIds['bike-tech@garageflow.demo'];
    const cashierId = userIds['cashier@garageflow.demo'];

    // Services catalog (labour only, except AC which includes the gas)
    const servicesData = [
      ['Periodic Engine Oil & Filter Service', 'Periodic Maintenance', 'car', RATE.oilService, 60, 'Full synthetic or mineral oil drain & OEM filter replacement'],
      ['Motorcycle Tuning & Oil Change', 'Motorcycle Service', 'motorcycle', RATE.bikeTuning, 45, 'Spark plug, tappet, carburetor & 4T oil service'],
      ['Front & Rear Brake Pad Overhaul', 'Brakes', 'car', RATE.brakes, 90, 'Pads on all four wheels, rotor check & caliper cleaning'],
      ['Computerized EFI Scanning & Throttle Clean', 'Diagnostics', 'car', RATE.scanAndThrottle, 60, 'OBD-II fault code scan, sensor check & throttle body service'],
      ['AC Gas Recharge & Condenser Flush', 'AC & Cooling', 'car', RATE.acGas, 90, 'R-134a gas included, with leak pressure test and vacuum'],
      ['Steering & Suspension Overhaul', 'Suspension', 'car', RATE.suspension, 120, 'Lower arm bushes, ball joints, shocks & steering rack inspection'],
      ['Wheel Alignment & Balancing', 'Suspension', 'car', RATE.alignment, 60, 'Four-wheel camber, caster, toe alignment & wheel balance'],
      ['Chain Sprocket & Drum Brake Service', 'Motorcycle Service', 'motorcycle', RATE.chainAndBrake, 45, 'Chain adjustment, rear brake shoe cleaning & lubrication'],
    ] as const;

    const serviceIds: number[] = [];
    for (const [name, cat, vType, pkr, mins, desc] of servicesData) {
      const sRes = db.run(
        `INSERT INTO services_catalog (
          workshop_id, name, category, vehicle_type, default_labour_paisa, estimated_minutes, description, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [wId, name, cat, vType, pkrToPaisa(pkr), mins, desc]
      );
      serviceIds.push(Number(sRes.lastInsertRowid));
    }

    // Fictional Pakistani Demo Customers (Multan)
    const customersData = [
      ['Hamza Siddiqui (Demo)', '0300-0000101', 'hamza.demo@example.invalid', 'Model Town Block C, Multan'],
      ['Ayesha Farooq (Demo)', '0321-0000102', 'ayesha.demo@example.invalid', 'Cantt Avenue, Multan'],
      ['Usman Ghani (Demo)', '0333-0000103', null, 'Shah Rukn-e-Alam Colony, Multan'],
      ['Zainab Tariq (Demo)', '0345-0000104', 'zainab.demo@example.invalid', 'Gulgasht Colony, Multan'],
      ['Saad Rasheed (Demo)', '0312-0000105', null, 'Bosan Road, Multan'],
      ['Noman Akram (Demo)', '0301-0000106', 'noman.demo@example.invalid', 'New Multan'],
    ] as const;

    const customerIds: number[] = [];
    for (const [name, phone, email, address] of customersData) {
      const cRes = db.run(
        `INSERT INTO customers (workshop_id, name, phone, email, address, notes)
         VALUES (?, ?, ?, ?, ?, 'Demo customer record')`,
        [wId, name, phone, email, address]
      );
      customerIds.push(Number(cRes.lastInsertRowid));
    }

    // Vehicles (Cars & Motorcycles - synthetic Multan plates)
    const vehiclesData = [
      [customerIds[0], 'MNA-21-4812', 'Honda', 'Civic Oriel', 2021, 'car', '1.8L i-VTEC', 64200, 'White'],
      [customerIds[0], 'MNB-23-707', 'Honda', 'CD 70', 2023, 'motorcycle', '70cc 4-Stroke', 11400, 'Red'],
      [customerIds[1], 'MNC-20-9034', 'Toyota', 'Corolla Altis', 2020, 'car', '1.6L Dual VVT-i', 78500, 'Silver'],
      [customerIds[2], 'MND-22-1190', 'Suzuki', 'Alto VXR', 2022, 'car', '660cc R06A', 41800, 'Graphite'],
      [customerIds[3], 'MNE-19-5521', 'Suzuki', 'Cultus VXL', 2019, 'car', '1.0L K10B', 92100, 'Blue'],
      [customerIds[4], 'MNF-22-318', 'Yamaha', 'YBR 125G', 2022, 'motorcycle', '125cc SOHC', 18900, 'Matte Black'],
      [customerIds[5], 'MNG-18-6640', 'Honda', 'City Aspire', 2018, 'car', '1.5L i-VTEC', 105400, 'Silver'],
    ] as const;

    const vehicleIds: number[] = [];
    for (const [custId, reg, make, model, year, vType, engine, mileage, color] of vehiclesData) {
      const vRes = db.run(
        `INSERT INTO vehicles (
          workshop_id, customer_id, registration_number, make, model, year,
          vehicle_type, engine_details, current_mileage, color
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [wId, custId, reg, make, model, year, vType, engine, mileage, color]
      );
      vehicleIds.push(Number(vRes.lastInsertRowid));
    }

    // Spare parts inventory (3 intentionally low/at reorder)
    const partsData = [
      ['OIL-5W30-4L', 'Havoline ProDS 5W-30 (4L)', 'Lubricants', 'Honda / Toyota Cars', 'can', 6800, 8400, 14, 5, 'Al-Madina Lubricants Multan (Demo)', '0300-0000201'],
      ['OIL-20W50-1L', 'Atlas Honda 4T Engine Oil (0.7L)', 'Lubricants', 'Honda CD 70 / CG 125', 'bottle', 950, 1250, 4, 8, 'Multan Bike Spares (Demo)', '0300-0000202'],
      ['FLT-HON-01', 'Genuine Oil Filter (Honda Civic/City)', 'Filters', 'Honda Civic / City', 'pcs', 1100, 1650, 18, 6, 'Abdali Auto Parts Multan (Demo)', '0300-0000203'],
      ['FLT-SUZ-660', 'Suzuki Alto 660cc Air Filter', 'Filters', 'Suzuki Alto VXR', 'pcs', 950, 1450, 3, 5, 'Abdali Auto Parts Multan (Demo)', '0300-0000203'],
      ['BRK-ALTIS-F', 'Toyota Corolla Front Brake Pads Set', 'Brakes', 'Toyota Corolla 2015-2023', 'set', 4800, 6800, 7, 3, 'Nawan Shehr Brake House (Demo)', '0300-0000204'],
      ['SPK-NGK-CR7', 'NGK Spark Plug CR7HSA', 'Ignition', '70cc / 125cc Motorcycles', 'pcs', 480, 750, 22, 10, 'Multan Bike Spares (Demo)', '0300-0000202'],
      ['CLT-YBR-125', 'Yamaha YBR 125 Clutch Plate Kit', 'Transmission', 'Yamaha YBR 125 / 125G', 'kit', 2400, 3400, 2, 4, 'Multan Bike Spares (Demo)', '0300-0000202'],
      ['AC-R134A-CAN', 'R-134a AC Refrigerant Service Charge', 'AC & Cooling', 'Cars', 'unit', 1600, 2600, 9, 4, 'CoolTech Multan (Demo)', '0300-0000205'],
      ['SUS-BUSH-CIV', 'Civic Front Lower Arm Bush Pair', 'Suspension', 'Honda Civic 2016-2022', 'pair', 3200, 4600, 6, 2, 'Abdali Auto Parts Multan (Demo)', '0300-0000203'],
      ['CHN-CD70-KIT', 'Honda CD 70 Chain Sprocket Kit', 'Transmission', 'Honda CD 70', 'kit', 1750, 2500, 10, 4, 'Multan Bike Spares (Demo)', '0300-0000202'],
    ] as const;

    const partIds: number[] = [];
    for (const [sku, name, cat, compat, unit, cost, sell, qty, reorder, sup, supPhone] of partsData) {
      const pRes = db.run(
        `INSERT INTO inventory_items (
          workshop_id, sku, name, category, vehicle_compatibility, unit,
          purchase_cost_paisa, selling_price_paisa, quantity_on_hand, reorder_level,
          supplier_name, supplier_phone, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        [wId, sku, name, cat, compat, unit, pkrToPaisa(cost), pkrToPaisa(sell), qty, reorder, sup, supPhone]
      );
      const pId = Number(pRes.lastInsertRowid);
      partIds.push(pId);
      db.run(
        `INSERT INTO stock_movements (
          workshop_id, inventory_item_id, movement_type, quantity_delta, balance_after,
          unit_cost_paisa, reference_type, supplier_name, note, created_by_user_id
        ) VALUES (?, ?, 'initial', ?, ?, ?, 'demo_seed', ?, 'Demo initial stock', ?)`,
        [wId, pId, qty, qty, pkrToPaisa(cost), sup, ownerId]
      );
    }

    // Appointments (today + upcoming + public request)
    const in1h = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
    const in2h = new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
    const in90m = new Date(now.getTime() + 90 * 60 * 1000).toISOString();
    const in150m = new Date(now.getTime() + 150 * 60 * 1000).toISOString();
    const in20h = new Date(now.getTime() + 20 * 60 * 60 * 1000).toISOString();
    const in21h = new Date(now.getTime() + 21 * 60 * 60 * 1000).toISOString();
    const tomorrowMid = `${addDaysToDateString(todayStr, 1)}T09:00:00.000Z`;
    const tomorrowMidEnd = `${addDaysToDateString(todayStr, 1)}T10:30:00.000Z`;

    db.run(
      `INSERT INTO appointments (
        workshop_id, customer_id, vehicle_id, assigned_mechanic_id, service_id,
        service_type, customer_name, customer_phone, customer_email,
        vehicle_summary, vehicle_type, scheduled_start, scheduled_end,
        expected_completion_at, status, is_walk_in, source, notes, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 0, 'staff', 'Customer requested 5W-30 synthetic oil', ?)`,
      [
        wId,
        customerIds[0],
        vehicleIds[0],
        carMechId,
        serviceIds[0],
        'Periodic Engine Oil & Filter Service',
        customersData[0][0],
        customersData[0][1],
        customersData[0][2],
        'Honda Civic Oriel (MNA-21-4812)',
        'car',
        in1h,
        in2h,
        in2h,
        advisorId,
      ]
    );

    db.run(
      `INSERT INTO appointments (
        workshop_id, customer_id, vehicle_id, assigned_mechanic_id, service_id,
        service_type, customer_name, customer_phone, customer_email,
        vehicle_summary, vehicle_type, scheduled_start, scheduled_end,
        expected_completion_at, status, is_walk_in, source, notes, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 0, 'staff', 'Routine bike tuning', ?)`,
      [
        wId,
        customerIds[0],
        vehicleIds[1],
        bikeMechId,
        serviceIds[1],
        'Motorcycle Tuning & Oil Change',
        customersData[0][0],
        customersData[0][1],
        customersData[0][2],
        'Honda CD 70 (MNB-23-707)',
        'motorcycle',
        in90m,
        in150m,
        in150m,
        advisorId,
      ]
    );

    db.run(
      `INSERT INTO appointments (
        workshop_id, customer_id, vehicle_id, assigned_mechanic_id, service_id,
        service_type, customer_name, customer_phone, customer_email,
        vehicle_summary, vehicle_type, scheduled_start, scheduled_end,
        expected_completion_at, status, is_walk_in, source, notes, created_by_user_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', 0, 'staff', 'AC cooling weak in afternoon traffic', ?)`,
      [
        wId,
        customerIds[3],
        vehicleIds[4],
        carMechId,
        serviceIds[4],
        'AC Gas Recharge & Condenser Flush',
        customersData[3][0],
        customersData[3][1],
        customersData[3][2],
        'Suzuki Cultus VXL (MNE-19-5521)',
        'car',
        in20h,
        in21h,
        in21h,
        advisorId,
      ]
    );

    // Public booking request waiting confirmation
    db.run(
      `INSERT INTO appointments (
        workshop_id, service_id, service_type, customer_name, customer_phone,
        customer_email, vehicle_summary, vehicle_type, scheduled_start, scheduled_end,
        expected_completion_at, status, is_walk_in, source, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'car', ?, ?, ?, 'requested', 0, 'public_web', 'Submitted via public booking link')`,
      [
        wId,
        serviceIds[3],
        'Computerized EFI Scanning & Throttle Clean',
        'Bilal Khawaja (Demo Web Request)',
        '0300-0000199',
        'webguest.demo@example.invalid',
        'Toyota Yaris ATIV 2021 (MNH-21-912)',
        tomorrowMid,
        tomorrowMidEnd,
        tomorrowMidEnd,
      ]
    );

    // Active & historical Job Cards
    const fiveHoursAgo = new Date(now.getTime() - 5 * 3600000).toISOString();
    const thirtyHoursAgo = new Date(now.getTime() - 30 * 3600000).toISOString();
    const thirtyFiveDaysAgo = new Date(now.getTime() - 35 * 24 * 3600000).toISOString();
    const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 3600000).toISOString();

    // Job 1: In Progress (Corolla brake & service)
    const jc1 = Number(
      db.run(
        `INSERT INTO job_cards (
          workshop_id, job_number, customer_id, vehicle_id, assigned_mechanic_id,
          service_advisor_id, status, repair_category, customer_complaints,
          inspection_findings, repair_notes, odometer_reading, estimated_completion_at
        ) VALUES (?, 'JC-2026-0001', ?, ?, ?, ?, 'in_progress', 'Brakes',
                  'Squeaking sound from front wheels on braking',
                  'Front pads worn to 2mm; rotors smooth',
                  'Replacing front pad set and cleaning calipers', 78500, ?)`,
        [wId, customerIds[1], vehicleIds[2], carMechId, advisorId, in2h]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO job_card_labour (job_card_id, service_id, description, hours, amount_paisa, created_by_user_id)
       VALUES (?, ?, 'Front & Rear Brake Pad Overhaul', 1.5, ?, ?)`,
      [jc1, serviceIds[2], pkrToPaisa(RATE.brakes), advisorId]
    );
    db.run(
      `INSERT INTO job_card_parts (
        job_card_id, inventory_item_id, sku_snapshot, part_name_snapshot,
        quantity, unit_cost_paisa, unit_price_paisa, line_total_paisa, added_by_user_id
      ) VALUES (?, ?, 'BRK-ALTIS-F', 'Toyota Corolla Front Brake Pads Set', 1, ?, ?, ?, ?)`,
      [jc1, partIds[4], pkrToPaisa(4800), pkrToPaisa(6800), pkrToPaisa(6800), advisorId]
    );
    db.run(
      `INSERT INTO job_card_events (job_card_id, event_type, description, actor_type, actor_name, actor_user_id)
       VALUES (?, 'created', 'Job card JC-2026-0001 opened and assigned to Ustad Bilal Raza.', 'user', ?, ?)`,
      [jc1, advisorId ? DEMO_USERS[1].name : 'Advisor', advisorId]
    );

    // Job 2: Awaiting Approval > 3 hours (Alto air filter + EFI + suspension)
    const jc2 = Number(
      db.run(
        `INSERT INTO job_cards (
          workshop_id, job_number, customer_id, vehicle_id, assigned_mechanic_id,
          service_advisor_id, status, repair_category, customer_complaints,
          inspection_findings, odometer_reading, awaiting_approval_since
        ) VALUES (?, 'JC-2026-0002', ?, ?, ?, ?, 'awaiting_approval', 'Diagnostics',
                  'Rough idling in traffic and poor fuel average',
                  'Throttle body carbon buildup and clogged air filter', 41800, ?)`,
        [wId, customerIds[2], vehicleIds[3], carMechId, advisorId, fiveHoursAgo]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO job_card_labour (job_card_id, service_id, description, hours, amount_paisa, created_by_user_id)
       VALUES (?, ?, 'Computerized EFI Scanning & Throttle Clean', 1, ?, ?)`,
      [jc2, serviceIds[3], pkrToPaisa(RATE.scanAndThrottle), advisorId]
    );
    db.run(
      `INSERT INTO job_card_parts (
        job_card_id, inventory_item_id, sku_snapshot, part_name_snapshot,
        quantity, unit_cost_paisa, unit_price_paisa, line_total_paisa, added_by_user_id
      ) VALUES (?, ?, 'FLT-SUZ-660', 'Suzuki Alto 660cc Air Filter', 1, ?, ?, ?, ?)`,
      [jc2, partIds[3], pkrToPaisa(950), pkrToPaisa(1450), pkrToPaisa(1450), advisorId]
    );
    const est2Subtotal = pkrToPaisa(RATE.scanAndThrottle + 1450);
    const est2Tax = Math.round((est2Subtotal * 1600) / 10000);
    const est2Total = est2Subtotal + est2Tax;
    const est2Expiry = new Date(now.getTime() + 14 * 24 * 3600000).toISOString();
    const est2Id = Number(
      db.run(
        `INSERT INTO estimates (
          workshop_id, estimate_number, job_card_id, approval_token, approval_token_hash, status,
          labour_total_paisa, parts_total_paisa, subtotal_paisa, discount_paisa,
          tax_rate_bps, tax_paisa, grand_total_paisa, notes, sent_at, expires_at, created_by_user_id
        ) VALUES (?, 'EST-2026-0001', ?, 'demo-approval-alto-2026', ?, 'sent',
                  ?, ?, ?, 0, 1600, ?, ?, 'Includes EFI scan and OEM air filter replacement', ?, ?, ?)`,
        [
          wId,
          jc2,
          hashToken('demo-approval-alto-2026'),
          pkrToPaisa(RATE.scanAndThrottle),
          pkrToPaisa(1450),
          est2Subtotal,
          est2Tax,
          est2Total,
          fiveHoursAgo,
          est2Expiry,
          advisorId,
        ]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO estimate_items (estimate_id, item_type, description, quantity, unit_price_paisa, line_total_paisa)
       VALUES (?, 'labour', 'Computerized EFI Scanning & Throttle Clean', 1, ?, ?),
              (?, 'part', 'Suzuki Alto 660cc Air Filter (FLT-SUZ-660)', 1, ?, ?)`,
      [est2Id, pkrToPaisa(RATE.scanAndThrottle), pkrToPaisa(RATE.scanAndThrottle), est2Id, pkrToPaisa(1450), pkrToPaisa(1450)]
    );
    db.run(
      `INSERT INTO job_card_events (job_card_id, event_type, description, actor_type, actor_name, actor_user_id)
       VALUES (?, 'estimate_sent', 'Estimate EST-2026-0001 sent to customer for approval.', 'user', ?, ?)`,
      [jc2, DEMO_USERS[1].name, advisorId]
    );

    // Job 3: Ready for Collection > 24 hours (Yamaha YBR 125G clutch repair) + partial invoice
    const jc3 = Number(
      db.run(
        `INSERT INTO job_cards (
          workshop_id, job_number, customer_id, vehicle_id, assigned_mechanic_id,
          service_advisor_id, status, repair_category, customer_complaints,
          inspection_findings, repair_notes, odometer_reading,
          actual_completion_at, ready_for_collection_since
        ) VALUES (?, 'JC-2026-0003', ?, ?, ?, ?, 'ready_for_collection', 'Transmission',
                  'Clutch slipping in 3rd and 4th gear',
                  'Worn friction plates; steel plates intact',
                  'Replaced clutch kit and adjusted cable play', 18900, ?, ?)`,
        [wId, customerIds[4], vehicleIds[5], bikeMechId, advisorId, thirtyHoursAgo, thirtyHoursAgo]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO job_card_labour (job_card_id, service_id, description, hours, amount_paisa, created_by_user_id)
       VALUES (?, ?, 'Clutch Plate & Pressure Plate Replacement', 1.5, ?, ?)`,
      [jc3, serviceIds[5], pkrToPaisa(1500), advisorId]
    );
    db.run(
      `INSERT INTO job_card_parts (
        job_card_id, inventory_item_id, sku_snapshot, part_name_snapshot,
        quantity, unit_cost_paisa, unit_price_paisa, line_total_paisa, added_by_user_id
      ) VALUES (?, ?, 'CLT-YBR-125', 'Yamaha YBR 125 Clutch Plate Kit', 1, ?, ?, ?, ?)`,
      [jc3, partIds[6], pkrToPaisa(2400), pkrToPaisa(3400), pkrToPaisa(3400), advisorId]
    );
    const inv3Sub = pkrToPaisa(4900);
    const inv3Tax = Math.round((inv3Sub * 1600) / 10000);
    const inv3Total = inv3Sub + inv3Tax;
    const inv3Paid = pkrToPaisa(2500);
    const inv3Bal = inv3Total - inv3Paid;
    const inv3Id = Number(
      db.run(
        `INSERT INTO invoices (
          workshop_id, invoice_number, job_card_id, customer_id, status,
          issue_date, due_date, labour_total_paisa, parts_total_paisa, subtotal_paisa,
          discount_paisa, tax_rate_bps, tax_paisa, grand_total_paisa, paid_paisa, balance_paisa,
          created_by_user_id
        ) VALUES (?, 'INV-2026-0001', ?, ?, 'partial', ?, ?, ?, ?, ?, 0, 1600, ?, ?, ?, ?, ?)`,
        [
          wId,
          jc3,
          customerIds[4],
          addDaysToDateString(todayStr, -1),
          addDaysToDateString(todayStr, 6),
          pkrToPaisa(1500),
          pkrToPaisa(3400),
          inv3Sub,
          inv3Tax,
          inv3Total,
          inv3Paid,
          inv3Bal,
          cashierId,
        ]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO payments (
        workshop_id, receipt_number, invoice_id, customer_id, amount_paisa,
        payment_method_code, payment_method_name, notes, paid_at, recorded_by_user_id
      ) VALUES (?, 'RCP-2026-0001', ?, ?, ?, 'cash', 'Cash Counter', 'Advance payment on bike repair', ?, ?)`,
      [wId, inv3Id, customerIds[4], inv3Paid, thirtyHoursAgo, cashierId]
    );
    db.run(
      `INSERT INTO job_card_events (job_card_id, event_type, description, actor_type, actor_name, actor_user_id)
       VALUES (?, 'ready', 'Job completed and awaiting customer pickup.', 'user', ?, ?)`,
      [jc3, DEMO_USERS[3].name, bikeMechId]
    );

    // Job 4: Delivered & Paid recently (Civic periodic service)
    const jc4 = Number(
      db.run(
        `INSERT INTO job_cards (
          workshop_id, job_number, customer_id, vehicle_id, assigned_mechanic_id,
          service_advisor_id, status, repair_category, customer_complaints,
          inspection_findings, repair_notes, odometer_reading,
          actual_completion_at, ready_for_collection_since, delivered_at, created_at
        ) VALUES (?, 'JC-2026-0004', ?, ?, ?, ?, 'delivered', 'Periodic Maintenance',
                  'Scheduled 60,000km oil & filter service',
                  'All belts and fluids nominal',
                  'Replaced 5W-30 oil and genuine filter', 63900, ?, ?, ?, ?)`,
        [wId, customerIds[0], vehicleIds[0], carMechId, advisorId, fiveDaysAgo, fiveDaysAgo, fiveDaysAgo, fiveDaysAgo]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO job_card_labour (job_card_id, service_id, description, hours, amount_paisa, created_by_user_id)
       VALUES (?, ?, 'Periodic Engine Oil & Filter Service', 1, ?, ?)`,
      [jc4, serviceIds[0], pkrToPaisa(RATE.oilService), advisorId]
    );
    db.run(
      `INSERT INTO job_card_parts (
        job_card_id, inventory_item_id, sku_snapshot, part_name_snapshot,
        quantity, unit_cost_paisa, unit_price_paisa, line_total_paisa, added_by_user_id
      ) VALUES (?, ?, 'OIL-5W30-4L', 'Havoline ProDS 5W-30 (4L)', 1, ?, ?, ?, ?),
               (?, ?, 'FLT-HON-01', 'Genuine Oil Filter (Honda Civic/City)', 1, ?, ?, ?, ?)`,
      [
        jc4, partIds[0], pkrToPaisa(6800), pkrToPaisa(8400), pkrToPaisa(8400), advisorId,
        jc4, partIds[2], pkrToPaisa(1100), pkrToPaisa(1650), pkrToPaisa(1650), advisorId,
      ]
    );
    const inv4Sub = pkrToPaisa(RATE.oilService + 10050);
    const inv4Tax = Math.round((inv4Sub * 1600) / 10000);
    const inv4Total = inv4Sub + inv4Tax;
    const inv4Id = Number(
      db.run(
        `INSERT INTO invoices (
          workshop_id, invoice_number, job_card_id, customer_id, status,
          issue_date, due_date, labour_total_paisa, parts_total_paisa, subtotal_paisa,
          discount_paisa, tax_rate_bps, tax_paisa, grand_total_paisa, paid_paisa, balance_paisa,
          created_by_user_id
        ) VALUES (?, 'INV-2026-0002', ?, ?, 'paid', ?, ?, ?, ?, ?, 0, 1600, ?, ?, ?, 0, ?)`,
        [
          wId,
          jc4,
          customerIds[0],
          addDaysToDateString(todayStr, -5),
          addDaysToDateString(todayStr, 2),
          pkrToPaisa(RATE.oilService),
          pkrToPaisa(10050),
          inv4Sub,
          inv4Tax,
          inv4Total,
          inv4Total,
          cashierId,
        ]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO payments (
        workshop_id, receipt_number, invoice_id, customer_id, amount_paisa,
        payment_method_code, payment_method_name, reference_no, paid_at, recorded_by_user_id
      ) VALUES (?, 'RCP-2026-0002', ?, ?, ?, 'bank_transfer', 'Bank Transfer (IBFT)', 'IBFT-88412', ?, ?)`,
      [wId, inv4Id, customerIds[0], inv4Total, fiveDaysAgo, cashierId]
    );
    db.run(
      `INSERT INTO job_card_events (job_card_id, event_type, description, actor_type, actor_name, actor_user_id, created_at)
       VALUES (?, 'delivered', 'Vehicle delivered and invoice INV-2026-0002 settled via IBFT.', 'user', ?, ?, ?)`,
      [jc4, DEMO_USERS[4].name, cashierId, fiveDaysAgo]
    );

    // Job 5: Delivered 35 days ago with an overdue balance (triggers both Retention & Overdue Invoice!)
    const jc5 = Number(
      db.run(
        `INSERT INTO job_cards (
          workshop_id, job_number, customer_id, vehicle_id, assigned_mechanic_id,
          service_advisor_id, status, repair_category, customer_complaints,
          inspection_findings, repair_notes, odometer_reading,
          actual_completion_at, ready_for_collection_since, delivered_at, created_at
        ) VALUES (?, 'JC-2026-0005', ?, ?, ?, ?, 'delivered', 'Suspension',
                  'Knocking noise over speed bumps',
                  'Front lower arm bushes cracked',
                  'Replaced both lower arm bushes and aligned wheels', 105400, ?, ?, ?, ?)`,
        [wId, customerIds[5], vehicleIds[6], carMechId, advisorId, thirtyFiveDaysAgo, thirtyFiveDaysAgo, thirtyFiveDaysAgo, thirtyFiveDaysAgo]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO job_card_labour (job_card_id, service_id, description, hours, amount_paisa, created_by_user_id)
       VALUES (?, ?, 'Suspension Bush & Alignment Check', 2, ?, ?)`,
      [jc5, serviceIds[6], pkrToPaisa(3500), advisorId]
    );
    db.run(
      `INSERT INTO job_card_parts (
        job_card_id, inventory_item_id, sku_snapshot, part_name_snapshot,
        quantity, unit_cost_paisa, unit_price_paisa, line_total_paisa, added_by_user_id
      ) VALUES (?, ?, 'SUS-BUSH-CIV', 'Civic Front Lower Arm Bush Pair', 1, ?, ?, ?, ?)`,
      [jc5, partIds[8], pkrToPaisa(3200), pkrToPaisa(4600), pkrToPaisa(4600), advisorId]
    );
    const inv5Sub = pkrToPaisa(8100);
    const inv5Tax = Math.round((inv5Sub * 1600) / 10000);
    const inv5Total = inv5Sub + inv5Tax;
    const inv5Paid = pkrToPaisa(5000);
    const inv5Bal = inv5Total - inv5Paid;
    const inv5Id = Number(
      db.run(
        `INSERT INTO invoices (
          workshop_id, invoice_number, job_card_id, customer_id, status,
          issue_date, due_date, labour_total_paisa, parts_total_paisa, subtotal_paisa,
          discount_paisa, tax_rate_bps, tax_paisa, grand_total_paisa, paid_paisa, balance_paisa,
          created_by_user_id
        ) VALUES (?, 'INV-2026-0003', ?, ?, 'partial', ?, ?, ?, ?, ?, 0, 1600, ?, ?, ?, ?, ?)`,
        [
          wId,
          jc5,
          customerIds[5],
          addDaysToDateString(todayStr, -35),
          addDaysToDateString(todayStr, -28),
          pkrToPaisa(3500),
          pkrToPaisa(4600),
          inv5Sub,
          inv5Tax,
          inv5Total,
          inv5Paid,
          inv5Bal,
          cashierId,
        ]
      ).lastInsertRowid
    );
    db.run(
      `INSERT INTO payments (
        workshop_id, receipt_number, invoice_id, customer_id, amount_paisa,
        payment_method_code, payment_method_name, notes, paid_at, recorded_by_user_id
      ) VALUES (?, 'RCP-2026-0003', ?, ?, ?, 'cash', 'Cash Counter', 'Partial settlement on delivery', ?, ?)`,
      [wId, inv5Id, customerIds[5], inv5Paid, thirtyFiveDaysAgo, cashierId]
    );

    ensureDefaultAutomationRules(db, wId);
    db.run(
      `INSERT OR IGNORE INTO backup_configs (workshop_id, is_enabled, schedule_hour_pkt, retention_days)
       VALUES (?, 1, 2, 30)`,
      [wId]
    );
    return wId;
  });

  // Run initial automation pass so demo notifications are populated from real rules
  const engine = createAutomationEngine(db);
  await engine.runAllEnabled(workshopId, 'startup_catchup', now);

  return workshopId;
}

export async function ensureDemoSeeded(db: DatabaseDriver): Promise<void> {
  if (!isDemoModeAllowed()) {
    return;
  }
  const existing = db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM workshops');
  if ((existing?.cnt ?? 0) === 0) {
    await seedDemoDatabase(db);
  }
}

export async function resetDemoData(db: DatabaseDriver): Promise<number> {
  if (!isDemoModeAllowed()) {
    throw new AppError(
      403,
      'DEMO_DISABLED',
      'Demo data seeding and reset are disabled in production mode.'
    );
  }
  db.transaction(() => {
    db.exec(`
      DELETE FROM backup_logs;
      DELETE FROM backup_configs;
      DELETE FROM scheduler_locks;
      DELETE FROM audit_logs;
      DELETE FROM notifications;
      DELETE FROM automation_runs;
      DELETE FROM automation_rules;
      DELETE FROM payments;
      DELETE FROM invoices;
      DELETE FROM estimate_items;
      DELETE FROM estimates;
      DELETE FROM stock_movements;
      DELETE FROM job_card_parts;
      DELETE FROM job_card_labour;
      DELETE FROM job_card_events;
      DELETE FROM job_cards;
      DELETE FROM appointments;
      DELETE FROM services_catalog;
      DELETE FROM inventory_items;
      DELETE FROM vehicles;
      DELETE FROM customers;
      DELETE FROM payment_methods;
      DELETE FROM sessions;
      DELETE FROM users;
      DELETE FROM workshops;
    `);
  });
  return seedDemoDatabase(db);
}

const isCli =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]).toLowerCase() ===
    path.resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isCli) {
  const reset = process.argv.includes('--reset');
  const dbPath = process.env.DATABASE_PATH || './data/garageflow.db';
  const db = new NodeSqliteDriver(dbPath);
  runMigrations(db);
  (async () => {
    if (reset) {
      const id = await resetDemoData(db);
      console.log(`Demo database reset complete (workshopId=${id}).`);
    } else {
      await ensureDemoSeeded(db);
      console.log('Demo seed check complete.');
    }
    db.close();
  })().catch((err) => {
    console.error(err);
    db.close();
    process.exit(1);
  });
}
