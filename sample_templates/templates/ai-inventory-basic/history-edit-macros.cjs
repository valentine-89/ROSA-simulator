// Template-only macros, shared by new samples and in-place upgrades.
module.exports = function historyEditMacros() {
  const macros = [];
  const add = (name, source) => macros.push({name, source: source.trim()});
  // Manual corrections use the existing dashboard /data macro flow and its transaction.
  const editVersion = `json_array(e.status,e.actor,c.revision,json_extract(e.result_json,'$.manual_correction.updated_at'),
    (SELECT group_concat(quantity,',') FROM (SELECT quantity FROM warehouse_items WHERE request_id=e.request_id ORDER BY sku)))`;
  add('warehouse-history-edit-context', `SELECT e.request_id,e.status,
    ${editVersion} AS edit_version,
    (SELECT json_group_array(json_object('sku',sku,'name',name,'quantity',quantity)) FROM (
      SELECT sku,name,quantity FROM warehouse_items WHERE request_id=e.request_id
      UNION ALL SELECT p.sku,p.name,0
      FROM warehouse_products p WHERE p.sync_id=c.sync_id AND p.enabled=1 AND e.revision=c.revision
        AND NOT EXISTS(SELECT 1 FROM warehouse_items WHERE request_id=e.request_id)
    )) AS items
    FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
    WHERE c.sync_id=:sync_id AND e.camera_id=:camera_id AND e.request_id=:request_id;`);
  add('warehouse-history-edit', `
    DROP TABLE IF EXISTS temp._warehouse_edit_guard;
    CREATE TEMP TABLE _warehouse_edit_guard(valid INTEGER NOT NULL CHECK(valid=1));
    INSERT INTO _warehouse_edit_guard SELECT CASE WHEN
      length(trim(COALESCE(:phone,''))) BETWEEN 8 AND 16 AND trim(:phone) NOT GLOB '*[^0-9+]*'
      AND instr(substr(trim(:phone),2),'+')=0
      AND EXISTS(SELECT 1 FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
        WHERE c.sync_id=:sync_id AND e.camera_id=:camera_id AND e.request_id=:request_id
          AND ${editVersion}=:edit_version)
      AND json_valid(:items) AND json_type(:items)='array' AND json_array_length(:items) BETWEEN 1 AND 100
      AND NOT EXISTS(SELECT 1 FROM json_each(:items) WHERE json_type(value,'$.sku') IS NOT 'text'
        OR json_type(value,'$.quantity') IS NOT 'integer' OR json_extract(value,'$.quantity') NOT BETWEEN 0 AND 9007199254740991)
      AND (SELECT count(DISTINCT json_extract(value,'$.sku')) FROM json_each(:items))=json_array_length(:items)
      THEN 1 ELSE 0 END;
    DROP TABLE IF EXISTS temp._warehouse_edit_items;
    CREATE TEMP TABLE _warehouse_edit_items AS
      SELECT sku,name FROM warehouse_items WHERE request_id=:request_id
      UNION ALL SELECT p.sku,p.name
      FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
      JOIN warehouse_products p ON p.sync_id=c.sync_id AND p.enabled=1
      WHERE e.request_id=:request_id AND e.revision=c.revision
        AND NOT EXISTS(SELECT 1 FROM warehouse_items WHERE request_id=:request_id);
    INSERT INTO _warehouse_edit_guard SELECT CASE WHEN
      (SELECT count(*) FROM _warehouse_edit_items)=json_array_length(:items)
      AND NOT EXISTS(SELECT 1 FROM json_each(:items) j WHERE NOT EXISTS(
        SELECT 1 FROM _warehouse_edit_items i WHERE i.sku=json_extract(j.value,'$.sku')))
      THEN 1 ELSE 0 END;
    INSERT INTO warehouse_items(request_id,sku,name,quantity)
      SELECT :request_id,i.sku,i.name,json_extract(j.value,'$.quantity')
      FROM _warehouse_edit_items i JOIN json_each(:items) j ON json_extract(j.value,'$.sku')=i.sku
      WHERE 1 ON CONFLICT(request_id,sku) DO UPDATE SET quantity=excluded.quantity;
    UPDATE warehouse_events SET actor=trim(:phone),status='applied',error=NULL,
      result_json=json_set(result_json,'$.manual_correction',json_object('phone',trim(:phone),
        'updated_at',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'items',json(:items)))
      WHERE request_id=:request_id;
    UPDATE warehouse_items AS current SET delta=current.quantity-(
      SELECT previous.quantity FROM warehouse_items previous JOIN warehouse_events p ON p.request_id=previous.request_id
      JOIN warehouse_events e ON e.request_id=current.request_id
      WHERE p.camera_id=e.camera_id AND p.status='applied' AND previous.sku=current.sku
        AND (p.requested_at<e.requested_at OR (p.requested_at=e.requested_at AND p.rowid<e.rowid))
      ORDER BY p.requested_at DESC,p.rowid DESC LIMIT 1)
      WHERE request_id IN (SELECT request_id FROM warehouse_events WHERE camera_id=:camera_id AND status='applied');
    DROP TABLE _warehouse_edit_items;
    DROP TABLE _warehouse_edit_guard;
    SELECT request_id,status FROM warehouse_events WHERE request_id=:request_id;
  `);
  return macros;
};
