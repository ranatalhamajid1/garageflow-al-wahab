import type { DatabaseDriver } from '../driver.js';

export interface Migration {
  id: string;
  name: string;
  up(db: DatabaseDriver): void;
}

export const migration001InitialSchema: Migration = {
  id: '001',
  name: 'initial_schema',
  up(db: DatabaseDriver) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS workshops (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT 'Lahore',
        address TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT,
        tax_label TEXT NOT NULL DEFAULT 'PST / GST',
        tax_rate_bps INTEGER NOT NULL DEFAULT 1600 CHECK (tax_rate_bps >= 0 AND tax_rate_bps <= 10000),
        currency TEXT NOT NULL DEFAULT 'PKR',
        timezone TEXT NOT NULL DEFAULT 'Asia/Karachi',
        job_prefix TEXT NOT NULL DEFAULT 'JC',
        invoice_prefix TEXT NOT NULL DEFAULT 'INV',
        estimate_prefix TEXT NOT NULL DEFAULT 'EST',
        invoice_due_days INTEGER NOT NULL DEFAULT 7 CHECK (invoice_due_days >= 0),
        is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        phone TEXT,
        role TEXT NOT NULL CHECK (role IN ('owner', 'service_advisor', 'mechanic', 'cashier')),
        password_hash TEXT NOT NULL,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL UNIQUE,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
        user_agent TEXT,
        ip_address TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS payment_methods (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        instructions TEXT,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (workshop_id, code)
      );

      CREATE TABLE IF NOT EXISTS customers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        phone TEXT NOT NULL,
        email TEXT,
        address TEXT,
        notes TEXT,
        is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS vehicles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
        registration_number TEXT NOT NULL,
        make TEXT NOT NULL,
        model TEXT NOT NULL,
        year INTEGER CHECK (year IS NULL OR (year >= 1950 AND year <= 2100)),
        vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('car', 'motorcycle', 'other')),
        engine_details TEXT,
        current_mileage INTEGER NOT NULL DEFAULT 0 CHECK (current_mileage >= 0),
        color TEXT,
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (workshop_id, registration_number)
      );

      CREATE TABLE IF NOT EXISTS services_catalog (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        vehicle_type TEXT NOT NULL DEFAULT 'both' CHECK (vehicle_type IN ('car', 'motorcycle', 'both')),
        default_labour_paisa INTEGER NOT NULL DEFAULT 0 CHECK (default_labour_paisa >= 0),
        estimated_minutes INTEGER NOT NULL DEFAULT 60 CHECK (estimated_minutes > 0),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
        vehicle_id INTEGER REFERENCES vehicles(id) ON DELETE SET NULL,
        assigned_mechanic_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        service_id INTEGER REFERENCES services_catalog(id) ON DELETE SET NULL,
        service_type TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL,
        customer_email TEXT,
        vehicle_summary TEXT NOT NULL,
        vehicle_type TEXT NOT NULL DEFAULT 'car' CHECK (vehicle_type IN ('car', 'motorcycle', 'other')),
        scheduled_start TEXT NOT NULL,
        scheduled_end TEXT NOT NULL,
        expected_completion_at TEXT,
        status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('requested', 'confirmed', 'arrived', 'converted', 'completed', 'cancelled', 'no_show')),
        is_walk_in INTEGER NOT NULL DEFAULT 0 CHECK (is_walk_in IN (0, 1)),
        source TEXT NOT NULL DEFAULT 'staff' CHECK (source IN ('staff', 'walk_in', 'public_web')),
        notes TEXT,
        job_card_id INTEGER,
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS job_cards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        job_number TEXT NOT NULL UNIQUE,
        appointment_id INTEGER REFERENCES appointments(id) ON DELETE SET NULL,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
        vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
        assigned_mechanic_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        service_advisor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'inspection', 'awaiting_approval', 'in_progress', 'parts_pending', 'ready_for_collection', 'delivered', 'cancelled')),
        repair_category TEXT NOT NULL DEFAULT 'General Service',
        customer_complaints TEXT NOT NULL,
        inspection_findings TEXT,
        repair_notes TEXT,
        odometer_reading INTEGER CHECK (odometer_reading IS NULL OR odometer_reading >= 0),
        estimated_completion_at TEXT,
        actual_completion_at TEXT,
        awaiting_approval_since TEXT,
        ready_for_collection_since TEXT,
        delivered_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS job_card_labour (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_card_id INTEGER NOT NULL REFERENCES job_cards(id) ON DELETE CASCADE,
        service_id INTEGER REFERENCES services_catalog(id) ON DELETE SET NULL,
        description TEXT NOT NULL,
        hours REAL NOT NULL DEFAULT 1 CHECK (hours >= 0),
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa >= 0),
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS inventory_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        sku TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'General',
        vehicle_compatibility TEXT NOT NULL DEFAULT 'Universal',
        unit TEXT NOT NULL DEFAULT 'pcs',
        purchase_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (purchase_cost_paisa >= 0),
        selling_price_paisa INTEGER NOT NULL DEFAULT 0 CHECK (selling_price_paisa >= 0),
        quantity_on_hand INTEGER NOT NULL DEFAULT 0 CHECK (quantity_on_hand >= 0),
        reorder_level INTEGER NOT NULL DEFAULT 5 CHECK (reorder_level >= 0),
        supplier_name TEXT,
        supplier_phone TEXT,
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (workshop_id, sku)
      );

      CREATE TABLE IF NOT EXISTS job_card_parts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_card_id INTEGER NOT NULL REFERENCES job_cards(id) ON DELETE CASCADE,
        inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
        sku_snapshot TEXT NOT NULL,
        part_name_snapshot TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK (quantity > 0),
        unit_cost_paisa INTEGER NOT NULL CHECK (unit_cost_paisa >= 0),
        unit_price_paisa INTEGER NOT NULL CHECK (unit_price_paisa >= 0),
        line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
        added_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        inventory_item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
        movement_type TEXT NOT NULL CHECK (movement_type IN ('purchase', 'job_consumption', 'job_return', 'adjustment', 'initial')),
        quantity_delta INTEGER NOT NULL,
        balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
        unit_cost_paisa INTEGER NOT NULL DEFAULT 0 CHECK (unit_cost_paisa >= 0),
        reference_type TEXT,
        reference_id INTEGER,
        supplier_name TEXT,
        note TEXT,
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS estimates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        estimate_number TEXT NOT NULL UNIQUE,
        job_card_id INTEGER NOT NULL REFERENCES job_cards(id) ON DELETE CASCADE,
        approval_token TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'approved', 'rejected', 'superseded')),
        labour_total_paisa INTEGER NOT NULL CHECK (labour_total_paisa >= 0),
        parts_total_paisa INTEGER NOT NULL CHECK (parts_total_paisa >= 0),
        subtotal_paisa INTEGER NOT NULL CHECK (subtotal_paisa >= 0),
        discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (discount_paisa >= 0),
        tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0),
        tax_paisa INTEGER NOT NULL CHECK (tax_paisa >= 0),
        grand_total_paisa INTEGER NOT NULL CHECK (grand_total_paisa >= 0),
        customer_feedback TEXT,
        notes TEXT,
        sent_at TEXT,
        responded_at TEXT,
        expires_at TEXT,
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS estimate_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        estimate_id INTEGER NOT NULL REFERENCES estimates(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL CHECK (item_type IN ('labour', 'part')),
        description TEXT NOT NULL,
        quantity REAL NOT NULL CHECK (quantity > 0),
        unit_price_paisa INTEGER NOT NULL CHECK (unit_price_paisa >= 0),
        line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0)
      );

      CREATE TABLE IF NOT EXISTS invoices (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        invoice_number TEXT NOT NULL UNIQUE,
        job_card_id INTEGER NOT NULL REFERENCES job_cards(id) ON DELETE RESTRICT,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
        estimate_id INTEGER REFERENCES estimates(id) ON DELETE SET NULL,
        status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'partial', 'paid', 'overdue', 'void')),
        issue_date TEXT NOT NULL,
        due_date TEXT NOT NULL,
        labour_total_paisa INTEGER NOT NULL CHECK (labour_total_paisa >= 0),
        parts_total_paisa INTEGER NOT NULL CHECK (parts_total_paisa >= 0),
        subtotal_paisa INTEGER NOT NULL CHECK (subtotal_paisa >= 0),
        discount_paisa INTEGER NOT NULL DEFAULT 0 CHECK (discount_paisa >= 0),
        tax_rate_bps INTEGER NOT NULL DEFAULT 0 CHECK (tax_rate_bps >= 0),
        tax_paisa INTEGER NOT NULL CHECK (tax_paisa >= 0),
        grand_total_paisa INTEGER NOT NULL CHECK (grand_total_paisa >= 0),
        paid_paisa INTEGER NOT NULL DEFAULT 0 CHECK (paid_paisa >= 0),
        balance_paisa INTEGER NOT NULL CHECK (balance_paisa >= 0),
        notes TEXT,
        created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS payments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        receipt_number TEXT NOT NULL UNIQUE,
        invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
        customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
        amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
        payment_method_code TEXT NOT NULL,
        payment_method_name TEXT NOT NULL,
        reference_no TEXT,
        notes TEXT,
        paid_at TEXT NOT NULL,
        recorded_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS job_card_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_card_id INTEGER NOT NULL REFERENCES job_cards(id) ON DELETE CASCADE,
        event_type TEXT NOT NULL,
        description TEXT NOT NULL,
        actor_type TEXT NOT NULL CHECK (actor_type IN ('user', 'customer', 'system')),
        actor_name TEXT NOT NULL,
        actor_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        metadata_json TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS automation_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        rule_key TEXT NOT NULL CHECK (rule_key IN (
          'appointment_reminder',
          'approval_followup',
          'low_stock_detection',
          'vehicle_collection_reminder',
          'outstanding_invoice',
          'service_retention',
          'daily_business_summary'
        )),
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0, 1)),
        config_json TEXT NOT NULL,
        last_run_at TEXT,
        last_status TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE (workshop_id, rule_key)
      );

      CREATE TABLE IF NOT EXISTS automation_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        rule_key TEXT NOT NULL,
        trigger_source TEXT NOT NULL CHECK (trigger_source IN ('scheduler', 'manual', 'startup_catchup')),
        status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
        items_processed INTEGER NOT NULL DEFAULT 0,
        notifications_created INTEGER NOT NULL DEFAULT 0,
        error_message TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        rule_key TEXT NOT NULL,
        dedupe_key TEXT NOT NULL UNIQUE,
        severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'urgent')),
        title TEXT NOT NULL,
        message TEXT NOT NULL,
        entity_type TEXT,
        entity_id INTEGER,
        customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
        whatsapp_url TEXT,
        email_status TEXT NOT NULL DEFAULT 'not_requested',
        is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
        read_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        workshop_id INTEGER NOT NULL REFERENCES workshops(id) ON DELETE CASCADE,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        actor_name TEXT NOT NULL,
        action TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id INTEGER,
        details_json TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_customers_workshop_phone ON customers(workshop_id, phone);
      CREATE INDEX IF NOT EXISTS idx_vehicles_customer ON vehicles(customer_id);
      CREATE INDEX IF NOT EXISTS idx_appointments_schedule ON appointments(workshop_id, scheduled_start, status);
      CREATE INDEX IF NOT EXISTS idx_appointments_mechanic ON appointments(assigned_mechanic_id, scheduled_start);
      CREATE INDEX IF NOT EXISTS idx_job_cards_status ON job_cards(workshop_id, status);
      CREATE INDEX IF NOT EXISTS idx_job_cards_customer ON job_cards(customer_id);
      CREATE INDEX IF NOT EXISTS idx_job_cards_vehicle ON job_cards(vehicle_id);
      CREATE INDEX IF NOT EXISTS idx_job_card_events_job ON job_card_events(job_card_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_inventory_low_stock ON inventory_items(workshop_id, is_active, quantity_on_hand, reorder_level);
      CREATE INDEX IF NOT EXISTS idx_stock_movements_item ON stock_movements(inventory_item_id, created_at);
      CREATE INDEX IF NOT EXISTS idx_estimates_job ON estimates(job_card_id);
      CREATE INDEX IF NOT EXISTS idx_invoices_status_due ON invoices(workshop_id, status, due_date);
      CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
      CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id, paid_at);
      CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(workshop_id, is_read, created_at);
      CREATE INDEX IF NOT EXISTS idx_audit_logs_workshop ON audit_logs(workshop_id, created_at);
    `);
  },
};
