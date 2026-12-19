'use strict';

// Upgrade macros only. Never replace live warehouse data or private callbacks.
function install(db) {
  const put=db.prepare('INSERT INTO system_macros(name,source,enabled) VALUES (?,?,1) ON CONFLICT(name) DO UPDATE SET source=excluded.source,enabled=1');
  const protectedSources=['warehouse_payments','m213_qr_events'].filter(name=>db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const protectedIds=protectedSources.length?protectedSources.map(name=>'SELECT request_id FROM '+name).join(' UNION '):'SELECT NULL AS request_id WHERE 0';
  for(const name of ['warehouse-history','warehouse-history-admin']) {
    let source=db.prepare('SELECT source FROM system_macros WHERE name=?').get(name)?.source;
    if(!source)throw Error('Missing history macro: '+name);
    if(!source.includes(':only_changes'))source=source.replace('ORDER BY e.requested_at DESC',`AND e.status<>'deleted'
      AND (COALESCE(CAST(:only_changes AS INTEGER),0)<>1 OR EXISTS(
        SELECT 1 FROM warehouse_items changed WHERE changed.request_id=e.request_id AND changed.delta<>0))
    ORDER BY e.requested_at DESC`);
    if(!source.includes(':only_changes'))throw Error('Unrecognized history macro: '+name);
    put.run(name,source);
  }
  // A deleted request remains as a tombstone so a repeated camera callback cannot restore it.
  for(const name of ['warehouse-event','warehouse-event-admin','warehouse-history-edit-context','warehouse-history-edit']) {
    const row=db.prepare('SELECT source FROM system_macros WHERE name=?').get(name);
    if(row&&!row.source.includes("e.status<>'deleted'"))put.run(name,row.source.replaceAll('e.request_id=:request_id',"e.request_id=:request_id AND e.status<>'deleted'"));
  }
  const version=`json_array(e.status,e.result_json,c.revision,
    (SELECT json_group_array(json_array(sku,quantity,delta)) FROM
      (SELECT sku,quantity,delta FROM warehouse_items WHERE request_id=e.request_id ORDER BY sku)))`;
  put.run('warehouse-history-delete-context',`SELECT e.request_id,${version} AS delete_version
    FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
    WHERE c.sync_id=:sync_id AND e.camera_id=:camera_id AND e.request_id=:request_id AND e.status<>'deleted';`);
  put.run('warehouse-history-delete',`
    DROP TABLE IF EXISTS temp._warehouse_delete_guard;
    CREATE TEMP TABLE _warehouse_delete_guard(valid INTEGER NOT NULL CHECK(valid=1));
    INSERT INTO _warehouse_delete_guard SELECT CASE WHEN
      length(trim(COALESCE(:phone,''))) BETWEEN 8 AND 16 AND trim(:phone) NOT GLOB '*[^0-9+]*'
      AND instr(substr(trim(:phone),2),'+')=0
      AND EXISTS(SELECT 1 FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
        WHERE c.sync_id=:sync_id AND e.camera_id=:camera_id AND e.request_id=:request_id
          AND e.status NOT IN ('deleted','paid') AND ${version}=:delete_version)
      AND :request_id NOT IN (${protectedIds}) THEN 1 ELSE 0 END;
    DROP TABLE IF EXISTS temp._warehouse_delete_deltas;
    CREATE TEMP TABLE _warehouse_delete_deltas AS
      SELECT current.request_id,current.sku,current.delta AS old_delta,current.quantity-(
        SELECT previous.quantity FROM warehouse_items previous JOIN warehouse_events p ON p.request_id=previous.request_id
        WHERE p.camera_id=e.camera_id AND p.status IN ('applied','paid') AND previous.sku=current.sku
          AND p.request_id<>:request_id
          AND (p.requested_at<e.requested_at OR (p.requested_at=e.requested_at AND p.rowid<e.rowid))
        ORDER BY p.requested_at DESC,p.rowid DESC LIMIT 1) AS new_delta
      FROM warehouse_items current JOIN warehouse_events e ON e.request_id=current.request_id
      WHERE e.camera_id=:camera_id AND e.status IN ('applied','paid') AND e.request_id<>:request_id;
    INSERT INTO _warehouse_delete_guard SELECT CASE WHEN NOT EXISTS(
      SELECT 1 FROM _warehouse_delete_deltas d JOIN warehouse_events e ON e.request_id=d.request_id
      WHERE d.old_delta IS NOT d.new_delta AND (e.status='paid' OR d.request_id IN (${protectedIds}))) THEN 1 ELSE 0 END;
    UPDATE warehouse_events SET status='deleted',
      result_json=json_set(result_json,'$.manual_deletion',json_object('phone',trim(:phone),
        'updated_at',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'previous_status',status))
      WHERE request_id=:request_id;
    UPDATE warehouse_items AS current SET delta=(SELECT new_delta FROM _warehouse_delete_deltas d
      WHERE d.request_id=current.request_id AND d.sku=current.sku)
      WHERE EXISTS(SELECT 1 FROM _warehouse_delete_deltas d WHERE d.request_id=current.request_id
        AND d.sku=current.sku AND d.old_delta IS NOT d.new_delta);
    DROP TABLE _warehouse_delete_deltas;
    DROP TABLE _warehouse_delete_guard;
    SELECT request_id,status FROM warehouse_events WHERE request_id=:request_id;
  `.trim());
  return {installed:['warehouse-history-delete-context','warehouse-history-delete'],filtered:true};
}
module.exports={install};
if(require.main===module){
  const Database=require('better-sqlite3');const db=new Database(process.argv[2],{fileMustExist:true,timeout:10000});
  try{console.log(JSON.stringify(db.transaction(()=>install(db)).immediate()));}finally{db.close();}
}
