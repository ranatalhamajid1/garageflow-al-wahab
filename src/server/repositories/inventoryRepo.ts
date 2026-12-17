import type { StockMovementType } from '../../shared/types.js';
import type { DatabaseDriver, SqlParam } from '../db/driver.js';
import { AppError } from '../errors.js';

export interface InventoryItemRow {
  id: number;
  workshop_id: number;
  sku: string;
  name: string;
  category: string;
  vehicle_compatibility: string;
  unit: string;
  purchase_cost_paisa: number;
  selling_price_paisa: number;
  quantity_on_hand: number;
  reorder_level: number;
  supplier_name: string | null;
  supplier_phone: string | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface StockMovementRow {
  id: number;
  workshop_id: number;
  inventory_item_id: number;
  movement_type: StockMovementType;
  quantity_delta: number;
  balance_after: number;
  unit_cost_paisa: number;
  reference_type: string | null;
  reference_id: number | null;
  supplier_name: string | null;
  note: string | null;
  created_by_user_id: number | null;
  created_at: string;
  sku?: string;
  part_name?: string;
  actor_name?: string | null;
}

export function createInventoryRepo(db: DatabaseDriver) {
  return {
    list(
      workshopId: number,
      opts?: {
        search?: string;
        lowStockOnly?: boolean;
        category?: string;
        includeInactive?: boolean;
      }
    ): InventoryItemRow[] {
      const conditions: string[] = ['workshop_id = ?'];
      const params: SqlParam[] = [workshopId];

      if (!opts?.includeInactive) {
        conditions.push('is_active = 1');
      }
      if (opts?.lowStockOnly) {
        conditions.push('quantity_on_hand <= reorder_level');
      }
      if (opts?.category?.trim()) {
        conditions.push('category = ?');
        params.push(opts.category.trim());
      }
      if (opts?.search?.trim()) {
        const q = `%${opts.search.trim()}%`;
        conditions.push(
          '(sku LIKE ? OR name LIKE ? OR category LIKE ? OR COALESCE(supplier_name, \'\') LIKE ? OR vehicle_compatibility LIKE ?)'
        );
        params.push(q, q, q, q, q);
      }

      return db.all<InventoryItemRow>(
        `SELECT * FROM inventory_items
         WHERE ${conditions.join(' AND ')}
         ORDER BY (quantity_on_hand <= reorder_level) DESC, name ASC`,
        params
      );
    },

    getById(workshopId: number, itemId: number): InventoryItemRow {
      const row = db.get<InventoryItemRow>(
        'SELECT * FROM inventory_items WHERE id = ? AND workshop_id = ?',
        [itemId, workshopId]
      );
      if (!row) {
        throw new AppError(404, 'PART_NOT_FOUND', 'Spare part not found.');
      }
      return row;
    },

    create(
      workshopId: number,
      input: {
        sku: string;
        name: string;
        category?: string;
        vehicle_compatibility?: string;
        unit?: string;
        purchase_cost_paisa: number;
        selling_price_paisa: number;
        quantity_on_hand?: number;
        reorder_level?: number;
        supplier_name?: string | null;
        supplier_phone?: string | null;
      },
      actorUserId?: number | null
    ): InventoryItemRow {
      const sku = input.sku.trim().toUpperCase();
      const dup = db.get<{ id: number }>(
        'SELECT id FROM inventory_items WHERE workshop_id = ? AND upper(sku) = ?',
        [workshopId, sku]
      );
      if (dup) {
        throw new AppError(409, 'DUPLICATE_SKU', `SKU ${sku} already exists.`);
      }
      const initialQty = Math.max(0, Math.round(input.quantity_on_hand ?? 0));
      const purchaseCost = Math.max(0, Math.round(input.purchase_cost_paisa));
      const sellingPrice = Math.max(0, Math.round(input.selling_price_paisa));

      return db.transaction(() => {
        const res = db.run(
          `INSERT INTO inventory_items (
            workshop_id, sku, name, category, vehicle_compatibility, unit,
            purchase_cost_paisa, selling_price_paisa, quantity_on_hand, reorder_level,
            supplier_name, supplier_phone, is_active
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            workshopId,
            sku,
            input.name.trim(),
            input.category?.trim() || 'General',
            input.vehicle_compatibility?.trim() || 'Universal',
            input.unit?.trim() || 'pcs',
            purchaseCost,
            sellingPrice,
            initialQty,
            Math.max(0, Math.round(input.reorder_level ?? 5)),
            input.supplier_name?.trim() || null,
            input.supplier_phone?.trim() || null,
          ]
        );
        const itemId = Number(res.lastInsertRowid);
        if (initialQty > 0) {
          db.run(
            `INSERT INTO stock_movements (
              workshop_id, inventory_item_id, movement_type, quantity_delta, balance_after,
              unit_cost_paisa, reference_type, supplier_name, note, created_by_user_id
            ) VALUES (?, ?, 'initial', ?, ?, ?, 'opening_stock', ?, 'Opening stock entry', ?)`,
            [
              workshopId,
              itemId,
              initialQty,
              initialQty,
              purchaseCost,
              input.supplier_name?.trim() || null,
              actorUserId ?? null,
            ]
          );
        }
        return this.getById(workshopId, itemId);
      });
    },

    update(
      workshopId: number,
      itemId: number,
      input: Partial<{
        sku: string;
        name: string;
        category: string;
        vehicle_compatibility: string;
        unit: string;
        purchase_cost_paisa: number;
        selling_price_paisa: number;
        reorder_level: number;
        supplier_name: string | null;
        supplier_phone: string | null;
        is_active: boolean;
      }>
    ): InventoryItemRow {
      const existing = this.getById(workshopId, itemId);
      const sku = input.sku ? input.sku.trim().toUpperCase() : existing.sku;
      if (sku !== existing.sku) {
        const dup = db.get<{ id: number }>(
          'SELECT id FROM inventory_items WHERE workshop_id = ? AND upper(sku) = ? AND id != ?',
          [workshopId, sku, itemId]
        );
        if (dup) {
          throw new AppError(409, 'DUPLICATE_SKU', `SKU ${sku} already exists.`);
        }
      }
      db.run(
        `UPDATE inventory_items
         SET sku = ?, name = ?, category = ?, vehicle_compatibility = ?, unit = ?,
             purchase_cost_paisa = ?, selling_price_paisa = ?, reorder_level = ?,
             supplier_name = ?, supplier_phone = ?, is_active = ?, updated_at = datetime('now')
         WHERE id = ? AND workshop_id = ?`,
        [
          sku,
          input.name?.trim() ?? existing.name,
          input.category?.trim() ?? existing.category,
          input.vehicle_compatibility?.trim() ?? existing.vehicle_compatibility,
          input.unit?.trim() ?? existing.unit,
          input.purchase_cost_paisa ?? existing.purchase_cost_paisa,
          input.selling_price_paisa ?? existing.selling_price_paisa,
          input.reorder_level ?? existing.reorder_level,
          input.supplier_name === undefined ? existing.supplier_name : input.supplier_name,
          input.supplier_phone === undefined ? existing.supplier_phone : input.supplier_phone,
          input.is_active === undefined ? existing.is_active : input.is_active ? 1 : 0,
          itemId,
          workshopId,
        ]
      );
      return this.getById(workshopId, itemId);
    },

    remove(workshopId: number, itemId: number): void {
      this.getById(workshopId, itemId);
      const used = db.get<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM job_card_parts WHERE inventory_item_id = ?',
        [itemId]
      );
      if ((used?.cnt ?? 0) > 0) {
        db.run(
          `UPDATE inventory_items SET is_active = 0, updated_at = datetime('now')
           WHERE id = ? AND workshop_id = ?`,
          [itemId, workshopId]
        );
      } else {
        db.run('DELETE FROM inventory_items WHERE id = ? AND workshop_id = ?', [
          itemId,
          workshopId,
        ]);
      }
    },

    recordPurchase(
      workshopId: number,
      itemId: number,
      input: {
        quantity: number;
        unit_cost_paisa?: number;
        supplier_name?: string | null;
        note?: string | null;
      },
      actorUserId?: number | null
    ): InventoryItemRow {
      const qty = Math.round(input.quantity);
      if (qty <= 0) {
        throw new AppError(400, 'INVALID_QUANTITY', 'Purchase quantity must be greater than zero.');
      }
      return db.transaction(() => {
        const existing = this.getById(workshopId, itemId);
        const unitCost =
          input.unit_cost_paisa !== undefined
            ? Math.max(0, Math.round(input.unit_cost_paisa))
            : existing.purchase_cost_paisa;
        const nextBalance = existing.quantity_on_hand + qty;

        db.run(
          `UPDATE inventory_items
           SET quantity_on_hand = ?, purchase_cost_paisa = ?,
               supplier_name = COALESCE(?, supplier_name),
               updated_at = datetime('now')
           WHERE id = ? AND workshop_id = ?`,
          [nextBalance, unitCost, input.supplier_name?.trim() || null, itemId, workshopId]
        );

        db.run(
          `INSERT INTO stock_movements (
            workshop_id, inventory_item_id, movement_type, quantity_delta, balance_after,
            unit_cost_paisa, reference_type, supplier_name, note, created_by_user_id
          ) VALUES (?, ?, 'purchase', ?, ?, ?, 'purchase', ?, ?, ?)`,
          [
            workshopId,
            itemId,
            qty,
            nextBalance,
            unitCost,
            input.supplier_name?.trim() || existing.supplier_name,
            input.note?.trim() || 'Stock purchase entry',
            actorUserId ?? null,
          ]
        );

        return this.getById(workshopId, itemId);
      });
    },

    adjustStock(
      workshopId: number,
      itemId: number,
      input: { quantity_delta: number; note: string },
      actorUserId?: number | null
    ): InventoryItemRow {
      const delta = Math.round(input.quantity_delta);
      if (delta === 0) {
        throw new AppError(400, 'INVALID_QUANTITY', 'Adjustment delta cannot be zero.');
      }
      return db.transaction(() => {
        const existing = this.getById(workshopId, itemId);
        const nextBalance = existing.quantity_on_hand + delta;
        if (nextBalance < 0) {
          throw new AppError(
            409,
            'NEGATIVE_STOCK_BLOCKED',
            `Cannot reduce ${existing.name} below 0 (on hand: ${existing.quantity_on_hand}).`
          );
        }

        db.run(
          `UPDATE inventory_items
           SET quantity_on_hand = ?, updated_at = datetime('now')
           WHERE id = ? AND workshop_id = ?`,
          [nextBalance, itemId, workshopId]
        );

        db.run(
          `INSERT INTO stock_movements (
            workshop_id, inventory_item_id, movement_type, quantity_delta, balance_after,
            unit_cost_paisa, reference_type, note, created_by_user_id
          ) VALUES (?, ?, 'adjustment', ?, ?, ?, 'manual_adjustment', ?, ?)`,
          [
            workshopId,
            itemId,
            delta,
            nextBalance,
            existing.purchase_cost_paisa,
            input.note.trim(),
            actorUserId ?? null,
          ]
        );

        return this.getById(workshopId, itemId);
      });
    },

    listMovements(workshopId: number, itemId?: number, limit = 100): StockMovementRow[] {
      if (itemId) {
        return db.all<StockMovementRow>(
          `SELECT m.*, i.sku, i.name AS part_name, u.name AS actor_name
           FROM stock_movements m
           JOIN inventory_items i ON i.id = m.inventory_item_id
           LEFT JOIN users u ON u.id = m.created_by_user_id
           WHERE m.workshop_id = ? AND m.inventory_item_id = ?
           ORDER BY m.created_at DESC, m.id DESC
           LIMIT ?`,
          [workshopId, itemId, limit]
        );
      }
      return db.all<StockMovementRow>(
        `SELECT m.*, i.sku, i.name AS part_name, u.name AS actor_name
         FROM stock_movements m
         JOIN inventory_items i ON i.id = m.inventory_item_id
         LEFT JOIN users u ON u.id = m.created_by_user_id
         WHERE m.workshop_id = ?
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ?`,
        [workshopId, limit]
      );
    },
  };
}
