'use strict';
// RC3 presentation snapshots only. Business macros and recipient policy stay in place.
const path=require('node:path');
const clock="CAST(unixepoch('subsec')*1000 AS INTEGER)";
const legacyPayload=`json_object('order_id',NEW.order_id,'store_id',NEW.store_id,'phone',NEW.customer_phone,'email',NEW.customer_email,'status',NEW.status,
    'fulfillment',NEW.fulfillment,'payment',NEW.payment_status,'transaction',NEW.transaction_id,'total',NEW.total,
    'owner',(SELECT owner_phone FROM rc3_stores WHERE store_id=NEW.store_id AND enabled=1),
    'payer',(SELECT sync_id FROM system_pages WHERE page_id='rc3-owner-'||NEW.store_id))`;
const normalized=sql=>sql.replace(/\bIF NOT EXISTS\s+/gi,'').replace(/\s+/g,' ').trim().replace(/;$/,'');
const items=`json(COALESCE((SELECT json_group_array(json_object('name',name,'quantity',quantity)) FROM (SELECT name,quantity FROM rc3_order_items WHERE order_id=NEW.order_id ORDER BY product_id)),'[]'))`;
function trigger(name,operation,when,payload){return `CREATE TRIGGER ${name} AFTER ${operation} ON rc3_orders
    WHEN (SELECT enabled FROM system_inbox_config WHERE id=1)=1 AND (${when}) BEGIN
    INSERT INTO system_inbox_outbox(event_key,kind,entity_id,payload,created_at)
    VALUES('rc3-order:'||NEW.order_id||':'||lower(hex(randomblob(12))),'rc3-order',NEW.order_id,${payload},${clock}); END;`;}
function plan(db){
 const columns=table=>new Set(db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name));
 if(!['source_page_id','source_kind','source_label'].every(c=>columns('rc3_orders').has(c))||!columns('rc3_stores').has('name')||!['name','quantity','product_id'].every(c=>columns('rc3_order_items').has(c)))return [];
 const id=path.basename(String(db.name||'')).replace(/\.sqlite$/,'');
 const ioid=/^IO[A-Za-z0-9]+$/.test(id)?id:'';
 const payload=`json_set(${legacyPayload},'$.inbox_format',2,'$.store_name',(SELECT name FROM rc3_stores WHERE store_id=NEW.store_id),
 '$.source_page_id',NEW.source_page_id,'$.source_kind',NEW.source_kind,'$.source_label',NEW.source_label,'$.currency','VND','$.ioid','${ioid}','$.items',${items})`;
 const definitions=[['inbox_rc3_order_insert','INSERT','1'],['inbox_rc3_order_update','UPDATE OF status,fulfillment,payment_status','NEW.status<>OLD.status OR NEW.fulfillment<>OLD.fulfillment OR NEW.payment_status<>OLD.payment_status']].map(([name,op,when])=>({name,sql:trigger(name,op,when,payload),legacy:trigger(name,op,when,legacyPayload)}));
 definitions.push({name:'inbox_rc3_order_items_insert',sql:`CREATE TRIGGER inbox_rc3_order_items_insert AFTER INSERT ON rc3_order_items BEGIN
 UPDATE system_inbox_outbox SET payload=json_set(payload,'$.items',${items})
 WHERE kind='rc3-order' AND entity_id=NEW.order_id AND status='pending' AND attempts=0 AND json_extract(payload,'$.inbox_format')=2
 AND id=(SELECT MAX(id) FROM system_inbox_outbox WHERE kind='rc3-order' AND entity_id=NEW.order_id); END;`});
 return definitions.map(d=>{const old=db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(d.name)?.sql;
  if(old&&normalized(old)!==normalized(d.sql)&&(!d.legacy||normalized(old)!==normalized(d.legacy)))throw Error('INBOX_RC3_TRIGGER_DRIFT:'+d.name);
  return {...d,changed:!old||normalized(old)!==normalized(d.sql)};
 });
}
function install(db){for(const d of plan(db))if(d.changed){db.exec('DROP TRIGGER IF EXISTS '+d.name);db.exec(d.sql);}}
const literal=value=>String(value??'').replaceAll('[','［').replaceAll(']','］').slice(0,160);
function body(p,row,labels){
 const money=new Intl.NumberFormat('vi-VN').format(Number(p.total)||0)+'₫';
 const short='#'+String(p.order_id).slice(-8).toUpperCase();
 const location=p.source_kind==='apartment'&&!/^căn hộ(?:\s|$)/i.test(p.source_label||'')?'Căn hộ '+p.source_label:p.source_label;
 const lines=[];let bytes=0;
 for(const item of (p.items||[]).slice(0,40)){const line=new Intl.NumberFormat('vi-VN').format(item.quantity)+' '+literal(item.name);if(bytes+Buffer.byteLength(line,'utf8')>7000)break;lines.push(line);bytes+=Buffer.byteLength(line,'utf8')+2;}
 if(lines.length<(p.items||[]).length)lines.push('và '+((p.items||[]).length-lines.length)+' món khác');
 const state=labels[p.status]||literal(p.status);
 const timestamp=new Date(row.created_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
 let text=[literal(p.store_name||p.store_id),literal(location),'Đơn '+short,lines.join(', '),money,state].filter(Boolean).join(' · ');
 text+='\nThời gian: '+timestamp+' (Việt Nam)';
 if(p.fulfillment&&p.fulfillment!=='pending')text+='\nGiao hàng: '+(labels[p.fulfillment]||literal(p.fulfillment));
 if(/^IO[A-Za-z0-9]+$/.test(p.ioid||'')&&/^[A-Za-z0-9_-]{1,32}$/.test(p.store_id||'')&&/^[a-f0-9]{32}$/.test(p.source_page_id||'')&&/^[a-f0-9]{32}$/.test(p.order_id||'')){
  const fragment=new URLSearchParams({ioid:p.ioid,store:p.store_id,page:p.source_page_id,order:p.order_id});
  text+='\n[url=https://rosa.technology/sample_templates/templates/retail-chain/commerce/order-link.html#'+fragment+']Xem đơn[/url]';
 }
 return text;
}
module.exports={plan,install,body};
