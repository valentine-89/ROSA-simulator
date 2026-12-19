INSERT INTO mixer_edit_checks (slot, valid_input, unchanged, unique_name)
VALUES (1,
  CASE
    WHEN length(trim(COALESCE(:name, ''))) NOT BETWEEN 1 AND 80
    OR length(COALESCE(:catalog, '')) > 60
    OR (COALESCE(:image_url, '') <> '' AND (length(:image_url) > 700 OR :image_url NOT LIKE 'https://%'))
    OR COALESCE(CAST(:price AS REAL), -1) NOT BETWEEN 0 AND 999999999
    OR NOT EXISTS (SELECT 1 FROM mixer_distributors WHERE distributor_id = :distributor_id) THEN 0
    WHEN COALESCE(json_valid(:recipe_json), 0) <> 1 THEN 0
    WHEN json_type(:recipe_json) <> 'array'
    OR json_array_length(:recipe_json) NOT BETWEEN 1 AND 32
    OR EXISTS (
      SELECT 1 FROM json_each(:recipe_json) item
      WHERE item.type <> 'array'
        OR json_type(item.value, '$[0]') IS NOT 'integer'
        OR COALESCE(json_type(item.value, '$[1]'), '') NOT IN ('integer', 'real')
        OR json_extract(item.value, '$[1]') NOT BETWEEN 0.0001 AND 99999
        OR NOT EXISTS (
          SELECT 1 FROM mixer_stages s WHERE s.distributor_id = :distributor_id
            AND s.stage_id = json_extract(item.value, '$[0]') AND s.enabled = 1
        )
    ) OR EXISTS (
      SELECT 1 FROM json_each(:recipe_json)
      GROUP BY json_extract(value, '$[0]') HAVING count(*) > 1
    ) THEN 0
    ELSE 1
  END,
  NOT ((COALESCE(:expected, '') = '' AND EXISTS (
      SELECT 1 FROM mixer_menus WHERE menu_id = :menu_id
    )) OR (COALESCE(:expected, '') <> '' AND NOT EXISTS (
      SELECT 1 FROM mixer_menus WHERE menu_id = :menu_id AND distributor_id = :distributor_id
        AND updated_at = CAST(:expected AS INTEGER)
    ))),
  NOT (EXISTS (
    SELECT 1 FROM mixer_menus WHERE distributor_id = :distributor_id AND menu_id <> :menu_id
      AND name = trim(:name) COLLATE NOCASE AND enabled = 1
  )));

INSERT INTO mixer_menus (menu_id, distributor_id, name, catalog, menu_index, price, image_url, created_at, updated_at)
VALUES (:menu_id, :distributor_id, trim(:name), trim(COALESCE(:catalog, '')),
  (SELECT COALESCE(MAX(menu_index), 0) + 1 FROM mixer_menus WHERE distributor_id = :distributor_id),
  CAST(:price AS REAL), COALESCE(:image_url, ''), unixepoch() * 1000, unixepoch() * 1000)
ON CONFLICT(menu_id) DO UPDATE SET name = excluded.name, catalog = excluded.catalog, price = excluded.price, image_url = excluded.image_url,
  enabled = 1, updated_at = max(mixer_menus.updated_at + 1, excluded.updated_at);

DELETE FROM mixer_menu_ingredients WHERE menu_id = :menu_id;
INSERT INTO mixer_menu_ingredients (menu_id, stage_id, quantity, sort_order)
SELECT :menu_id, json_extract(value, '$[0]'), json_extract(value, '$[1]'), CAST(key AS INTEGER) + 1
FROM json_each(:recipe_json);

DELETE FROM mixer_edit_checks WHERE slot = 1;
SELECT 'OK' AS c1;
