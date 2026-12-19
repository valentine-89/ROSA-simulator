const schema = `CREATE TABLE IF NOT EXISTS warehouse_payments(
  request_id TEXT PRIMARY KEY, command_id TEXT NOT NULL UNIQUE, program TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','paid')), phone TEXT NOT NULL,
  items TEXT NOT NULL, created_at TEXT NOT NULL, paid_at TEXT,
  payment_ref TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT ''
);`;
function paymentMacros() {
  const scope = `EXISTS(SELECT 1 FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
    WHERE e.request_id=p.request_id AND c.sync_id=:sync_id)`;
  return [
    {name:'warehouse-payment-prepare',source:`
      DROP TABLE IF EXISTS temp._warehouse_payment_guard;
      CREATE TEMP TABLE _warehouse_payment_guard(valid INTEGER NOT NULL CHECK(valid=1));
      INSERT INTO _warehouse_payment_guard SELECT CASE WHEN
        length(:program) BETWEEN 2 AND 5 AND substr(:program,1,1)='N' AND substr(:program,2) NOT GLOB '*[^0-9]*'
        AND length(:request_id) BETWEEN 1 AND 96 AND :request_id NOT GLOB '*[^A-Za-z0-9_-]*'
        AND length(trim(:phone)) BETWEEN 8 AND 16 AND trim(:phone) NOT GLOB '*[^0-9+]*'
        AND instr(substr(trim(:phone),2),'+')=0
        AND EXISTS(SELECT 1 FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
          WHERE c.sync_id=:sync_id AND e.camera_id=:camera_id AND e.request_id=:request_id AND e.status='applied')
        AND EXISTS(SELECT 1 FROM warehouse_items WHERE request_id=:request_id AND delta IS NOT NULL AND delta<>0)
        AND NOT EXISTS(SELECT 1 FROM warehouse_items WHERE request_id=:request_id AND (
          sku='' OR instr(sku,',')>0 OR instr(sku,char(34))>0 OR instr(sku,char(92))>0
          OR instr(sku,'<')>0 OR instr(sku,'>')>0 OR instr(sku,char(0))>0
          OR sku GLOB ('*['||char(1)||'-'||char(31)||char(127)||']*')
          OR quantity<0 OR quantity>9007199254740991 OR abs(delta)>9007199254740991))
        AND NOT EXISTS(SELECT 1 FROM warehouse_payments WHERE request_id=:request_id AND (state='paid' OR phone<>trim(:phone)))
        THEN 1 ELSE 0 END;
      INSERT OR IGNORE INTO warehouse_payments(request_id,command_id,program,state,phone,items,created_at)
        SELECT :request_id,'warehouse-pay-'||lower(hex(randomblob(16))),:program,'pending',trim(:phone),
          (SELECT json_group_array(json_object('sku',sku,'quantity',quantity,'delta',delta))
            FROM (SELECT sku,quantity,delta FROM warehouse_items WHERE request_id=:request_id ORDER BY sku)),
          strftime('%Y-%m-%dT%H:%M:%fZ','now');
      INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only)
        SELECT p.command_id,p.program||','||json_quote(p.request_id)||',"<<phone>>",'||
          json_quote((SELECT group_concat(json_extract(value,'$.sku'),',') FROM json_each(p.items)))||','||
          json_quote((SELECT group_concat(json_extract(value,'$.quantity'),',') FROM json_each(p.items)))||','||
          json_quote((SELECT group_concat(COALESCE(json_extract(value,'$.delta'),''),',') FROM json_each(p.items))),
          0,1,:sync_id,'{}',1,0
        FROM warehouse_payments p WHERE p.request_id=:request_id;
      DROP TABLE _warehouse_payment_guard;
      SELECT request_id,command_id,state FROM warehouse_payments WHERE request_id=:request_id;
    `},
    {name:'warehouse-payment-check',source:`
      SELECT CASE WHEN p.state='paid' THEN 'PAID' ELSE 'READY' END AS c1,
        p.request_id AS c2,p.state AS c3,p.phone AS c4,
        (SELECT group_concat(json_extract(value,'$.sku'),',') FROM json_each(p.items)) AS c5,
        (SELECT group_concat(json_extract(value,'$.quantity'),',') FROM json_each(p.items)) AS c6,
        (SELECT group_concat(COALESCE(json_extract(value,'$.delta'),''),',') FROM json_each(p.items)) AS c7
      FROM warehouse_payments p WHERE p.request_id=:c1 AND ${scope}
      UNION ALL SELECT 'NOT_FOUND',:c1,'','','','','' WHERE NOT EXISTS(
        SELECT 1 FROM warehouse_payments p WHERE p.request_id=:c1 AND ${scope});
    `},
    {name:'warehouse-payment-result',source:`
      DROP TABLE IF EXISTS temp._warehouse_payment_result_guard;
      CREATE TEMP TABLE _warehouse_payment_result_guard(valid INTEGER NOT NULL CHECK(valid=1));
      INSERT INTO _warehouse_payment_result_guard SELECT CASE WHEN :c2='paid'
        AND length(trim(COALESCE(:c3,''))) BETWEEN 1 AND 160 AND length(COALESCE(:c4,''))<=500
        AND EXISTS(SELECT 1 FROM warehouse_payments p WHERE p.request_id=:c1 AND ${scope}
          AND (p.state='pending' OR (p.state='paid' AND p.payment_ref=trim(:c3))))
        THEN 1 ELSE 0 END;
      UPDATE warehouse_payments SET state='paid',paid_at=strftime('%Y-%m-%dT%H:%M:%fZ','now'),
        payment_ref=trim(:c3),note=COALESCE(:c4,'') WHERE request_id=:c1 AND state='pending';
      UPDATE warehouse_events SET status='paid' WHERE request_id=:c1 AND status='applied';
      UPDATE system_cmds SET enabled=0 WHERE cmd_id=(SELECT command_id FROM warehouse_payments WHERE request_id=:c1);
      DROP TABLE _warehouse_payment_result_guard;
      SELECT 'OK' AS c1,request_id AS c2,state AS c3,payment_ref AS c4 FROM warehouse_payments WHERE request_id=:c1;
    `}
  ];
}
module.exports = {schema,paymentMacros};
