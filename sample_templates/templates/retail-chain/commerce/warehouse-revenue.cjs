'use strict';
const fs=require('node:fs'),path=require('node:path');
const schema=fs.readFileSync(path.join(__dirname,'011-warehouse-revenue.sql'),'utf8');
const now="CAST(unixepoch('subsec')*1000 AS INTEGER)",marker='-- rc3-warehouse-revenue-v1';
const valid=x=>`length(${x})=10 AND ${x} GLOB '0*' AND ${x} NOT GLOB '*[^0-9]*'`;
// A camera result and its financial effects commit together. Catalog cost and
// payee settings are frozen at settlement; sale prices already froze at opening.
// Financial validation retains the count and marks the session for review.
const prepare=`${marker}
DROP TABLE IF EXISTS temp.rc3_wh_context;
CREATE TEMP TABLE rc3_wh_context AS
 SELECT x.*,s.camera_id,b.store_id,b.machine_id,m.code machine_code,t.owner_phone,
 'warehouse:'||x.session_id payment_id,'warehouse-'||lower(hex(randomblob(16))) request_id,
 COALESCE(p.revision,0) settings_revision,COALESCE(p.recipients,'[]') recipients,COALESCE(p.suppliers,'[]') suppliers,
 CASE WHEN b.store_id IS NULL OR m.store_id IS NOT b.store_id OR m.kind<>'iot-warehouse' OR m.enabled IS NOT 1 OR t.enabled IS NOT 1 OR c.sync_id IS NOT x.sync_id THEN 'WAREHOUSE_STORE_REQUIRED'
 WHEN NOT (${valid('t.owner_phone')}) THEN 'STORE_PHONE_REQUIRED' ELSE '' END config_issue
 FROM _retail_settlement x JOIN retail_pilot_sessions s USING(session_id)
 LEFT JOIN rc3_warehouse_bindings b USING(camera_id) LEFT JOIN rc3_machines m USING(machine_id)
 LEFT JOIN rc3_stores t ON t.store_id=b.store_id LEFT JOIN rc3_profit_settings p ON p.store_id=b.store_id
 LEFT JOIN retail_pilot_config c USING(camera_id)
 WHERE EXISTS(SELECT 1 FROM warehouse_items WHERE request_id=x.event_id AND delta<0)
 AND NOT EXISTS(SELECT 1 FROM warehouse_items WHERE request_id=x.event_id AND delta>0);
DROP TABLE IF EXISTS temp.rc3_wh_items;
CREATE TEMP TABLE rc3_wh_items AS
 SELECT c.payment_id,i.sku,p.product_id,-i.delta quantity,sp.unit_price,v.cost_price,v.supplier_id,
 (SELECT json_extract(j.value,'$.phone') FROM json_each(c.suppliers) j WHERE json_extract(j.value,'$.supplier_id')=v.supplier_id) supplier_phone,
 CASE WHEN v.supplier_id IS NULL THEN 0 ELSE min(-i.delta,1000000000001/max(COALESCE(v.cost_price,0),1)+1)*v.cost_price END supplier_amount
 FROM rc3_wh_context c JOIN warehouse_items i ON i.request_id=c.event_id
 LEFT JOIN retail_pilot_session_prices sp ON sp.session_id=c.session_id AND sp.sku=i.sku
 LEFT JOIN rc3_products p ON p.store_id=c.store_id AND p.sku=i.sku
 LEFT JOIN rc3_product_profiles v ON v.store_id=p.store_id AND v.product_id=p.product_id
 WHERE i.delta<0 AND c.issue='';
UPDATE _retail_settlement SET issue=COALESCE((SELECT NULLIF(config_issue,'') FROM rc3_wh_context c WHERE c.session_id=_retail_settlement.session_id),'') WHERE issue='' AND session_id IN(SELECT session_id FROM rc3_wh_context);
UPDATE _retail_settlement SET issue=CASE
 WHEN EXISTS(SELECT 1 FROM rc3_wh_items WHERE product_id IS NULL) THEN 'WAREHOUSE_PRODUCT_REQUIRED'
 WHEN EXISTS(SELECT 1 FROM rc3_wh_items WHERE supplier_id IS NOT NULL AND cost_price IS NULL) THEN 'SUPPLIER_COST_REQUIRED'
 WHEN EXISTS(SELECT 1 FROM rc3_wh_items WHERE supplier_id IS NOT NULL AND (supplier_phone IS NULL OR NOT (${valid('supplier_phone')}))) THEN 'SUPPLIER_PHONE_REQUIRED'
 WHEN COALESCE((SELECT SUM(supplier_amount) FROM rc3_wh_items),0)>1000000000000 THEN 'SUPPLIER_AMOUNT_LIMIT'
 ELSE '' END WHERE issue='' AND session_id IN(SELECT session_id FROM rc3_wh_context);
DROP TABLE IF EXISTS temp.rc3_wh_alloc;
CREATE TEMP TABLE rc3_wh_alloc AS
 SELECT c.payment_id||'-supplier-'||i.supplier_id allocation_id,c.payment_id order_id,c.store_id,'supplier' kind,i.supplier_id recipient_key,i.supplier_phone phone,SUM(i.supplier_amount) amount,SUM(i.supplier_amount) basis,100000 share_milli,c.settings_revision,${now} created_at
 FROM rc3_wh_context c JOIN rc3_wh_items i USING(payment_id) JOIN _retail_settlement x USING(session_id)
 WHERE x.issue='' AND i.supplier_id IS NOT NULL GROUP BY c.payment_id,i.supplier_id HAVING SUM(i.supplier_amount)>0;
DROP TABLE IF EXISTS temp.rc3_wh_profit;
CREATE TEMP TABLE rc3_wh_profit AS SELECT c.*,c.amount-COALESCE((SELECT SUM(a.amount) FROM rc3_wh_alloc a WHERE a.order_id=c.payment_id),0) profit FROM rc3_wh_context c JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
INSERT INTO rc3_wh_alloc
 SELECT c.payment_id||'-partner-'||json_extract(j.value,'$.phone'),c.payment_id,c.store_id,'partner',json_extract(j.value,'$.phone'),json_extract(j.value,'$.phone'),CAST(MAX(0,c.profit)*json_extract(j.value,'$.share_milli')/100000 AS INTEGER),MAX(0,c.profit),json_extract(j.value,'$.share_milli'),c.settings_revision,${now}
 FROM rc3_wh_profit c,json_each(c.recipients) j;
INSERT INTO rc3_wh_alloc
 SELECT c.payment_id||'-store',c.payment_id,c.store_id,'store',c.store_id,c.owner_phone,c.profit-COALESCE((SELECT SUM(amount) FROM rc3_wh_alloc a WHERE a.order_id=c.payment_id AND kind='partner'),0),c.profit,100000-COALESCE((SELECT SUM(share_milli) FROM rc3_wh_alloc a WHERE a.order_id=c.payment_id AND kind='partner'),0),c.settings_revision,${now} FROM rc3_wh_profit c;
DROP TABLE IF EXISTS temp.rc3_wh_movements;
CREATE TEMP TABLE rc3_wh_movements AS SELECT sync_id,phone,SUM(amount) amount FROM (
 SELECT c.sync_id,a.phone,a.amount FROM rc3_wh_alloc a JOIN rc3_wh_context c ON c.payment_id=a.order_id
 UNION ALL SELECT sync_id,phone,-amount FROM _retail_settlement WHERE issue='' AND session_id IN(SELECT session_id FROM rc3_wh_context)
) GROUP BY sync_id,phone;
UPDATE _retail_settlement SET issue=CASE
 WHEN EXISTS(SELECT 1 FROM rc3_wh_alloc WHERE NOT (${valid('phone')}) OR typeof(amount)<>'integer' OR abs(amount)>1000000000000 OR share_milli NOT BETWEEN 0 AND 100000)
 OR COALESCE((SELECT SUM(amount) FROM rc3_wh_alloc),0)<>amount THEN 'PAYOUT_CONFIG_INVALID'
 WHEN EXISTS(SELECT 1 FROM rc3_wh_movements m LEFT JOIN retail_pilot_wallets w USING(sync_id,phone) WHERE COALESCE(w.balance,0)+m.amount NOT BETWEEN 0 AND 1000000000000) THEN 'PAYOUT_BALANCE_LIMIT'
 ELSE '' END WHERE issue='' AND session_id IN(SELECT session_id FROM rc3_wh_context);
`;
const pay=`
INSERT INTO rc3_requests SELECT c.request_id,'warehouse-payment',json_object('session_id',c.session_id,'event_id',c.event_id,'store_id',c.store_id,'machine_id',c.machine_id),json_object('payment_id',c.payment_id,'amount',c.amount),${now} FROM rc3_wh_context c JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
INSERT INTO rc3_revenue_sales SELECT c.payment_id,c.store_id,'warehouse',c.session_id,c.amount,${now} FROM rc3_wh_context c JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
INSERT INTO rc3_warehouse_sales SELECT c.session_id,c.payment_id,c.request_id,c.machine_id,c.event_id,${now} FROM rc3_wh_context c JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
INSERT INTO rc3_warehouse_sale_items SELECT i.payment_id,i.sku,i.product_id,i.quantity,i.unit_price,i.cost_price,i.supplier_id,i.supplier_phone FROM rc3_wh_items i JOIN rc3_wh_context c USING(payment_id) JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
INSERT INTO rc3_revenue_allocations SELECT a.* FROM rc3_wh_alloc a JOIN rc3_wh_context c ON c.payment_id=a.order_id JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
INSERT INTO retail_pilot_wallets(sync_id,phone,balance) SELECT c.sync_id,a.phone,0 FROM rc3_wh_alloc a JOIN rc3_wh_context c ON c.payment_id=a.order_id JOIN _retail_settlement x USING(session_id) WHERE x.issue='' GROUP BY c.sync_id,a.phone ON CONFLICT(sync_id,phone) DO NOTHING;
UPDATE retail_pilot_wallets SET balance=balance+(SELECT SUM(a.amount) FROM rc3_wh_alloc a JOIN rc3_wh_context c ON c.payment_id=a.order_id WHERE c.sync_id=retail_pilot_wallets.sync_id AND a.phone=retail_pilot_wallets.phone)
 WHERE EXISTS(SELECT 1 FROM rc3_wh_alloc a JOIN rc3_wh_context c ON c.payment_id=a.order_id JOIN _retail_settlement x USING(session_id) WHERE x.issue='' AND c.sync_id=retail_pilot_wallets.sync_id AND a.phone=retail_pilot_wallets.phone);
INSERT INTO retail_pilot_ledger(entry_id,sync_id,phone,session_id,kind,amount,reason,created_at)
 SELECT 'rc3-pay-'||a.allocation_id,c.sync_id,a.phone,c.session_id,CASE WHEN a.amount<0 THEN 'sale' ELSE 'credit' END,a.amount,
 CASE a.kind WHEN 'supplier' THEN 'Thanh toán nhà cung cấp' WHEN 'partner' THEN 'Chia lợi nhuận' ELSE 'Doanh thu cửa hàng' END||' · Kho '||c.machine_code||' · #'||substr(c.session_id,-8),${now}
 FROM rc3_wh_alloc a JOIN rc3_wh_context c ON c.payment_id=a.order_id JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
INSERT INTO rc3_revenue_payments SELECT a.allocation_id,'rc3-pay-'||a.allocation_id,a.phone,c.request_id,${now} FROM rc3_wh_alloc a JOIN rc3_wh_context c ON c.payment_id=a.order_id JOIN _retail_settlement x USING(session_id) WHERE x.issue='';
DROP TABLE rc3_wh_movements;DROP TABLE rc3_wh_alloc;DROP TABLE rc3_wh_profit;DROP TABLE rc3_wh_items;DROP TABLE rc3_wh_context;
`;
function insertBefore(source,anchor,sql){if(source.split(anchor).length!==2)throw Error('WAREHOUSE_SETTLEMENT_CONTRACT_CHANGED');return source.replace(anchor,sql+'\n'+anchor);}
function upgrade(m){
 if(m.source.includes(marker))return m;
 // Extend the settlement result before its audit/debit writes. Both the basic
 // and role-aware stock engines expose this same temporary settlement contract.
 const start=m.source.indexOf('CREATE TEMP TABLE _retail_settlement AS'),end=m.source.indexOf(';',start);
 if(start<0||end<start||m.source.indexOf('CREATE TEMP TABLE _retail_settlement AS',start+1)>=0)throw Error('WAREHOUSE_SETTLEMENT_CONTRACT_CHANGED');
 let source=m.source.slice(0,end+1)+'\n'+prepare+m.source.slice(end+1);
 source=insertBefore(source,' UPDATE retail_pilot_sessions SET state=CASE WHEN (SELECT issue FROM _retail_settlement',pay);
 return {...m,source};
}
const refundMarker='-- rc3-warehouse-refund-v1';
// Cumulative integer allocation avoids penny drift across partial refunds.
// Binary multiply/divide stays within 64-bit integers even at the 10^12 limit.
const refundPrepare=`${refundMarker}
DROP TABLE IF EXISTS temp.rc3_wh_return;
CREATE TEMP TABLE rc3_wh_return AS
 WITH RECURSIVE refund_base AS (
 SELECT w.payment_id,s.amount total,CAST(:amount AS INTEGER)+COALESCE((SELECT SUM(amount) FROM retail_pilot_ledger WHERE session_id=f.session_id AND kind='refund'),0) cumulative FROM _retail_refund f JOIN rc3_warehouse_sales w USING(session_id) JOIN rc3_revenue_sales s USING(payment_id) WHERE s.amount>0
 ), portions(allocation_id,n,b,cumulative,sign,q,r,aq,ar) AS (
 SELECT a.allocation_id,f.cumulative,f.total,f.cumulative,CASE WHEN a.amount<0 THEN -1 ELSE 1 END,0,0,abs(a.amount)/f.total,abs(a.amount)%f.total FROM refund_base f JOIN rc3_revenue_allocations a ON a.order_id=f.payment_id
 UNION ALL SELECT allocation_id,n/2,b,cumulative,sign,q+(n%2)*aq+(r+(n%2)*ar)/b,(r+(n%2)*ar)%b,2*aq+(2*ar)/b,(2*ar)%b FROM portions WHERE n>0
 ), rounded AS (
 SELECT allocation_id,cumulative,CASE WHEN sign>0 THEN q ELSE -q-(r>0) END floor_amount,CASE WHEN sign>0 OR r=0 THEN r ELSE b-r END fraction FROM portions WHERE n=0
 ), targets AS (
 SELECT allocation_id,floor_amount+CASE WHEN row_number() OVER(ORDER BY fraction DESC,allocation_id)<=cumulative-SUM(floor_amount) OVER() THEN 1 ELSE 0 END target FROM rounded
 ) SELECT a.allocation_id,a.phone,-p.target-COALESCE((SELECT SUM(amount) FROM rc3_warehouse_refunds WHERE allocation_id=a.allocation_id),0) amount FROM targets p JOIN rc3_revenue_allocations a USING(allocation_id);
DROP TABLE IF EXISTS temp.rc3_wh_return_movements;
CREATE TEMP TABLE rc3_wh_return_movements AS SELECT sync_id,phone,SUM(amount) amount FROM (
 SELECT f.sync_id,r.phone,r.amount FROM rc3_wh_return r CROSS JOIN _retail_refund f
 UNION ALL SELECT sync_id,phone,CAST(:amount AS INTEGER) FROM _retail_refund
) GROUP BY sync_id,phone;
INSERT INTO rc3_guard SELECT NOT EXISTS(SELECT 1 FROM rc3_wh_return_movements m LEFT JOIN retail_pilot_wallets w USING(sync_id,phone) WHERE COALESCE(w.balance,0)+m.amount NOT BETWEEN 0 AND 1000000000000);DELETE FROM rc3_guard;
UPDATE retail_pilot_wallets SET balance=balance+(SELECT m.amount FROM rc3_wh_return_movements m WHERE m.sync_id=retail_pilot_wallets.sync_id AND m.phone=retail_pilot_wallets.phone) WHERE EXISTS(SELECT 1 FROM rc3_wh_return_movements m WHERE m.sync_id=retail_pilot_wallets.sync_id AND m.phone=retail_pilot_wallets.phone);
`;
const refundPay=`
INSERT INTO retail_pilot_ledger SELECT 'rc3-pay-refund-'||:request_id||'-'||r.allocation_id,f.sync_id,r.phone,f.session_id,CASE WHEN r.amount<0 THEN 'sale' ELSE 'credit' END,r.amount,'Điều chỉnh chia tiền khi hoàn · #'||substr(f.session_id,-8),${now} FROM rc3_wh_return r CROSS JOIN _retail_refund f;
INSERT INTO rc3_warehouse_refunds SELECT 'refund:'||:request_id,allocation_id,'rc3-pay-refund-'||:request_id||'-'||allocation_id,amount,${now} FROM rc3_wh_return;
DROP TABLE rc3_wh_return;DROP TABLE rc3_wh_return_movements;
`;
function upgradeRefund(m){if(m.source.includes(refundMarker))return m;const anchor='UPDATE retail_pilot_wallets SET balance=balance+CAST(:amount AS INTEGER) WHERE sync_id=:sync_id AND phone IN(SELECT phone FROM _retail_refund);';if(m.source.split(anchor).length!==2)throw Error('WAREHOUSE_REFUND_CONTRACT_CHANGED');return {...m,source:insertBefore(m.source.replace(anchor,refundPrepare),'DROP TABLE _retail_refund;',refundPay)};}
function install(db){db.exec(schema);for(const name of ['retail-pilot-ai-result','retail-pilot-io-result','retail-pilot-refund']){const m=db.prepare('SELECT * FROM system_macros WHERE name=?').get(name);if(!m)throw Error('WAREHOUSE_CALLBACK_MISSING');db.prepare('UPDATE system_macros SET source=? WHERE name=?').run((name.endsWith('-refund')?upgradeRefund:upgrade)(m).source,name);}}
module.exports={schema,marker,upgrade,upgradeRefund,install,prepare,pay};
