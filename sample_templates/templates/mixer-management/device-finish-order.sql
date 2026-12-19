DROP TABLE IF EXISTS temp._mixer_finish;
CREATE TEMP TABLE _mixer_finish AS
SELECT m.machine_id, m.enabled, w.work_id, w.status, w.staff_id, w.menu_id,
  w.order_no, o.menu_name, o.price, o.next_order_no,
  CASE WHEN :c2 = 'done' THEN 'xong' ELSE 'hủy' END AS final_status
FROM mixer_machines m
LEFT JOIN mixer_works w ON w.machine_id = m.machine_id AND w.order_no = CAST(:c1 AS INTEGER)
LEFT JOIN mixer_customer_orders o ON o.work_id = w.work_id
WHERE m.machine_id = (
  SELECT machine_id FROM mixer_machines WHERE ioid IN (:ioid, '<<ioid>>')
  ORDER BY ioid = :ioid DESC, machine_id LIMIT 1
)
  AND :c2 IN ('done', 'cancelled') AND CAST(:c1 AS TEXT) = CAST(CAST(:c1 AS INTEGER) AS TEXT)
  AND (CAST(:c1 AS INTEGER) = 0 OR (o.work_id IS NOT NULL
    AND w.status IN ('đang pha chế', CASE WHEN :c2 = 'done' THEN 'xong' ELSE 'hủy' END)));
INSERT INTO mixer_transactions(machine_id, staff_id, menu_id, order_no, consume, content, balance_change, balance_current, created_at)
SELECT r.machine_id, r.staff_id, r.menu_id, r.order_no, COALESCE(:c3, ''), r.menu_name, -r.price,
  s.balance - r.price, unixepoch() * 1000
FROM _mixer_finish r JOIN mixer_staff s USING(staff_id)
WHERE r.status = 'đang pha chế' AND r.final_status = 'xong';
UPDATE mixer_staff SET balance = balance - (SELECT price FROM _mixer_finish), updated_at = unixepoch() * 1000
WHERE staff_id = (SELECT staff_id FROM _mixer_finish WHERE status = 'đang pha chế' AND final_status = 'xong');
UPDATE mixer_works SET status = (SELECT final_status FROM _mixer_finish), updated_at = unixepoch() * 1000
WHERE work_id = (SELECT work_id FROM _mixer_finish WHERE status = 'đang pha chế');
UPDATE mixer_customer_orders SET step = step_total
WHERE work_id = (SELECT work_id FROM _mixer_finish WHERE status = 'đang pha chế' AND final_status = 'xong');
UPDATE mixer_machines SET consume_csv = :c4, updated_at = unixepoch() * 1000
WHERE machine_id = (SELECT machine_id FROM _mixer_finish WHERE status = 'đang pha chế' OR work_id IS NULL)
  AND :c4 IS NOT NULL;

DROP TABLE IF EXISTS temp._mixer_handoff;
CREATE TEMP TABLE _mixer_handoff AS
SELECT w.work_id, w.order_no
FROM mixer_works w JOIN mixer_customer_orders o USING(work_id) JOIN _mixer_finish f USING(machine_id)
WHERE f.enabled = 1 AND (
  (f.next_order_no = w.order_no AND w.status = 'đang pha chế')
  OR (f.work_id IS NULL AND w.status = 'đang pha chế' AND o.handoff_from = 0 AND o.step = 0)
  OR (f.next_order_no IS NULL AND (f.status = 'đang pha chế' OR f.work_id IS NULL)
    AND w.status = 'chờ' AND NOT EXISTS (
      SELECT 1 FROM mixer_works active WHERE active.machine_id = w.machine_id AND active.status = 'đang pha chế'
    ))
)
AND o.step_total > 0
ORDER BY w.order_no LIMIT 1;

UPDATE mixer_customer_orders SET next_order_no = COALESCE((SELECT order_no FROM _mixer_handoff), 0)
WHERE work_id = (SELECT work_id FROM _mixer_finish WHERE status = 'đang pha chế');
UPDATE mixer_customer_orders SET handoff_from = COALESCE((SELECT order_no FROM _mixer_finish), 0)
WHERE work_id = (SELECT work_id FROM _mixer_handoff)
  AND EXISTS (SELECT 1 FROM mixer_works WHERE work_id = mixer_customer_orders.work_id AND status = 'chờ');
UPDATE mixer_works SET status = 'đang pha chế', updated_at = unixepoch() * 1000
WHERE work_id = (SELECT work_id FROM _mixer_handoff) AND status = 'chờ';

SELECT CAST(n.order_no AS TEXT) AS c1, s.phone AS c2, CAST(o.step_total AS TEXT) AS c3,
  o.stage_ids AS c4, o.quantities AS c5, o.menu_name AS c6, o.units AS c7, 'OK' AS c8
FROM _mixer_handoff n JOIN mixer_customer_orders o USING(work_id)
JOIN mixer_works w USING(work_id) JOIN mixer_staff s USING(staff_id)
UNION ALL
SELECT '0', '', '0', '', '', '', '', CASE WHEN EXISTS (SELECT 1 FROM _mixer_finish) THEN 'OK' ELSE 'REJECTED' END
WHERE NOT EXISTS (SELECT 1 FROM _mixer_handoff);
