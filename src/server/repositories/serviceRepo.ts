import type { DatabaseDriver } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface ServiceCatalogRow {
  id: number;
  workshop_id: number;
  name: string;
  description: string | null;
  category: string;
  vehicle_type: 'car' | 'motorcycle' | 'both';
  default_labour_paisa: number;
  estimated_minutes: number;
  is_active: number;
  created_at: string;
}

export function createServiceRepo(db: DatabaseDriver) {
  return {
    list(workshopId: number, activeOnly = false): ServiceCatalogRow[] {
      return db.all<ServiceCatalogRow>(
        `SELECT * FROM services_catalog
         WHERE workshop_id = ? ${activeOnly ? 'AND is_active = 1' : ''}
         ORDER BY category ASC, name ASC`,
        [workshopId]
      );
    },

    getById(workshopId: number, id: number): ServiceCatalogRow {
      const row = db.get<ServiceCatalogRow>(
        'SELECT * FROM services_catalog WHERE id = ? AND workshop_id = ?',
        [id, workshopId]
      );
      if (!row) {
        throw new AppError(404, 'SERVICE_NOT_FOUND', 'Service catalog item not found.');
      }
      return row;
    },

    create(
      workshopId: number,
      input: {
        name: string;
        description?: string | null;
        category: string;
        vehicle_type: 'car' | 'motorcycle' | 'both';
        default_labour_paisa: number;
        estimated_minutes: number;
      }
    ): ServiceCatalogRow {
      const res = db.run(
        `INSERT INTO services_catalog (
          workshop_id, name, description, category, vehicle_type, default_labour_paisa, estimated_minutes, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        [
          workshopId,
          input.name.trim(),
          input.description?.trim() || null,
          input.category.trim(),
          input.vehicle_type,
          Math.max(0, Math.round(input.default_labour_paisa)),
          Math.max(15, Math.round(input.estimated_minutes)),
        ]
      );
      return this.getById(workshopId, Number(res.lastInsertRowid));
    },

    update(
      workshopId: number,
      id: number,
      input: Partial<{
        name: string;
        description: string | null;
        category: string;
        vehicle_type: 'car' | 'motorcycle' | 'both';
        default_labour_paisa: number;
        estimated_minutes: number;
        is_active: boolean;
      }>
    ): ServiceCatalogRow {
      const existing = this.getById(workshopId, id);
      db.run(
        `UPDATE services_catalog
         SET name = ?, description = ?, category = ?, vehicle_type = ?, default_labour_paisa = ?,
             estimated_minutes = ?, is_active = ?
         WHERE id = ? AND workshop_id = ?`,
        [
          input.name?.trim() ?? existing.name,
          input.description === undefined ? existing.description : input.description?.trim() || null,
          input.category?.trim() ?? existing.category,
          input.vehicle_type ?? existing.vehicle_type,
          input.default_labour_paisa ?? existing.default_labour_paisa,
          input.estimated_minutes ?? existing.estimated_minutes,
          input.is_active === undefined ? existing.is_active : input.is_active ? 1 : 0,
          id,
          workshopId,
        ]
      );
      return this.getById(workshopId, id);
    },

    remove(workshopId: number, id: number): void {
      this.getById(workshopId, id);
      db.run('UPDATE services_catalog SET is_active = 0 WHERE id = ? AND workshop_id = ?', [
        id,
        workshopId,
      ]);
    },
  };
}
