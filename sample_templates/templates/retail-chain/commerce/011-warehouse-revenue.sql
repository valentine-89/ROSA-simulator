-- Business binding only; hardware credentials and commands stay in their existing tables.
CREATE TABLE IF NOT EXISTS rc3_warehouse_bindings(
 camera_id TEXT PRIMARY KEY REFERENCES retail_pilot_config(camera_id),
 store_id TEXT NOT NULL REFERENCES rc3_stores(store_id),
 machine_id TEXT NOT NULL UNIQUE REFERENCES rc3_machines(machine_id),
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rc3_warehouse_sales(
 session_id TEXT PRIMARY KEY REFERENCES retail_pilot_sessions(session_id),
 payment_id TEXT NOT NULL UNIQUE REFERENCES rc3_revenue_sales(payment_id),
 request_id TEXT NOT NULL UNIQUE REFERENCES rc3_requests(request_id),
 machine_id TEXT NOT NULL REFERENCES rc3_machines(machine_id),
 event_id TEXT NOT NULL UNIQUE,
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rc3_warehouse_sale_items(
 payment_id TEXT NOT NULL REFERENCES rc3_revenue_sales(payment_id),
 sku TEXT NOT NULL,product_id TEXT NOT NULL,
 quantity INTEGER NOT NULL CHECK(typeof(quantity)='integer' AND quantity>0),
 unit_price INTEGER NOT NULL,cost_price INTEGER,supplier_id TEXT,supplier_phone TEXT,
 PRIMARY KEY(payment_id,sku)
);
CREATE TRIGGER IF NOT EXISTS rc3_warehouse_sales_no_update BEFORE UPDATE ON rc3_warehouse_sales BEGIN SELECT RAISE(ABORT,'WAREHOUSE_REVENUE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS rc3_warehouse_sales_no_delete BEFORE DELETE ON rc3_warehouse_sales BEGIN SELECT RAISE(ABORT,'WAREHOUSE_REVENUE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS rc3_warehouse_items_no_update BEFORE UPDATE ON rc3_warehouse_sale_items BEGIN SELECT RAISE(ABORT,'WAREHOUSE_REVENUE_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS rc3_warehouse_items_no_delete BEFORE DELETE ON rc3_warehouse_sale_items BEGIN SELECT RAISE(ABORT,'WAREHOUSE_REVENUE_IMMUTABLE'); END;
CREATE TABLE IF NOT EXISTS rc3_warehouse_refunds(
 refund_entry_id TEXT NOT NULL REFERENCES retail_pilot_ledger(entry_id),
 allocation_id TEXT NOT NULL REFERENCES rc3_revenue_allocations(allocation_id),
 transaction_id TEXT NOT NULL UNIQUE REFERENCES retail_pilot_ledger(entry_id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND abs(amount)<=1000000000000),
 created_at INTEGER NOT NULL,PRIMARY KEY(refund_entry_id,allocation_id)
);
CREATE TRIGGER IF NOT EXISTS rc3_warehouse_refunds_no_update BEFORE UPDATE ON rc3_warehouse_refunds BEGIN SELECT RAISE(ABORT,'WAREHOUSE_REFUND_IMMUTABLE'); END;
CREATE TRIGGER IF NOT EXISTS rc3_warehouse_refunds_no_delete BEFORE DELETE ON rc3_warehouse_refunds BEGIN SELECT RAISE(ABORT,'WAREHOUSE_REFUND_IMMUTABLE'); END;
