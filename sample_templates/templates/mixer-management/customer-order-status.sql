SELECT w.order_no, o.menu_name, w.status, o.step, o.step_total,
  CASE WHEN w.status = 'chờ' THEN (
    SELECT count(*) FROM mixer_works ahead WHERE ahead.machine_id = w.machine_id
      AND ahead.order_no < w.order_no AND ahead.status IN ('chờ', 'đang pha chế')
  ) ELSE 0 END AS ahead,
  CASE WHEN w.status = 'chờ' AND o.dispatch_after <= unixepoch() AND NOT EXISTS (
    SELECT 1 FROM mixer_works active WHERE active.machine_id = w.machine_id
      AND (active.status = 'đang pha chế' OR (active.status = 'chờ' AND active.order_no < w.order_no))
  ) THEN 1 ELSE 0 END AS can_retry
FROM mixer_customer_orders o JOIN mixer_works w USING(work_id) JOIN mixer_links l USING(link_id)
WHERE o.request_id = :client_request_id AND o.link_id = :link_id AND w.machine_id = :machine_id
  AND w.staff_id = :staff_id AND l.enabled = 1;
