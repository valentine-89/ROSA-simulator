CREATE TABLE mixer_customer_orders (
  request_id TEXT PRIMARY KEY,
  work_id TEXT NOT NULL UNIQUE REFERENCES mixer_works(work_id),
  link_id TEXT NOT NULL REFERENCES mixer_links(link_id),
  menu_name TEXT NOT NULL,
  price REAL NOT NULL,
  stage_ids TEXT NOT NULL,
  quantities TEXT NOT NULL,
  units TEXT NOT NULL,
  step INTEGER NOT NULL DEFAULT 0,
  step_total INTEGER NOT NULL DEFAULT 0,
  dispatch_after INTEGER NOT NULL DEFAULT 0,
  next_order_no INTEGER,
  handoff_from INTEGER
);
CREATE INDEX idx_mixer_customer_orders_link ON mixer_customer_orders(link_id);
