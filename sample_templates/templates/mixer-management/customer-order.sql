DROP TABLE IF EXISTS temp._mixer_new_customer_order;
CREATE TEMP TABLE _mixer_new_customer_order AS
SELECT l.link_id, l.machine_id, l.staff_id, m.menu_id, m.name AS menu_name, m.price,
  a.last_order_no + 1 AS order_no, 'ORDER-' || lower(hex(randomblob(16))) AS work_id
FROM mixer_links l
JOIN mixer_machines a USING(machine_id)
JOIN mixer_staff s USING(staff_id)
JOIN mixer_menus m ON m.distributor_id = l.distributor_id AND m.menu_id = :menu_id
WHERE l.page_id = :page_id AND a.ioid IN (:ioid, '<<ioid>>')
  AND l.enabled = 1 AND a.enabled = 1 AND s.enabled = 1 AND length(trim(s.phone)) > 0 AND m.enabled = 1
  AND length(:client_request_id) = 32 AND :client_request_id NOT GLOB '*[^0-9a-f]*'
  AND NOT EXISTS (SELECT 1 FROM mixer_customer_orders WHERE request_id = :client_request_id)
  AND EXISTS (SELECT 1 FROM mixer_menu_ingredients WHERE menu_id = m.menu_id)
  AND (SELECT count(*) FROM mixer_works w WHERE w.machine_id = l.machine_id AND w.status IN ('chờ', 'đang pha chế')) < 20;
UPDATE mixer_machines SET last_order_no = last_order_no + 1
WHERE machine_id = (SELECT machine_id FROM _mixer_new_customer_order);
INSERT INTO mixer_works (work_id, machine_id, staff_id, menu_id, status, order_no, created_at, updated_at)
SELECT work_id, machine_id, staff_id, menu_id, 'chờ', order_no, unixepoch() * 1000, unixepoch() * 1000
FROM _mixer_new_customer_order;
INSERT INTO mixer_customer_orders (request_id, work_id, link_id, menu_name, price, stage_ids, quantities, units, step_total)
SELECT :client_request_id, n.work_id, n.link_id, n.menu_name, n.price,
  group_concat(i.stage_id ORDER BY i.sort_order, i.stage_id),
  group_concat(i.quantity ORDER BY i.sort_order, i.stage_id),
  group_concat(s.unit ORDER BY i.sort_order, i.stage_id), count(*)
FROM _mixer_new_customer_order n JOIN mixer_menu_ingredients i USING(menu_id)
JOIN mixer_menus a USING(menu_id) JOIN mixer_stages s ON s.stage_id = i.stage_id AND s.distributor_id = a.distributor_id
GROUP BY n.work_id;
DROP TABLE IF EXISTS temp._mixer_customer_result;
CREATE TEMP TABLE _mixer_customer_result AS
SELECT w.machine_id, w.order_no, o.menu_name, w.status
FROM mixer_customer_orders o JOIN mixer_works w USING(work_id) JOIN mixer_links l USING(link_id)
JOIN mixer_machines m ON m.machine_id = w.machine_id
WHERE o.request_id = :client_request_id AND l.page_id = :page_id AND l.enabled = 1
  AND m.enabled = 1 AND m.ioid IN (:ioid, '<<ioid>>');

DROP TABLE IF EXISTS temp._mixer_dispatch;
CREATE TEMP TABLE _mixer_dispatch AS
SELECT w.work_id, w.order_no, s.phone AS staff_number, o.step_total, o.stage_ids, o.quantities, o.menu_name, o.units
FROM mixer_works w JOIN mixer_customer_orders o USING(work_id) JOIN mixer_staff s USING(staff_id)
WHERE w.machine_id = (SELECT machine_id FROM _mixer_customer_result WHERE status = 'chờ')
  AND w.status = 'chờ' AND o.step_total > 0
  AND NOT EXISTS (SELECT 1 FROM mixer_works active WHERE active.machine_id = w.machine_id AND active.status = 'đang pha chế')
ORDER BY w.order_no LIMIT 1;
DELETE FROM _mixer_dispatch WHERE work_id IN (
  SELECT work_id FROM mixer_customer_orders WHERE dispatch_after > unixepoch()
);
UPDATE mixer_customer_orders SET dispatch_after = unixepoch() + 30 WHERE work_id = (SELECT work_id FROM _mixer_dispatch);

SELECT 'OK' AS code, r.order_no, r.menu_name, r.status,
  d.order_no AS dispatch_order, d.staff_number, d.step_total, d.stage_ids, d.quantities, d.menu_name AS dispatch_name, d.units
FROM _mixer_customer_result r LEFT JOIN _mixer_dispatch d ON 1;
