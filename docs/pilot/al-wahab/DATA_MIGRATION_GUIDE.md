# Al Wahab Workshop — Existing Data Migration Guide

Use **Import Center (`/imports`, Owner only)** to gradually bring Al Wahab Workshop's existing notebooks, registers, or Excel spreadsheets into GarageFlow without disturbing live billing.

---

## Recommended Import Order

Import in this exact order so relationships connect cleanly:

1. **Customers** (`name`, `phone`, `email`, `address`)
   - Duplicate check: matches normalized Pakistani phone numbers (`0300-1234567` = `923001234567`). Existing customers are **skipped**, never overwritten.
2. **Vehicles** (`registration_number`, `make`, `model`, `year`, `vehicle_type`, `customer_reference`)
   - `customer_reference` matches either the customer's phone number or exact name.
   - `vehicle_type` accepts `car`, `motorcycle`, or `other`.
   - Duplicate check: matches uppercase `registration_number`.
3. **Spare Parts** (`sku`, `name`, `purchase_cost`, `selling_price`, `quantity`, `reorder_level`)
   - Duplicate check: matches uppercase `sku`.
   - Opening stock `> 0` automatically creates an audit-tracked `initial` entry in `stock_movements`.
4. **Services** (`name`, `description`, `default_labour_pkr`, `estimated_minutes`, `category`)
   - Duplicate check: matches lowercase service `name`.

---

## Safe Migration Procedure

1. Create a fresh backup in **Settings → Database Backup & Recovery** before starting any bulk import.
2. Open **Import Center (`/imports`)**, select the entity tab, and click **Download Template CSV** to inspect column names.
3. Export your Excel sheet as **CSV UTF-8 (Comma delimited) (*.csv)**.
4. Upload the CSV (up to 2,000 rows per batch), adjust **Column Mapping** if your spreadsheet uses different column titles, and click **Preview & Detect Duplicates**.
5. Fix any highlighted red validation rows in your spreadsheet or verify skipped duplicates, then click **Import Valid Records**.
6. Review **Import History** and spot-check 5 imported records in **Customers**, **Vehicles**, or **Inventory**.
