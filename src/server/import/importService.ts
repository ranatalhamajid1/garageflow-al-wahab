import { parseCsvText, serializeCsv } from '../../shared/csv.js';
import { pkrToPaisa } from '../../shared/money.js';
import { normalizePakistanPhoneForWhatsApp } from '../../shared/time.js';
import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';
import { createAuditRepo } from '../repositories/auditRepo.js';

export type ImportEntityType = 'customers' | 'vehicles' | 'inventory' | 'services';

const MAX_IMPORT_ROWS = 2000;

interface FieldSpec {
  key: string;
  label: string;
  required: boolean;
  synonyms: string[];
}

export const ENTITY_FIELD_SPECS: Record<ImportEntityType, FieldSpec[]> = {
  customers: [
    { key: 'name', label: 'Name', required: true, synonyms: ['name', 'customer name', 'full name', 'client'] },
    { key: 'phone', label: 'Phone', required: true, synonyms: ['phone', 'mobile', 'cell', 'contact', 'whatsapp', 'phone number'] },
    { key: 'email', label: 'Email', required: false, synonyms: ['email', 'e-mail'] },
    { key: 'address', label: 'Address', required: false, synonyms: ['address', 'location', 'colony', 'city'] },
  ],
  vehicles: [
    {
      key: 'registration_number',
      label: 'Registration Number',
      required: true,
      synonyms: ['registration_number', 'registration number', 'reg no', 'plate', 'number plate', 'reg'],
    },
    { key: 'make', label: 'Make', required: true, synonyms: ['make', 'brand', 'manufacturer', 'company'] },
    { key: 'model', label: 'Model', required: true, synonyms: ['model', 'variant'] },
    { key: 'year', label: 'Year', required: false, synonyms: ['year', 'model year'] },
    { key: 'vehicle_type', label: 'Vehicle Type', required: false, synonyms: ['vehicle_type', 'vehicle type', 'type', 'category'] },
    {
      key: 'customer_reference',
      label: 'Customer Reference (Phone or Name)',
      required: true,
      synonyms: ['customer_reference', 'customer reference', 'customer phone', 'customer_phone', 'customer', 'owner phone', 'phone'],
    },
  ],
  inventory: [
    { key: 'sku', label: 'SKU', required: true, synonyms: ['sku', 'part code', 'code', 'part no'] },
    { key: 'name', label: 'Part Name', required: true, synonyms: ['name', 'part name', 'item', 'title'] },
    { key: 'purchase_cost', label: 'Purchase Cost (PKR)', required: true, synonyms: ['purchase_cost', 'purchase cost', 'cost', 'buy price', 'cost pkr'] },
    { key: 'selling_price', label: 'Selling Price (PKR)', required: true, synonyms: ['selling_price', 'selling price', 'price', 'sell price', 'sale pkr'] },
    { key: 'quantity', label: 'Stock Quantity', required: false, synonyms: ['quantity', 'stock quantity', 'qty', 'stock', 'on hand'] },
    { key: 'reorder_level', label: 'Reorder Threshold', required: false, synonyms: ['reorder_level', 'reorder threshold', 'reorder', 'min stock'] },
  ],
  services: [
    { key: 'name', label: 'Service Name', required: true, synonyms: ['name', 'service name', 'service', 'title'] },
    { key: 'description', label: 'Description', required: false, synonyms: ['description', 'details', 'notes'] },
    { key: 'default_labour_pkr', label: 'Default Labour Price (PKR)', required: true, synonyms: ['default_labour_pkr', 'default labour price', 'labour', 'price', 'rate'] },
    { key: 'estimated_minutes', label: 'Estimated Duration (Minutes)', required: false, synonyms: ['estimated_minutes', 'estimated duration', 'duration', 'minutes'] },
    { key: 'category', label: 'Category', required: false, synonyms: ['category', 'group'] },
  ],
};

function normalizePhoneKey(raw: string): string {
  const normalized = normalizePakistanPhoneForWhatsApp(raw);
  if (normalized) return normalized;
  return raw.replace(/\D+/g, '') || raw.trim().toLowerCase();
}

function buildSuggestedMapping(
  entityType: ImportEntityType,
  headers: string[],
  userMapping?: Record<string, string>
): Record<string, string> {
  const specs = ENTITY_FIELD_SPECS[entityType];
  const normalizedHeaders = headers.map((h) => h.trim().toLowerCase());
  const mapping: Record<string, string> = {};

  for (const spec of specs) {
    if (userMapping && userMapping[spec.key] && headers.includes(userMapping[spec.key])) {
      mapping[spec.key] = userMapping[spec.key];
      continue;
    }
    const idx = normalizedHeaders.findIndex(
      (h) => h === spec.key.toLowerCase() || spec.synonyms.includes(h)
    );
    mapping[spec.key] = idx >= 0 ? headers[idx] : '';
  }

  return mapping;
}

interface ParsedRowResult {
  rowNumber: number;
  status: 'valid' | 'duplicate' | 'error';
  message: string;
  raw: Record<string, string>;
  normalized?: Record<string, unknown>;
}

export function createImportService(db: DatabaseDriver) {
  const auditRepo = createAuditRepo(db);

  function extractRowObject(
    headers: string[],
    rowCells: string[],
    mapping: Record<string, string>
  ): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [fieldKey, headerName] of Object.entries(mapping)) {
      if (!headerName) {
        out[fieldKey] = '';
        continue;
      }
      const idx = headers.indexOf(headerName);
      out[fieldKey] = idx >= 0 ? (rowCells[idx] ?? '').trim() : '';
    }
    return out;
  }

  function evaluateRows(
    workshopId: number,
    entityType: ImportEntityType,
    csvText: string,
    userMapping?: Record<string, string>
  ) {
    const { headers, rows } = parseCsvText(csvText);
    if (headers.length === 0) {
      throw new AppError(400, 'EMPTY_CSV', 'CSV input has no header row.');
    }
    if (rows.length > MAX_IMPORT_ROWS) {
      throw new AppError(
        400,
        'TOO_MANY_ROWS',
        `A single import batch supports up to ${MAX_IMPORT_ROWS} rows. Split larger spreadsheets into batches.`
      );
    }

    const suggestedMapping = buildSuggestedMapping(entityType, headers, userMapping);
    const results: ParsedRowResult[] = [];

    if (entityType === 'customers') {
      const existingPhones = new Set(
        db
          .all<{ phone: string }>('SELECT phone FROM customers WHERE workshop_id = ?', [workshopId])
          .map((c) => normalizePhoneKey(c.phone))
      );
      const seenPhones = new Set<string>();

      rows.forEach((cells, idx) => {
        const rowNumber = idx + 2;
        const raw = extractRowObject(headers, cells, suggestedMapping);
        if (raw.name.length < 2) {
          results.push({ rowNumber, status: 'error', message: 'Customer name must be at least 2 characters.', raw });
          return;
        }
        const digits = raw.phone.replace(/\D+/g, '');
        if (digits.length < 7) {
          results.push({ rowNumber, status: 'error', message: 'Valid telephone number (7+ digits) is required.', raw });
          return;
        }
        if (raw.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.email)) {
          results.push({ rowNumber, status: 'error', message: `Invalid email "${raw.email}".`, raw });
          return;
        }
        const phoneKey = normalizePhoneKey(raw.phone);
        if (existingPhones.has(phoneKey) || seenPhones.has(phoneKey)) {
          results.push({
            rowNumber,
            status: 'duplicate',
            message: `Customer phone "${raw.phone}" already exists.`,
            raw,
          });
          return;
        }
        seenPhones.add(phoneKey);
        results.push({
          rowNumber,
          status: 'valid',
          message: 'Ready to import',
          raw,
          normalized: {
            name: raw.name,
            phone: raw.phone,
            email: raw.email || null,
            address: raw.address || null,
          },
        });
      });
    } else if (entityType === 'vehicles') {
      const existingPlates = new Set(
        db
          .all<{ registration_number: string }>(
            'SELECT registration_number FROM vehicles WHERE workshop_id = ?',
            [workshopId]
          )
          .map((v) => v.registration_number.trim().toUpperCase())
      );
      const customers = db.all<{ id: number; name: string; phone: string }>(
        'SELECT id, name, phone FROM customers WHERE workshop_id = ?',
        [workshopId]
      );
      const customerByPhone = new Map<string, number>();
      const customerByName = new Map<string, number>();
      for (const c of customers) {
        customerByPhone.set(normalizePhoneKey(c.phone), c.id);
        customerByName.set(c.name.trim().toLowerCase(), c.id);
      }
      const seenPlates = new Set<string>();

      rows.forEach((cells, idx) => {
        const rowNumber = idx + 2;
        const raw = extractRowObject(headers, cells, suggestedMapping);
        const plate = raw.registration_number.trim().toUpperCase();
        if (plate.length < 2) {
          results.push({ rowNumber, status: 'error', message: 'Registration number is required.', raw });
          return;
        }
        if (!raw.make || !raw.model) {
          results.push({ rowNumber, status: 'error', message: 'Make and Model are required.', raw });
          return;
        }
        const yearNum = raw.year ? Number.parseInt(raw.year, 10) : null;
        if (raw.year && (!Number.isFinite(yearNum) || yearNum! < 1950 || yearNum! > 2100)) {
          results.push({ rowNumber, status: 'error', message: `Invalid year "${raw.year}".`, raw });
          return;
        }
        const typeRaw = (raw.vehicle_type || 'car').toLowerCase();
        const vehicleType =
          typeRaw === 'bike' || typeRaw === 'motorcycle'
            ? 'motorcycle'
            : typeRaw === 'other'
              ? 'other'
              : typeRaw === 'car'
                ? 'car'
                : null;
        if (!vehicleType) {
          results.push({
            rowNumber,
            status: 'error',
            message: `Invalid vehicle_type "${raw.vehicle_type}" (expected car, motorcycle, or other).`,
            raw,
          });
          return;
        }

        const custRef = raw.customer_reference.trim();
        const customerId =
          customerByPhone.get(normalizePhoneKey(custRef)) ??
          customerByName.get(custRef.toLowerCase()) ??
          null;
        if (!customerId) {
          results.push({
            rowNumber,
            status: 'error',
            message: `Customer reference "${custRef}" did not match an existing customer phone or exact name. Import customers first.`,
            raw,
          });
          return;
        }

        if (existingPlates.has(plate) || seenPlates.has(plate)) {
          results.push({
            rowNumber,
            status: 'duplicate',
            message: `Registration "${plate}" already exists.`,
            raw,
          });
          return;
        }
        seenPlates.add(plate);
        results.push({
          rowNumber,
          status: 'valid',
          message: 'Ready to import',
          raw,
          normalized: {
            customer_id: customerId,
            registration_number: plate,
            make: raw.make,
            model: raw.model,
            year: yearNum,
            vehicle_type: vehicleType,
          },
        });
      });
    } else if (entityType === 'inventory') {
      const existingSkus = new Set(
        db
          .all<{ sku: string }>('SELECT sku FROM inventory_items WHERE workshop_id = ?', [workshopId])
          .map((i) => i.sku.trim().toUpperCase())
      );
      const seenSkus = new Set<string>();

      rows.forEach((cells, idx) => {
        const rowNumber = idx + 2;
        const raw = extractRowObject(headers, cells, suggestedMapping);
        const sku = raw.sku.trim().toUpperCase();
        if (sku.length < 2 || raw.name.length < 2) {
          results.push({ rowNumber, status: 'error', message: 'SKU and Part Name (2+ chars) are required.', raw });
          return;
        }
        const costPkr = Number.parseFloat(raw.purchase_cost);
        const sellPkr = Number.parseFloat(raw.selling_price);
        if (!Number.isFinite(costPkr) || costPkr < 0 || !Number.isFinite(sellPkr) || sellPkr < 0) {
          results.push({ rowNumber, status: 'error', message: 'Valid non-negative PKR cost and selling price are required.', raw });
          return;
        }
        const qty = raw.quantity ? Number.parseInt(raw.quantity, 10) : 0;
        const reorder = raw.reorder_level ? Number.parseInt(raw.reorder_level, 10) : 5;
        if (!Number.isFinite(qty) || qty < 0 || !Number.isFinite(reorder) || reorder < 0) {
          results.push({ rowNumber, status: 'error', message: 'Quantity and reorder threshold must be whole numbers >= 0.', raw });
          return;
        }
        if (existingSkus.has(sku) || seenSkus.has(sku)) {
          results.push({ rowNumber, status: 'duplicate', message: `SKU "${sku}" already exists.`, raw });
          return;
        }
        seenSkus.add(sku);
        results.push({
          rowNumber,
          status: 'valid',
          message: 'Ready to import',
          raw,
          normalized: {
            sku,
            name: raw.name,
            purchase_cost_paisa: pkrToPaisa(costPkr),
            selling_price_paisa: pkrToPaisa(sellPkr),
            quantity_on_hand: qty,
            reorder_level: reorder,
          },
        });
      });
    } else if (entityType === 'services') {
      const existingNames = new Set(
        db
          .all<{ name: string }>('SELECT name FROM services_catalog WHERE workshop_id = ?', [workshopId])
          .map((s) => s.name.trim().toLowerCase())
      );
      const seenNames = new Set<string>();

      rows.forEach((cells, idx) => {
        const rowNumber = idx + 2;
        const raw = extractRowObject(headers, cells, suggestedMapping);
        const key = raw.name.trim().toLowerCase();
        if (key.length < 2) {
          results.push({ rowNumber, status: 'error', message: 'Service name must be at least 2 characters.', raw });
          return;
        }
        const labourPkr = Number.parseFloat(raw.default_labour_pkr);
        if (!Number.isFinite(labourPkr) || labourPkr < 0) {
          results.push({ rowNumber, status: 'error', message: 'Valid non-negative labour price in PKR is required.', raw });
          return;
        }
        const mins = raw.estimated_minutes ? Number.parseInt(raw.estimated_minutes, 10) : 60;
        if (!Number.isFinite(mins) || mins < 15 || mins > 2400) {
          results.push({ rowNumber, status: 'error', message: 'Estimated duration must be between 15 and 2400 minutes.', raw });
          return;
        }
        if (existingNames.has(key) || seenNames.has(key)) {
          results.push({ rowNumber, status: 'duplicate', message: `Service "${raw.name}" already exists.`, raw });
          return;
        }
        seenNames.add(key);
        results.push({
          rowNumber,
          status: 'valid',
          message: 'Ready to import',
          raw,
          normalized: {
            name: raw.name,
            description: raw.description || null,
            category: raw.category || 'General Service',
            default_labour_paisa: pkrToPaisa(labourPkr),
            estimated_minutes: mins,
          },
        });
      });
    }

    return {
      headers,
      suggestedMapping,
      totalRows: rows.length,
      validCount: results.filter((r) => r.status === 'valid').length,
      duplicateCount: results.filter((r) => r.status === 'duplicate').length,
      errorCount: results.filter((r) => r.status === 'error').length,
      previewRows: results.slice(0, 100),
      allResults: results,
      errors: results
        .filter((r) => r.status !== 'valid')
        .map((r) => ({ rowNumber: r.rowNumber, status: r.status, message: r.message })),
    };
  }

  return {
    getTemplateCsv(entityType: ImportEntityType): { filename: string; csv: string } {
      if (entityType === 'customers') {
        return {
          filename: 'garageflow-template-customers.csv',
          csv: serializeCsv(
            ['name', 'phone', 'email', 'address'],
            [['Example Customer (Replace)', '0300-0000000', 'customer@example.invalid', 'Multan']]
          ),
        };
      }
      if (entityType === 'vehicles') {
        return {
          filename: 'garageflow-template-vehicles.csv',
          csv: serializeCsv(
            ['registration_number', 'make', 'model', 'year', 'vehicle_type', 'customer_reference'],
            [['MNA-22-1001', 'Toyota', 'Corolla GLi', '2022', 'car', '0300-0000000']]
          ),
        };
      }
      if (entityType === 'inventory') {
        return {
          filename: 'garageflow-template-spare-parts.csv',
          csv: serializeCsv(
            ['sku', 'name', 'purchase_cost', 'selling_price', 'quantity', 'reorder_level'],
            [['OIL-5W30-EX', 'Example Engine Oil 5W-30 (4L)', '6500', '8200', '10', '4']]
          ),
        };
      }
      return {
        filename: 'garageflow-template-services.csv',
        csv: serializeCsv(
          ['name', 'description', 'default_labour_pkr', 'estimated_minutes', 'category'],
          [['Periodic Oil & Filter Change', 'Drain oil, replace filter, safety check', '1500', '60', 'Periodic Maintenance']]
        ),
      };
    },

    exportEntityCsv(workshopId: number, entityType: ImportEntityType): { filename: string; csv: string } {
      if (entityType === 'customers') {
        const rows = db.all<{ name: string; phone: string; email: string | null; address: string | null }>(
          'SELECT name, phone, email, address FROM customers WHERE workshop_id = ? ORDER BY id ASC',
          [workshopId]
        );
        return {
          filename: 'workshop-customers-export.csv',
          csv: serializeCsv(
            ['name', 'phone', 'email', 'address'],
            rows.map((r) => [r.name, r.phone, r.email ?? '', r.address ?? ''])
          ),
        };
      }
      if (entityType === 'vehicles') {
        const rows = db.all<{
          registration_number: string;
          make: string;
          model: string;
          year: number | null;
          vehicle_type: string;
          customer_phone: string;
        }>(
          `SELECT v.registration_number, v.make, v.model, v.year, v.vehicle_type, c.phone AS customer_phone
           FROM vehicles v
           JOIN customers c ON c.id = v.customer_id
           WHERE v.workshop_id = ?
           ORDER BY v.id ASC`,
          [workshopId]
        );
        return {
          filename: 'workshop-vehicles-export.csv',
          csv: serializeCsv(
            ['registration_number', 'make', 'model', 'year', 'vehicle_type', 'customer_reference'],
            rows.map((r) => [
              r.registration_number,
              r.make,
              r.model,
              r.year ?? '',
              r.vehicle_type,
              r.customer_phone,
            ])
          ),
        };
      }
      if (entityType === 'inventory') {
        const rows = db.all<{
          sku: string;
          name: string;
          purchase_cost_paisa: number;
          selling_price_paisa: number;
          quantity_on_hand: number;
          reorder_level: number;
        }>(
          `SELECT sku, name, purchase_cost_paisa, selling_price_paisa, quantity_on_hand, reorder_level
           FROM inventory_items WHERE workshop_id = ? ORDER BY id ASC`,
          [workshopId]
        );
        return {
          filename: 'workshop-spare-parts-export.csv',
          csv: serializeCsv(
            ['sku', 'name', 'purchase_cost', 'selling_price', 'quantity', 'reorder_level'],
            rows.map((r) => [
              r.sku,
              r.name,
              (r.purchase_cost_paisa / 100).toFixed(2),
              (r.selling_price_paisa / 100).toFixed(2),
              r.quantity_on_hand,
              r.reorder_level,
            ])
          ),
        };
      }
      const rows = db.all<{
        name: string;
        description: string | null;
        default_labour_paisa: number;
        estimated_minutes: number;
        category: string;
      }>(
        'SELECT name, description, default_labour_paisa, estimated_minutes, category FROM services_catalog WHERE workshop_id = ? ORDER BY id ASC',
        [workshopId]
      );
      return {
        filename: 'workshop-services-export.csv',
        csv: serializeCsv(
          ['name', 'description', 'default_labour_pkr', 'estimated_minutes', 'category'],
          rows.map((r) => [
            r.name,
            r.description ?? '',
            (r.default_labour_paisa / 100).toFixed(2),
            r.estimated_minutes,
            r.category,
          ])
        ),
      };
    },

    preview(
      workshopId: number,
      input: {
        entityType: ImportEntityType;
        csvText: string;
        columnMapping?: Record<string, string>;
      }
    ) {
      const evaluated = evaluateRows(workshopId, input.entityType, input.csvText, input.columnMapping);
      return {
        entityType: input.entityType,
        fieldSpecs: ENTITY_FIELD_SPECS[input.entityType],
        headers: evaluated.headers,
        suggestedMapping: evaluated.suggestedMapping,
        totalRows: evaluated.totalRows,
        validCount: evaluated.validCount,
        duplicateCount: evaluated.duplicateCount,
        errorCount: evaluated.errorCount,
        previewRows: evaluated.previewRows,
        errors: evaluated.errors,
      };
    },

    execute(
      workshopId: number,
      input: {
        entityType: ImportEntityType;
        filename: string;
        csvText: string;
        columnMapping?: Record<string, string>;
      },
      actor: { userId: number; name: string }
    ) {
      const evaluated = evaluateRows(workshopId, input.entityType, input.csvText, input.columnMapping);
      const validRows = evaluated.allResults.filter((r) => r.status === 'valid' && r.normalized);

      const logRow = db.transaction(() => {
        let createdCount = 0;

        for (const r of validRows) {
          const d = r.normalized!;
          if (input.entityType === 'customers') {
            db.run(
              `INSERT INTO customers (workshop_id, name, phone, email, address, whatsapp_opt_in)
               VALUES (?, ?, ?, ?, ?, 1)`,
              [workshopId, d.name as string, d.phone as string, d.email as string | null, d.address as string | null]
            );
            createdCount += 1;
          } else if (input.entityType === 'vehicles') {
            db.run(
              `INSERT INTO vehicles (workshop_id, customer_id, registration_number, make, model, year, vehicle_type)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [
                workshopId,
                d.customer_id as number,
                d.registration_number as string,
                d.make as string,
                d.model as string,
                (d.year as number | null) ?? null,
                d.vehicle_type as string,
              ]
            );
            createdCount += 1;
          } else if (input.entityType === 'inventory') {
            const qty = d.quantity_on_hand as number;
            const cost = d.purchase_cost_paisa as number;
            const res = db.run(
              `INSERT INTO inventory_items (
                workshop_id, sku, name, category, vehicle_compatibility, unit,
                purchase_cost_paisa, selling_price_paisa, quantity_on_hand, reorder_level, is_active
              ) VALUES (?, ?, ?, 'General', 'Universal', 'pcs', ?, ?, ?, ?, 1)`,
              [
                workshopId,
                d.sku as string,
                d.name as string,
                cost,
                d.selling_price_paisa as number,
                qty,
                d.reorder_level as number,
              ]
            );
            if (qty > 0) {
              db.run(
                `INSERT INTO stock_movements (
                  workshop_id, inventory_item_id, movement_type, quantity_delta, balance_after,
                  unit_cost_paisa, reference_type, note, created_by_user_id
                ) VALUES (?, ?, 'initial', ?, ?, ?, 'csv_import', ?, ?)`,
                [
                  workshopId,
                  Number(res.lastInsertRowid),
                  qty,
                  qty,
                  cost,
                  `Imported from ${input.filename}`,
                  actor.userId,
                ]
              );
            }
            createdCount += 1;
          } else if (input.entityType === 'services') {
            db.run(
              `INSERT INTO services_catalog (
                workshop_id, name, description, category, vehicle_type, default_labour_paisa, estimated_minutes, is_active
              ) VALUES (?, ?, ?, ?, 'car', ?, ?, 1)`,
              [
                workshopId,
                d.name as string,
                (d.description as string | null) ?? null,
                d.category as string,
                d.default_labour_paisa as number,
                d.estimated_minutes as number,
              ]
            );
            createdCount += 1;
          }
        }

        const logRes = db.run(
          `INSERT INTO import_logs (
            workshop_id, entity_type, filename, total_rows, created_count,
            skipped_duplicates, error_count, status, summary_json, imported_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
          [
            workshopId,
            input.entityType,
            input.filename.slice(0, 120) || `${input.entityType}.csv`,
            evaluated.totalRows,
            createdCount,
            evaluated.duplicateCount,
            evaluated.errorCount,
            JSON.stringify({ errors: evaluated.errors.slice(0, 30) }),
            actor.userId,
          ]
        );

        return db.get('SELECT * FROM import_logs WHERE id = ?', [Number(logRes.lastInsertRowid)]);
      });

      auditRepo.log({
        workshopId,
        userId: actor.userId,
        actorName: actor.name,
        action: 'data.imported',
        entityType: input.entityType,
        details: {
          filename: input.filename,
          created: validRows.length,
          duplicates: evaluated.duplicateCount,
          errors: evaluated.errorCount,
        },
      });

      return {
        importLog: logRow,
        createdCount: validRows.length,
        skippedDuplicates: evaluated.duplicateCount,
        errorCount: evaluated.errorCount,
        errors: evaluated.errors,
      };
    },

    listHistory(workshopId: number, limit = 40) {
      return db.all(
        `SELECT l.*, u.name AS imported_by_name
         FROM import_logs l
         LEFT JOIN users u ON u.id = l.imported_by_user_id
         WHERE l.workshop_id = ?
         ORDER BY l.created_at DESC, l.id DESC
         LIMIT ?`,
        [workshopId, Math.min(100, Math.max(1, limit))]
      );
    },
  };
}
