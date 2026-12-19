const {schema,paymentMacros}=require('./payment-macros.cjs');
const {installPaymentStatus}=require('./payment-status.cjs');
function installPayment(db){
  const page=db.prepare("SELECT meta FROM system_pages WHERE page_id='warehouse'").get();
  if(!page||JSON.parse(page.meta).publicApi?.warehouseMode!=='iot')throw Error('Payment is only supported by the IoT warehouse template');
  db.exec(schema);
  const put=db.prepare('INSERT INTO system_macros(name,source,enabled) VALUES (?,?,1) ON CONFLICT(name) DO UPDATE SET source=excluded.source,enabled=1');
  for(const m of paymentMacros())put.run(m.name,m.source.trim());
  installPaymentStatus(db);
  for(const name of ['warehouse-history','warehouse-history-admin']){
    const row=db.prepare('SELECT source FROM system_macros WHERE name=?').get(name);if(!row||row.source.includes(' AS payable'))continue;
    const extra=`SELECT e.request_id,
      CASE WHEN e.status='applied' AND EXISTS(SELECT 1 FROM warehouse_items wi WHERE wi.request_id=e.request_id AND wi.delta IS NOT NULL AND wi.delta<>0) THEN 1 ELSE 0 END AS payable,
      (SELECT state FROM warehouse_payments WHERE request_id=e.request_id) AS payment_state,
      (SELECT payment_ref FROM warehouse_payments WHERE request_id=e.request_id) AS payment_ref,
      (SELECT phone FROM warehouse_payments WHERE request_id=e.request_id) AS payment_phone,`;
    if(!row.source.startsWith('SELECT e.request_id,'))throw Error('Unrecognized history macro: '+name);
    put.run(name,row.source.replace('SELECT e.request_id,',extra));
  }
  const edit=db.prepare("SELECT source FROM system_macros WHERE name='warehouse-history-edit'").get();
  if(edit&&!edit.source.includes('warehouse_payments')){
    const source=edit.source.replace(/(\w+\.)status='applied'/g,"$1status IN ('applied','paid')").replace("AND status='applied'","AND status IN ('applied','paid')").replace('AND json_valid(:items)',`AND NOT EXISTS(SELECT 1 FROM warehouse_payments WHERE request_id=:request_id)
      AND NOT EXISTS(
        SELECT 1 FROM warehouse_payments payment
        JOIN warehouse_events settled ON settled.request_id=payment.request_id
        JOIN warehouse_items settled_item ON settled_item.request_id=settled.request_id
        JOIN warehouse_events edited ON edited.request_id=:request_id
        WHERE settled.camera_id=edited.camera_id
          AND (settled.requested_at>edited.requested_at OR (settled.requested_at=edited.requested_at AND settled.rowid>edited.rowid))
          AND NOT EXISTS(SELECT 1 FROM warehouse_events middle JOIN warehouse_items mi ON mi.request_id=middle.request_id
            WHERE middle.camera_id=edited.camera_id AND middle.status IN ('applied','paid') AND mi.sku=settled_item.sku
              AND (middle.requested_at>edited.requested_at OR (middle.requested_at=edited.requested_at AND middle.rowid>edited.rowid))
              AND (middle.requested_at<settled.requested_at OR (middle.requested_at=settled.requested_at AND middle.rowid<settled.rowid)))
      ) AND json_valid(:items)`);
    put.run('warehouse-history-edit',source);
  }
}
module.exports={installPayment};
if(require.main===module){const Database=require('better-sqlite3');const db=new Database(process.argv[2],{fileMustExist:true,timeout:10000});try{db.transaction(()=>installPayment(db))();console.log('Payment template macros installed; no commands sent.');}finally{db.close();}}
