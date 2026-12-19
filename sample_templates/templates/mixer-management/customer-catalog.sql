WITH link AS (
  SELECT l.distributor_id, l.title, l.machine_id, m.name AS machine_name,
    m.enabled = 1 AND s.enabled = 1 AND length(trim(s.phone)) > 0
      AND m.ioid IN (:ioid, '<<ioid>>') AS available
  FROM mixer_links l JOIN mixer_machines m USING(machine_id) JOIN mixer_staff s USING(staff_id)
  WHERE l.link_id = :link_id AND l.machine_id = :machine_id AND l.staff_id = :staff_id AND l.enabled = 1
)
SELECT 'link' AS row_type, title, machine_name, available,
  NULL AS menu_id, NULL AS menu_name, NULL AS catalog, NULL AS price, NULL AS image_url, NULL AS description,
  0 AS menu_index
FROM link
UNION ALL
SELECT 'menu', NULL, NULL, NULL, m.menu_id, m.name, m.catalog, m.price, m.image_url, m.description, m.menu_index
FROM mixer_menus m JOIN link l USING(distributor_id)
WHERE m.enabled = 1 AND EXISTS (SELECT 1 FROM mixer_menu_ingredients WHERE menu_id = m.menu_id)
ORDER BY menu_index;
