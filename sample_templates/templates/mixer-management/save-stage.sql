INSERT INTO mixer_edit_checks (slot, valid_input, unchanged, unique_name, available)
VALUES (1,
  COALESCE(CAST(:stage_id AS INTEGER) BETWEEN 1 AND 100
    AND :stage_id = CAST(CAST(:stage_id AS INTEGER) AS TEXT)
    AND length(trim(:name)) BETWEEN 1 AND 80 AND length(trim(:unit)) BETWEEN 1 AND 24
    AND EXISTS (SELECT 1 FROM mixer_distributors WHERE distributor_id = :distributor_id), 0),
  COALESCE(NULLIF(:previous_code, '') IS NULL OR EXISTS (
    SELECT 1 FROM mixer_stages WHERE distributor_id = :distributor_id
      AND stage_id = CAST(:previous_code AS INTEGER)
      AND name = :expected_name AND unit = :expected_unit AND enabled = CAST(:expected_enabled AS INTEGER)
  ), 0),
  NOT EXISTS (
    SELECT 1 FROM mixer_stages WHERE distributor_id = :distributor_id
      AND stage_id <> COALESCE(CAST(NULLIF(:previous_code, '') AS INTEGER), 0)
      AND name = trim(:name) COLLATE NOCASE AND enabled = 1
  ),
  COALESCE(NULLIF(:previous_code, '') IS NULL OR :previous_code = :stage_id OR NOT EXISTS (
    SELECT 1 FROM mixer_customer_orders o JOIN mixer_works w USING(work_id) JOIN mixer_menus m ON m.menu_id = w.menu_id
    WHERE m.distributor_id = :distributor_id AND w.status IN ('chờ', 'đang pha chế')
      AND instr(',' || o.stage_ids || ',', ',' || :previous_code || ',') > 0
  ), 0));

INSERT INTO mixer_stages (stage_id, distributor_id, name, unit, sort_order, enabled)
SELECT CAST(:stage_id AS INTEGER), :distributor_id, trim(:name), trim(:unit),
  (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM mixer_stages WHERE distributor_id = :distributor_id), 1
WHERE NULLIF(:previous_code, '') IS NULL;

UPDATE mixer_stages SET stage_id = CAST(:stage_id AS INTEGER), name = trim(:name), unit = trim(:unit), enabled = 1
WHERE distributor_id = :distributor_id AND stage_id = CAST(:previous_code AS INTEGER);

UPDATE mixer_menus SET updated_at = max(updated_at + 1, unixepoch() * 1000)
WHERE distributor_id = :distributor_id AND CAST(:previous_code AS INTEGER) <> CAST(:stage_id AS INTEGER)
  AND menu_id IN (SELECT menu_id FROM mixer_menu_ingredients WHERE stage_id = CAST(:previous_code AS INTEGER));

UPDATE mixer_menu_ingredients SET stage_id = CAST(:stage_id AS INTEGER)
WHERE stage_id = CAST(:previous_code AS INTEGER) AND stage_id <> CAST(:stage_id AS INTEGER)
  AND menu_id IN (SELECT menu_id FROM mixer_menus WHERE distributor_id = :distributor_id);

UPDATE mixer_machine_positions SET stage_id = CAST(:stage_id AS INTEGER)
WHERE stage_id = CAST(:previous_code AS INTEGER) AND stage_id <> CAST(:stage_id AS INTEGER)
  AND machine_id IN (SELECT machine_id FROM mixer_machines WHERE distributor_id = :distributor_id);

DELETE FROM mixer_edit_checks WHERE slot = 1;
SELECT 'OK' AS c1;
