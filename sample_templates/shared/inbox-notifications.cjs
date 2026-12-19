'use strict';
// Template-owned event adapters. Triggers only append to an outbox in the business transaction.
const clock="CAST(unixepoch('subsec')*1000 AS INTEGER)";
function tables(db){return new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r=>r.name));}
const warehouseLegacyCondition="NEW.status IN ('applied','failed','needs_review','partial','stale','unknown')";
const triggerSql=(name,table,operation,when,kind,entity,payload)=>`CREATE TRIGGER IF NOT EXISTS ${name} AFTER ${operation} ON ${table}
    WHEN (SELECT enabled FROM system_inbox_config WHERE id=1)=1 AND (${when}) BEGIN
    INSERT INTO system_inbox_outbox(event_key,kind,entity_id,payload,created_at)
    VALUES('${kind}:'||${entity}||':'||lower(hex(randomblob(12))),'${kind}',${entity},${payload},${clock}); END;`;
const normalizedSql=sql=>String(sql||'').replace(' IF NOT EXISTS','').replace(/\s+/g,' ').trim().replace(/;$/,'');
function warehousePolicyPlan(db) {
 const t=tables(db);
 if(!['warehouse_events','warehouse_items','system_inbox_outbox'].every(name=>t.has(name)))return [];
 const payload=`json_object('request_id',NEW.request_id,'camera_id',NEW.camera_id,'area',NEW.area_name,'actor',NEW.actor,'status',NEW.status,'error',NEW.error,
     'payer',(SELECT sync_id FROM system_ai_cameras WHERE camera_id=NEW.camera_id),'items',json(COALESCE((SELECT json_group_array(json_object('sku',sku,'name',name,'quantity',quantity,'delta',delta)) FROM warehouse_items WHERE request_id=NEW.request_id),'[]')))`;
 return [['insert','INSERT',''],['update','UPDATE OF status,result_json',' AND (NEW.status<>OLD.status OR NEW.result_json<>OLD.result_json)']].map(([suffix,op,extra])=>{
  const name=`inbox_warehouse_${suffix}`;
  const sql=triggerSql(name,'warehouse_events',op,"NEW.status='applied'"+extra,'warehouse','NEW.request_id',payload);
  const before=db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(name)?.sql||null;
  const legacy=sql.replace("NEW.status='applied'",warehouseLegacyCondition);
  if(before&&![sql,legacy].some(known=>normalizedSql(known)===normalizedSql(before)))throw new Error(`Custom warehouse inbox trigger: ${name}`);
  return {name,before,sql,changed:normalizedSql(before)!==normalizedSql(sql)};
 });
}
const suppressedWarehouseWhere="kind='warehouse' AND status='pending' AND CASE WHEN json_valid(payload) THEN COALESCE(json_extract(payload,'$.status'),'')<>'applied' ELSE 0 END";
function applyWarehousePolicy(db) {
 return db.transaction(()=>{
  const plan=warehousePolicyPlan(db);
  if(!plan.length)return {triggers:0,skipped:0};
  for(const item of plan.filter(p=>p.changed)){
   if(item.before)db.exec(`DROP TRIGGER ${item.name}`);
   db.exec(item.sql);
  }
  // Cancel old queued/retrying review notices without changing request keys or delivered inboxes.
  const skipped=db.prepare(`UPDATE system_inbox_outbox SET status='skipped',last_error='WAREHOUSE_REVIEW_SUPPRESSED' WHERE ${suppressedWarehouseWhere}`).run().changes;
  return {triggers:plan.filter(p=>p.changed).length,skipped};
 }).immediate();
}
function install(db) {
 const t=tables(db);
 if(!['warehouse_events','retail_orders','rc3_orders','retail_pilot_ledger'].some(n=>t.has(n)))return false;
 db.transaction(()=>{
  db.exec(`CREATE TABLE IF NOT EXISTS system_inbox_config(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL DEFAULT 1);
    INSERT OR IGNORE INTO system_inbox_config VALUES(1,1);
    CREATE TABLE IF NOT EXISTS system_inbox_outbox(id INTEGER PRIMARY KEY AUTOINCREMENT,event_key TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL,entity_id TEXT NOT NULL,payload TEXT NOT NULL,created_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',attempts INTEGER NOT NULL DEFAULT 0,next_at INTEGER NOT NULL DEFAULT 0,last_error TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS inbox_template_pending ON system_inbox_outbox(status,next_at,id);`);
  const trigger=(...args)=>db.exec(triggerSql(...args));
  if(t.has('warehouse_events')&&t.has('warehouse_items')) {
   applyWarehousePolicy(db);
   for(const op of ['INSERT','UPDATE'])db.exec(`CREATE TRIGGER IF NOT EXISTS inbox_warehouse_items_${op.toLowerCase()} AFTER ${op} ON warehouse_items BEGIN
     UPDATE system_inbox_outbox SET payload=json_set(payload,'$.items',json(COALESCE((SELECT json_group_array(json_object('sku',sku,'name',name,'quantity',quantity,'delta',delta)) FROM warehouse_items WHERE request_id=NEW.request_id),'[]')))
     WHERE kind='warehouse' AND entity_id=NEW.request_id AND status='pending' AND attempts=0
       AND id=(SELECT MAX(id) FROM system_inbox_outbox WHERE kind='warehouse' AND entity_id=NEW.request_id); END;`);
  }
  if(t.has('warehouse_payments')) {
   const payload=`json_object('request_id',NEW.request_id,'phone',NEW.phone,'reference',NEW.payment_ref,
     'payer',(SELECT c.sync_id FROM warehouse_events e JOIN system_ai_cameras c USING(camera_id) WHERE e.request_id=NEW.request_id))`;
   trigger('inbox_warehouse_paid','warehouse_payments','UPDATE OF state',"NEW.state='paid' AND OLD.state<>'paid' AND NEW.payment_ref<>''",'warehouse-paid','NEW.request_id',payload);
  }
  if(t.has('retail_orders')) {
   const payload=`json_object('order_id',NEW.order_id,'code',NEW.order_code,'store_id',NEW.store_id,'phone',NEW.customer_phone,'status',NEW.status,'total',NEW.total)`;
   trigger('inbox_retail_order_insert','retail_orders','INSERT','1','retail-order','NEW.order_id',payload);
   trigger('inbox_retail_order_update','retail_orders','UPDATE OF status','NEW.status<>OLD.status','retail-order','NEW.order_id',payload);
  }
  if(t.has('rc3_orders')) {
   const payload=`json_object('order_id',NEW.order_id,'store_id',NEW.store_id,'phone',NEW.customer_phone,'email',NEW.customer_email,'status',NEW.status,
    'fulfillment',NEW.fulfillment,'payment',NEW.payment_status,'transaction',NEW.transaction_id,'total',NEW.total,
    'owner',(SELECT owner_phone FROM rc3_stores WHERE store_id=NEW.store_id AND enabled=1),
    'payer',(SELECT sync_id FROM system_pages WHERE page_id='rc3-owner-'||NEW.store_id))`;
   trigger('inbox_rc3_order_insert','rc3_orders','INSERT','1','rc3-order','NEW.order_id',payload);
   trigger('inbox_rc3_order_update','rc3_orders','UPDATE OF status,fulfillment,payment_status',
    'NEW.status<>OLD.status OR NEW.fulfillment<>OLD.fulfillment OR NEW.payment_status<>OLD.payment_status','rc3-order','NEW.order_id',payload);
   require('../templates/retail-chain/commerce/inbox-content.cjs').install(db);
  }
  if(t.has('retail_pilot_ledger'))trigger('inbox_virtual_payment','retail_pilot_ledger','INSERT',"NEW.entry_id NOT LIKE 'rc3-sale-%'",'virtual-payment','NEW.entry_id',
    `json_object('phone',NEW.phone,'payer',NEW.sync_id,'kind',NEW.kind,'amount',NEW.amount,'session',NEW.session_id)`);
 }).immediate();
 return true;
}
const escape=value=>String(value??'').replaceAll('[','［').replaceAll(']','］');
const amount=n=>new Intl.NumberFormat('vi-VN').format(Number(n)||0);
function notification(db,row) {
 const p=JSON.parse(row.payload);
 /** @type {Array<{manager?:boolean,identifier?:string}>} */
 const who=[{manager:true}];
 const person=(value,declared=false)=>{if(value&&(declared||/^[+0-9][+0-9\s]{7,17}$/.test(value)||String(value).includes('@')))who.push({identifier:value});};
 let title='',body='';
 if(row.kind==='warehouse') {
  if(p.status!=='applied')return null;
  const items=p.items||[];
  if(!items.some(i=>i.delta!==null&&Number(i.delta)!==0))return null;
  title='Biến động tồn kho';
  body=`[b]${escape(p.area||p.camera_id)}[/b]\n`+items.filter(i=>i.delta!==null&&Number(i.delta)!==0).slice(0,40).map(i=>`${escape(i.name||i.sku).slice(0,100)}: ${amount(i.quantity)} (${Number(i.delta)>0?'+':''}${amount(i.delta)})`).join('\n');
  person(p.actor);
 } else if(row.kind==='warehouse-paid') {
  title='Thanh toán đã xác nhận';body=`Lần kiểm kê: ${escape(p.request_id)}\nMã giao dịch: ${escape(p.reference)}`;person(p.phone,true);
 } else if(row.kind==='retail-order'||row.kind==='rc3-order') {
  const labels={pending:'Mới',confirmed:'Đã xác nhận',processing:'Đang xử lý',fulfilled:'Đã hoàn tất',cancelled:'Đã hủy',preparing:'Đang chuẩn bị',delivered:'Đã giao'};
  title='Cập nhật đơn hàng';
  body=`[b]Đơn ${escape(p.code||p.order_id)}[/b]\n${labels[p.status]||escape(p.status)}${p.fulfillment&&p.fulfillment!=='pending'?' · '+(labels[p.fulfillment]||escape(p.fulfillment)):''}\nGiá trị: ${amount(p.total)}`;
  if(row.kind==='rc3-order'&&p.inbox_format===2)body=require('../templates/retail-chain/commerce/inbox-content.cjs').body(p,row,labels);
  if(p.owner){who.length=0;person(p.owner,true);}
  person(p.email||p.phone,true);
  if(p.payment==='paid'&&p.transaction&&db.prepare("SELECT 1 FROM sqlite_master WHERE name='rc3_settlements'").get()&&db.prepare('SELECT 1 FROM rc3_settlements WHERE order_id=? AND transaction_id=?').get(p.order_id,p.transaction))
    body+='\nĐã thanh toán từ số dư nội bộ.';
 } else if(row.kind==='virtual-payment') {
  title='Giao dịch số dư';body=`${({credit:'Nạp',sale:'Thanh toán',refund:'Hoàn'})[p.kind]||'Giao dịch'}: ${amount(Math.abs(p.amount))} đ.`;person(p.phone,true);
 } else return null;
 return{title,body,recipients:who,payer:p.payer||null};
}
function claim(db,row,now=Date.now()) {
 return !!db.prepare("UPDATE system_inbox_outbox SET attempts=attempts+1,next_at=? WHERE id=? AND status='pending' AND attempts=? AND next_at<=?")
  .run(now+300000,row.id,row.attempts,now).changes;
}
module.exports={install,notification,claim,warehousePolicyPlan,applyWarehousePolicy,suppressedWarehouseWhere};
