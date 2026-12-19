DROP TABLE IF EXISTS temp._mixer_device_report;
CREATE TEMP TABLE _mixer_device_report AS
SELECT w.*, o.menu_name, o.price, o.step_total, o.step,
  CASE
    WHEN :c2 = 'started' AND w.status = 'chờ' AND o.step_total > 0
      AND NOT EXISTS (SELECT 1 FROM mixer_works other WHERE other.machine_id = w.machine_id
        AND (other.status = 'đang pha chế' OR (other.status = 'chờ' AND other.order_no < w.order_no)))
      THEN 'đang pha chế'
    WHEN :c2 = 'mixing' AND w.status = 'đang pha chế' AND CAST(:c3 AS INTEGER) BETWEEN 1 AND o.step_total
      THEN w.status
  END AS next_status
FROM mixer_works w JOIN mixer_machines m USING(machine_id) JOIN mixer_customer_orders o USING(work_id)
WHERE m.machine_id = (
  SELECT machine_id FROM mixer_machines
  WHERE ioid IN (:ioid, '<<ioid>>')
  ORDER BY ioid = :ioid DESC, machine_id LIMIT 1
) AND w.order_no = CAST(:c1 AS INTEGER)
ORDER BY CASE WHEN m.ioid = :ioid THEN 0 ELSE 1 END, w.work_id LIMIT 1;
UPDATE mixer_customer_orders
SET step = CASE WHEN :c2 = 'mixing' THEN max(step, CAST(:c3 AS INTEGER)) ELSE step END
WHERE work_id = (SELECT work_id FROM _mixer_device_report WHERE next_status IS NOT NULL);
UPDATE mixer_works SET status = (SELECT next_status FROM _mixer_device_report), updated_at = unixepoch() * 1000
WHERE work_id = (SELECT work_id FROM _mixer_device_report WHERE next_status IS NOT NULL);
SELECT CASE WHEN next_status IS NOT NULL
  OR (:c2 = 'started' AND status = 'đang pha chế')
  THEN 'OK' ELSE 'REJECTED' END AS c1
FROM _mixer_device_report
UNION ALL SELECT 'REJECTED' WHERE NOT EXISTS (SELECT 1 FROM _mixer_device_report);
