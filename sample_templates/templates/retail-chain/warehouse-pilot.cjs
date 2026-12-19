'use strict';
// Virtual template money only. Stock is compared by the warehouse callback with
// the previous valid count; no separate stock baseline is attached to a session.
const fs=require('node:fs');
const path=require('node:path');
const clock="CAST(round((julianday('now')-2440587.5)*86400000) AS INTEGER)";
const schema=`
CREATE TABLE IF NOT EXISTS retail_pilot_config(camera_id TEXT PRIMARY KEY,sync_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),min_balance INTEGER NOT NULL DEFAULT 1 CHECK(min_balance BETWEEN 1 AND 1000000000000),backend_name TEXT NOT NULL UNIQUE,control_page_id TEXT NOT NULL UNIQUE,control_command_id TEXT NOT NULL UNIQUE,count_page_id TEXT NOT NULL UNIQUE,count_command_id TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS retail_pilot_wallets(sync_id TEXT NOT NULL,phone TEXT NOT NULL,balance INTEGER NOT NULL DEFAULT 0 CHECK(typeof(balance)='integer' AND balance BETWEEN 0 AND 1000000000000),PRIMARY KEY(sync_id,phone));
CREATE TABLE IF NOT EXISTS retail_pilot_prices(camera_id TEXT NOT NULL,sku TEXT NOT NULL,unit_price INTEGER NOT NULL CHECK(typeof(unit_price)='integer' AND unit_price BETWEEN 0 AND 1000000000),PRIMARY KEY(camera_id,sku));
CREATE TABLE IF NOT EXISTS retail_pilot_sessions(session_id TEXT PRIMARY KEY,camera_id TEXT NOT NULL,sync_id TEXT NOT NULL,phone TEXT NOT NULL,opened_at INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN('opening','open','closing','settled','review')),unlock_claimed INTEGER NOT NULL DEFAULT 0,count_source TEXT NOT NULL DEFAULT '',event_id TEXT UNIQUE,amount INTEGER NOT NULL DEFAULT 0,note TEXT NOT NULL DEFAULT '',review_resolved INTEGER NOT NULL DEFAULT 0 CHECK(review_resolved IN(0,1)));

CREATE TABLE IF NOT EXISTS retail_pilot_session_prices(session_id TEXT NOT NULL,sku TEXT NOT NULL,unit_price INTEGER NOT NULL,PRIMARY KEY(session_id,sku));
CREATE TABLE IF NOT EXISTS retail_pilot_event_links(event_id TEXT PRIMARY KEY,session_id TEXT NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS retail_pilot_ledger(entry_id TEXT PRIMARY KEY,sync_id TEXT NOT NULL,phone TEXT NOT NULL,session_id TEXT,kind TEXT NOT NULL CHECK(kind IN('credit','sale','refund')),amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND abs(amount)<=1000000000000),reason TEXT NOT NULL DEFAULT '',created_at INTEGER NOT NULL);
`;
function guard(condition){return `DROP TABLE IF EXISTS temp._retail_guard; CREATE TEMP TABLE _retail_guard(ok INTEGER NOT NULL CHECK(ok=1)); INSERT INTO _retail_guard SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END; DROP TABLE _retail_guard;`;}
function put(db,name,source){db.prepare('INSERT INTO system_macros(name,source,enabled) VALUES(?,?,1) ON CONFLICT(name) DO UPDATE SET source=excluded.source,enabled=1').run(name,source.trim());}
function installAccount(db){
 db.exec(`CREATE TABLE IF NOT EXISTS retail_warehouse_bindings(warehouse_id TEXT PRIMARY KEY,name TEXT NOT NULL,session_id TEXT NOT NULL,sync_id TEXT NOT NULL);`);
 put(db,'retail-warehouse-bindings','SELECT warehouse_id,name,session_id,sync_id FROM retail_warehouse_bindings ORDER BY name;');
 put(db,'retail-warehouse-bind',`${guard("length(:warehouse_id) BETWEEN 1 AND 96 AND :warehouse_id NOT GLOB '*[^A-Za-z0-9._-]*' AND length(trim(:name)) BETWEEN 1 AND 120 AND length(:warehouse_session_id) BETWEEN 8 AND 512 AND length(:warehouse_sync_id) BETWEEN 1 AND 512")}
 INSERT INTO retail_warehouse_bindings VALUES(:warehouse_id,trim(:name),:warehouse_session_id,:warehouse_sync_id) ON CONFLICT(warehouse_id) DO UPDATE SET name=excluded.name,session_id=excluded.session_id,sync_id=excluded.sync_id;
 SELECT warehouse_id,name FROM retail_warehouse_bindings WHERE warehouse_id=:warehouse_id;`);
}
// Invoked after the complete stock callback, in the same generic data transaction.
const settle=`
 DROP TABLE IF EXISTS temp._retail_settlement;
 CREATE TEMP TABLE _retail_settlement AS
 SELECT s.session_id,s.sync_id,s.phone,e.request_id event_id,
   CASE WHEN e.status NOT IN('applied','paid') THEN 'COUNT_REVIEW'
     WHEN NOT EXISTS(SELECT 1 FROM warehouse_items WHERE request_id=e.request_id) THEN 'EMPTY_COUNT'
     WHEN EXISTS(SELECT 1 FROM retail_pilot_session_prices p WHERE p.session_id=s.session_id AND NOT EXISTS(SELECT 1 FROM warehouse_items i WHERE i.request_id=e.request_id AND i.sku=p.sku)) THEN 'INCOMPLETE_COUNT'
     WHEN EXISTS(SELECT 1 FROM warehouse_items i LEFT JOIN retail_pilot_session_prices p ON p.session_id=s.session_id AND p.sku=i.sku WHERE i.request_id=e.request_id AND (i.delta IS NULL OR (i.delta<0 AND p.unit_price IS NULL))) THEN 'MISSING_BASELINE_OR_PRICE'
     WHEN COALESCE(w.balance,0)<COALESCE((SELECT sum(min(max(-i.delta,0),1000000000001/max(p.unit_price,1)+1)*p.unit_price) FROM warehouse_items i JOIN retail_pilot_session_prices p ON p.session_id=s.session_id AND p.sku=i.sku WHERE i.request_id=e.request_id),0) THEN 'INSUFFICIENT_FUNDS_AFTER_USE'
     WHEN COALESCE((SELECT sum(min(max(-i.delta,0),1000000000001/max(p.unit_price,1)+1)*p.unit_price) FROM warehouse_items i JOIN retail_pilot_session_prices p ON p.session_id=s.session_id AND p.sku=i.sku WHERE i.request_id=e.request_id),0)>1000000000000 THEN 'AMOUNT_LIMIT'
     ELSE '' END issue,
   COALESCE((SELECT sum(min(max(-i.delta,0),1000000000001/max(p.unit_price,1)+1)*p.unit_price) FROM warehouse_items i JOIN retail_pilot_session_prices p ON p.session_id=s.session_id AND p.sku=i.sku WHERE i.request_id=e.request_id),0) amount
 FROM retail_pilot_event_links l JOIN retail_pilot_sessions s USING(session_id) JOIN warehouse_events e ON e.request_id=l.event_id
 LEFT JOIN retail_pilot_wallets w ON w.sync_id=s.sync_id AND w.phone=s.phone
 WHERE s.state='closing' AND l.event_id=(SELECT event_id FROM temp._retail_delivery);
 INSERT INTO retail_pilot_ledger(entry_id,sync_id,phone,session_id,kind,amount,reason,created_at)
 SELECT 'sale:'||session_id,sync_id,phone,session_id,'sale',-amount,'previous-stock delta',${clock} FROM _retail_settlement WHERE issue=''
 ON CONFLICT(entry_id) DO NOTHING;
 UPDATE retail_pilot_wallets SET balance=balance-(SELECT amount FROM _retail_settlement x WHERE x.sync_id=retail_pilot_wallets.sync_id AND x.phone=retail_pilot_wallets.phone AND x.issue='')
 WHERE EXISTS(SELECT 1 FROM _retail_settlement x WHERE x.sync_id=retail_pilot_wallets.sync_id AND x.phone=retail_pilot_wallets.phone AND x.issue='');
 UPDATE retail_pilot_sessions SET state=CASE WHEN (SELECT issue FROM _retail_settlement x WHERE x.session_id=retail_pilot_sessions.session_id)='' THEN 'settled' ELSE 'review' END,
 event_id=(SELECT event_id FROM _retail_settlement x WHERE x.session_id=retail_pilot_sessions.session_id),amount=(SELECT amount FROM _retail_settlement x WHERE x.session_id=retail_pilot_sessions.session_id),note=(SELECT issue FROM _retail_settlement x WHERE x.session_id=retail_pilot_sessions.session_id)
 WHERE session_id IN(SELECT session_id FROM _retail_settlement);
 UPDATE warehouse_events SET status='paid' WHERE request_id IN(SELECT event_id FROM _retail_settlement WHERE issue='');
 DROP TABLE _retail_settlement; DROP TABLE _retail_delivery;
`;
function installWarehouse(db){
 if(!db.prepare("SELECT 1 FROM pragma_table_info('system_ai_cameras') WHERE name='io_command'").get())throw Error('Retail pilot requires Kho AI kèm IoT.');
 db.exec(schema);
 if(!db.prepare("SELECT 1 FROM pragma_table_info('retail_pilot_sessions') WHERE name='review_resolved'").get())db.exec('ALTER TABLE retail_pilot_sessions ADD COLUMN review_resolved INTEGER NOT NULL DEFAULT 0 CHECK(review_resolved IN(0,1))');
 db.exec("DROP INDEX IF EXISTS retail_pilot_one_customer;CREATE UNIQUE INDEX retail_pilot_one_customer ON retail_pilot_sessions(camera_id) WHERE state IN('opening','open','closing') OR (state='review' AND review_resolved=0);");
 db.exec("CREATE TABLE IF NOT EXISTS retail_pilot_review_resolutions(session_id TEXT PRIMARY KEY,operator TEXT NOT NULL,reason TEXT NOT NULL,created_at INTEGER NOT NULL)");
 put(db,'retail-pilot-config',`SELECT c.camera_id,c.area_name,c.enabled camera_enabled,COALESCE(p.enabled,0) enabled,COALESCE(p.min_balance,1) min_balance,p.backend_name,'retail-pilot-'||c.camera_id page_id,p.control_page_id,p.control_command_id,p.count_page_id,p.count_command_id,
 (SELECT json_group_array(json_object('sku',sku,'unit_price',unit_price)) FROM retail_pilot_prices WHERE camera_id=c.camera_id) prices
 FROM system_ai_cameras c LEFT JOIN retail_pilot_config p USING(camera_id) WHERE c.sync_id=:sync_id ORDER BY c.rowid;`);
 put(db,'retail-pilot-configure',`${guard("EXISTS(SELECT 1 FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id=:sync_id) AND :enabled IN('0','1',0,1) AND CAST(:min_balance AS INTEGER) BETWEEN 1 AND 1000000000000 AND json_valid(:prices) AND json_type(:prices)='array' AND json_array_length(:prices) BETWEEN 1 AND 500 AND NOT EXISTS(SELECT 1 FROM json_each(:prices) WHERE json_type(value,'$.sku') IS NOT 'text' OR json_type(value,'$.unit_price') IS NOT 'integer' OR json_extract(value,'$.unit_price') NOT BETWEEN 0 AND 1000000000 OR NOT EXISTS(SELECT 1 FROM warehouse_products WHERE sync_id=:sync_id AND enabled=1 AND sku=json_extract(value,'$.sku'))) AND (SELECT count(DISTINCT json_extract(value,'$.sku')) FROM json_each(:prices))=json_array_length(:prices) AND NOT EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE camera_id=:camera_id AND (state IN('opening','open','closing') OR (state='review' AND review_resolved=0)))")}
 INSERT INTO retail_pilot_config VALUES(:camera_id,:sync_id,CAST(:enabled AS INTEGER),CAST(:min_balance AS INTEGER),'retail-pilot-'||lower(hex(randomblob(12))),'retail-control-'||lower(hex(randomblob(16))),'retail-unlock-'||lower(hex(randomblob(16))),'retail-count-'||lower(hex(randomblob(16))),'retail-count-'||lower(hex(randomblob(16)))) ON CONFLICT(camera_id) DO UPDATE SET enabled=excluded.enabled,min_balance=excluded.min_balance;
 DELETE FROM retail_pilot_prices WHERE camera_id=:camera_id;
 INSERT INTO retail_pilot_prices SELECT :camera_id,json_extract(value,'$.sku'),json_extract(value,'$.unit_price') FROM json_each(:prices);
 UPDATE warehouse_camera_schedules SET mode='off' WHERE camera_id=:camera_id AND CAST(:enabled AS INTEGER)=1;
 UPDATE warehouse_camera_events SET enabled=0 WHERE camera_id=:camera_id AND CAST(:enabled AS INTEGER)=1;
 SELECT camera_id,enabled FROM retail_pilot_config WHERE camera_id=:camera_id;`);
 put(db,'retail-pilot-wallets','SELECT phone,balance FROM retail_pilot_wallets WHERE sync_id=:sync_id ORDER BY phone;');
 put(db,'retail-pilot-credit',`${guard("length(:request_id) BETWEEN 1 AND 96 AND length(:phone) BETWEEN 8 AND 16 AND :phone NOT GLOB '*[^0-9+]*' AND CAST(:amount AS INTEGER)=:amount AND CAST(:amount AS INTEGER) BETWEEN 1 AND 1000000000000 AND length(trim(:reason)) BETWEEN 1 AND 240 AND NOT EXISTS(SELECT 1 FROM retail_pilot_ledger WHERE entry_id='credit:'||:request_id AND (sync_id<>:sync_id OR phone<>:phone OR amount<>CAST(:amount AS INTEGER) OR reason<>:reason))")}
 DROP TABLE IF EXISTS temp._retail_credit;CREATE TEMP TABLE _retail_credit AS SELECT 1 fresh WHERE NOT EXISTS(SELECT 1 FROM retail_pilot_ledger WHERE entry_id='credit:'||:request_id);
 INSERT INTO retail_pilot_wallets VALUES(:sync_id,:phone,0) ON CONFLICT DO NOTHING;
 UPDATE retail_pilot_wallets SET balance=balance+CAST(:amount AS INTEGER) WHERE sync_id=:sync_id AND phone=:phone AND EXISTS(SELECT 1 FROM _retail_credit);
 INSERT INTO retail_pilot_ledger SELECT 'credit:'||:request_id,:sync_id,:phone,NULL,'credit',CAST(:amount AS INTEGER),:reason,${clock} WHERE EXISTS(SELECT 1 FROM _retail_credit);
 DROP TABLE _retail_credit;SELECT phone,balance FROM retail_pilot_wallets WHERE sync_id=:sync_id AND phone=:phone;`);
 put(db,'retail-pilot-open',`${guard("length(:request_id) BETWEEN 1 AND 96 AND length(:phone) BETWEEN 8 AND 16 AND :phone NOT GLOB '*[^0-9+]*' AND NOT EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE session_id=:request_id AND (phone<>:phone OR camera_id<>:camera_id OR sync_id<>:sync_id))")}
 INSERT INTO retail_pilot_sessions(session_id,camera_id,sync_id,phone,opened_at,state)
 SELECT :request_id,:camera_id,:sync_id,:phone,${clock},'opening' FROM retail_pilot_config c JOIN system_ai_cameras a USING(camera_id) JOIN retail_pilot_wallets w ON w.sync_id=c.sync_id AND w.phone=:phone
 WHERE c.camera_id=:camera_id AND c.sync_id=:sync_id AND c.enabled=1 AND a.enabled=1 AND w.balance>=c.min_balance
 AND NOT EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE camera_id=:camera_id AND (state IN('opening','open','closing') OR (state='review' AND review_resolved=0))) AND NOT EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE session_id=:request_id);
 INSERT OR IGNORE INTO retail_pilot_session_prices SELECT s.session_id,p.sku,p.unit_price FROM retail_pilot_sessions s JOIN retail_pilot_prices p USING(camera_id) WHERE s.session_id=:request_id;
 SELECT s.session_id,s.state,s.unlock_claimed FROM retail_pilot_sessions s WHERE s.camera_id=:camera_id AND s.sync_id=:sync_id AND s.phone=:phone AND (s.session_id=:request_id OR (s.state IN('opening','open','closing') OR (s.state='review' AND s.review_resolved=0))) ORDER BY s.opened_at DESC LIMIT 1;`);
 put(db,'retail-pilot-unlock-claim',`DROP TABLE IF EXISTS temp._retail_unlock; CREATE TEMP TABLE _retail_unlock AS SELECT session_id FROM retail_pilot_sessions WHERE session_id=:shopping_id AND sync_id=:sync_id AND phone=:phone AND state='opening' AND unlock_claimed=0;
 UPDATE retail_pilot_sessions SET unlock_claimed=1,state='open' WHERE session_id IN(SELECT session_id FROM _retail_unlock);
 SELECT session_id,1 should_send FROM _retail_unlock;DROP TABLE _retail_unlock;`);
 put(db,'retail-pilot-close',`DROP TABLE IF EXISTS temp._retail_close;CREATE TEMP TABLE _retail_close AS SELECT session_id FROM retail_pilot_sessions WHERE camera_id=:camera_id AND sync_id=:sync_id AND phone=:phone AND state='open' AND unlock_claimed=1;
 UPDATE retail_pilot_sessions SET state='closing',count_source='qr' WHERE session_id IN(SELECT session_id FROM _retail_close);
 SELECT session_id,1 should_count FROM _retail_close;DROP TABLE _retail_close;`);
 put(db,'retail-pilot-fail',`UPDATE retail_pilot_sessions SET state='review',note=substr(:reason,1,240) WHERE session_id=:shopping_id AND sync_id=:sync_id AND phone=:phone AND (state IN('opening','open','closing') OR (state='review' AND review_resolved=0));SELECT session_id,state,note FROM retail_pilot_sessions WHERE session_id=:shopping_id AND phone=:phone AND sync_id=:sync_id;`);
 put(db,'retail-pilot-review-resolve',`${guard("length(trim(:reason)) BETWEEN 1 AND 240 AND length(trim(:operator)) BETWEEN 1 AND 120 AND EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE session_id=:shopping_id AND sync_id=:sync_id AND state='review') AND NOT EXISTS(SELECT 1 FROM retail_pilot_review_resolutions WHERE session_id=:shopping_id AND (reason<>trim(:reason) OR operator<>trim(:operator)))")}
 INSERT OR IGNORE INTO retail_pilot_review_resolutions SELECT session_id,trim(:operator),trim(:reason),${clock} FROM retail_pilot_sessions WHERE session_id=:shopping_id AND sync_id=:sync_id AND state='review';
 UPDATE retail_pilot_sessions SET review_resolved=1 WHERE session_id=:shopping_id AND sync_id=:sync_id AND state='review';
 SELECT session_id,state,review_resolved FROM retail_pilot_sessions WHERE session_id=:shopping_id AND sync_id=:sync_id;`);
 put(db,'retail-pilot-status',`SELECT s.session_id,s.camera_id,s.state,s.amount,s.note,s.review_resolved,s.event_id,w.balance FROM retail_pilot_sessions s JOIN retail_pilot_wallets w ON w.sync_id=s.sync_id AND w.phone=s.phone WHERE s.sync_id=:sync_id AND s.phone=:phone AND s.camera_id=:camera_id ORDER BY s.opened_at DESC,s.rowid DESC LIMIT 10;`);
 put(db,'retail-pilot-history',`SELECT s.*,COALESCE((SELECT sum(amount) FROM retail_pilot_ledger WHERE session_id=s.session_id AND kind='refund'),0) refunded FROM retail_pilot_sessions s WHERE s.sync_id=:sync_id ORDER BY opened_at DESC,rowid DESC LIMIT 100;`);
 put(db,'retail-pilot-refund',`${guard("CAST(:amount AS INTEGER)=:amount AND CAST(:amount AS INTEGER) BETWEEN 1 AND 1000000000000 AND length(:request_id) BETWEEN 1 AND 96 AND length(trim(:reason)) BETWEEN 1 AND 240 AND EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE session_id=:shopping_id AND sync_id=:sync_id AND state='settled') AND NOT EXISTS(SELECT 1 FROM retail_pilot_ledger WHERE entry_id='refund:'||:request_id AND (session_id<>:shopping_id OR sync_id<>:sync_id OR amount<>CAST(:amount AS INTEGER) OR reason<>:reason)) AND (EXISTS(SELECT 1 FROM retail_pilot_ledger WHERE entry_id='refund:'||:request_id) OR CAST(:amount AS INTEGER)+COALESCE((SELECT sum(amount) FROM retail_pilot_ledger WHERE session_id=:shopping_id AND kind='refund'),0)<=(SELECT amount FROM retail_pilot_sessions WHERE session_id=:shopping_id))")}
 DROP TABLE IF EXISTS temp._retail_refund;CREATE TEMP TABLE _retail_refund AS SELECT * FROM retail_pilot_sessions WHERE session_id=:shopping_id AND sync_id=:sync_id AND NOT EXISTS(SELECT 1 FROM retail_pilot_ledger WHERE entry_id='refund:'||:request_id);
 UPDATE retail_pilot_wallets SET balance=balance+CAST(:amount AS INTEGER) WHERE sync_id=:sync_id AND phone IN(SELECT phone FROM _retail_refund);
 INSERT INTO retail_pilot_ledger SELECT 'refund:'||:request_id,sync_id,phone,session_id,'refund',CAST(:amount AS INTEGER),:reason,${clock} FROM _retail_refund;
 DROP TABLE _retail_refund;SELECT session_id,amount FROM retail_pilot_sessions WHERE session_id=:shopping_id AND sync_id=:sync_id;`);
 put(db,'retail-pilot-io-begin',`DROP TABLE IF EXISTS temp._retail_io_claim;CREATE TEMP TABLE _retail_io_claim AS SELECT s.session_id FROM retail_pilot_sessions s JOIN retail_pilot_config p USING(camera_id) JOIN system_ai_cameras c USING(camera_id) WHERE c.api_key=:c1 AND c.sync_id=:sync_id AND p.enabled=1 AND s.state='open' AND s.unlock_claimed=1;
 UPDATE retail_pilot_sessions SET state='closing',count_source='io' WHERE session_id IN(SELECT session_id FROM _retail_io_claim);
 SELECT CASE WHEN EXISTS(SELECT 1 FROM _retail_io_claim) THEN 'OK' WHEN EXISTS(SELECT 1 FROM retail_pilot_sessions s JOIN system_ai_cameras c USING(camera_id) WHERE c.api_key=:c1 AND c.sync_id=:sync_id AND s.state='closing') THEN 'SKIP' ELSE 'PASS' END c1,COALESCE((SELECT session_id FROM _retail_io_claim),'') c2;DROP TABLE _retail_io_claim;`);
 put(db,'retail-pilot-io-fail',`${guard("length(trim(:c3)) BETWEEN 1 AND 240 AND EXISTS(SELECT 1 FROM system_ai_cameras WHERE api_key=:c1 AND sync_id=:sync_id)")}
 UPDATE retail_pilot_sessions SET state='review',note='IO: '||substr(:c3,1,230) WHERE sync_id=:sync_id AND camera_id IN(SELECT camera_id FROM system_ai_cameras WHERE api_key=:c1 AND sync_id=:sync_id) AND state='closing' AND count_source='io' AND (COALESCE(:c2,'')='' OR session_id=:c2);
 SELECT 'OK' c1;`);
 put(db,'retail-pilot-stock-correct',`${guard("length(:request_id) BETWEEN 1 AND 96 AND length(trim(:reason)) BETWEEN 1 AND 240 AND length(:phone) BETWEEN 8 AND 16 AND EXISTS(SELECT 1 FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id=:sync_id) AND NOT EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE camera_id=:camera_id AND (state IN('opening','open','closing') OR (state='review' AND review_resolved=0))) AND json_valid(:items) AND json_type(:items)='array' AND json_array_length(:items) BETWEEN 1 AND 500 AND NOT EXISTS(SELECT 1 FROM json_each(:items) WHERE json_type(value,'$.sku') IS NOT 'text' OR json_type(value,'$.quantity') IS NOT 'integer' OR json_extract(value,'$.quantity') NOT BETWEEN 0 AND 1000000000 OR NOT EXISTS(SELECT 1 FROM warehouse_products WHERE sync_id=:sync_id AND sku=json_extract(value,'$.sku') AND enabled=1)) AND (SELECT count(DISTINCT json_extract(value,'$.sku')) FROM json_each(:items))=json_array_length(:items) AND NOT EXISTS(SELECT 1 FROM warehouse_events WHERE request_id='correction:'||:request_id AND (camera_id<>:camera_id OR actor<>:phone OR json_extract(result_json,'$.reason')<>:reason OR json_extract(result_json,'$.items')<>json(:items)))")}
 INSERT OR IGNORE INTO warehouse_events(request_id,camera_id,revision,area_name,actor,requested_at,captured_at,status,result_json)
 SELECT 'correction:'||:request_id,camera_id,revision,area_name,:phone,${clock},strftime('%Y-%m-%dT%H:%M:%fZ','now'),'applied',json_object('manual_correction',1,'reason',:reason,'items',json(:items)) FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id=:sync_id;
 INSERT OR IGNORE INTO warehouse_items(request_id,sku,name,quantity,delta)
 SELECT 'correction:'||:request_id,p.sku,p.name,json_extract(j.value,'$.quantity'),json_extract(j.value,'$.quantity')-(SELECT i.quantity FROM warehouse_items i JOIN warehouse_events e USING(request_id) WHERE e.camera_id=:camera_id AND e.status IN('applied','paid') AND e.request_id<>'correction:'||:request_id AND i.sku=p.sku ORDER BY e.requested_at DESC,e.rowid DESC LIMIT 1)
 FROM json_each(:items) j JOIN warehouse_products p ON p.sync_id=:sync_id AND p.sku=json_extract(j.value,'$.sku');
 SELECT request_id,status FROM warehouse_events WHERE request_id='correction:'||:request_id;`);
 const callback=db.prepare("SELECT source FROM system_macros WHERE name='warehouse-ai-count-result'").get().source;
 const io=db.prepare("SELECT source FROM system_macros WHERE name='warehouse-io-result'").get().source;
 put(db,'retail-pilot-ai-result',`${callback}
 INSERT OR IGNORE INTO retail_pilot_event_links SELECT e.request_id,s.session_id FROM warehouse_events e JOIN retail_pilot_sessions s USING(camera_id) JOIN retail_pilot_config p USING(camera_id) WHERE e.request_id=:request_id AND s.sync_id=:sync_id AND s.state='closing' AND s.count_source='qr' AND e.requested_at>=s.opened_at AND e.actor='backend:'||p.backend_name;
 DROP TABLE IF EXISTS temp._retail_delivery;CREATE TEMP TABLE _retail_delivery AS SELECT :request_id event_id;${settle}
 SELECT request_id,status FROM warehouse_events WHERE request_id=:request_id;`);
 db.prepare('INSERT INTO system_service_macros(name,service) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET service=excluded.service').run('retail-pilot-ai-result','ai-count');
 put(db,'retail-pilot-io-result',`${guard("COALESCE(:c9,'')='' OR EXISTS(SELECT 1 FROM retail_pilot_sessions s JOIN system_ai_cameras c USING(camera_id) WHERE s.session_id=:c9 AND s.sync_id=:sync_id AND c.api_key=:c1 AND s.count_source='io')")}${io}
 INSERT OR IGNORE INTO retail_pilot_event_links SELECT e.request_id,s.session_id FROM warehouse_events e JOIN retail_pilot_sessions s USING(camera_id) WHERE e.request_id=:c2 AND s.session_id=:c9 AND s.sync_id=:sync_id AND s.state='closing' AND s.count_source='io';
 DROP TABLE IF EXISTS temp._retail_delivery;CREATE TEMP TABLE _retail_delivery AS SELECT :c2 event_id;${settle}
 SELECT 'OK' c1 FROM warehouse_events WHERE request_id=:c2;`);
 for(const name of ['warehouse-history','warehouse-history-admin','warehouse-event','warehouse-event-admin']){
  const row=db.prepare('SELECT source FROM system_macros WHERE name=?').get(name);
  if(row&&!row.source.includes('retail_managed'))put(db,name,row.source.replace('SELECT e.request_id,',"SELECT EXISTS(SELECT 1 FROM retail_pilot_config pc WHERE pc.camera_id=e.camera_id AND pc.enabled=1) retail_managed,e.request_id,"));
 }
 require('./warehouse-history-display.cjs').install(db);
 const prepare=db.prepare("SELECT source FROM system_macros WHERE name='warehouse-payment-prepare'").get();
 if(prepare&&!prepare.source.includes('retail_pilot_config'))put(db,'warehouse-payment-prepare',guard("NOT EXISTS(SELECT 1 FROM retail_pilot_config WHERE camera_id=:camera_id AND enabled=1)")+prepare.source);
 // Pages/commands are installed disabled until camera configuration is selected.
 const html=fs.readFileSync(path.join(__dirname,'warehouse-shop.html'),'utf8');
 db.prepare('INSERT INTO system_pages(page_id,html,sync_id,enabled,title,meta) VALUES(?,?,?,0,?,?) ON CONFLICT(page_id) DO UPDATE SET html=excluded.html').run('retail-pilot-base',html,'<<syncid>>','Kho tự phục vụ',JSON.stringify({hideLink:true}));
 const pages=`
 INSERT INTO system_pages(page_id,html,require_phone,sync_id,enabled,title,meta)
 SELECT 'retail-pilot-'||p.camera_id,replace(b.html,'__RETAIL_BACKEND_NAME__',p.backend_name),1,p.sync_id,p.enabled,'Kho tự phục vụ · '||c.area_name,json_object('hideLink',json('true'),'publicApi',json_object('context',json_object('camera_id',p.camera_id),'backends',json_array(p.backend_name))) FROM retail_pilot_config p JOIN system_ai_cameras c USING(camera_id) JOIN system_pages b ON b.page_id='retail-pilot-base' WHERE p.camera_id=NEW.camera_id
 ON CONFLICT(page_id) DO UPDATE SET html=excluded.html,sync_id=excluded.sync_id,enabled=excluded.enabled,meta=excluded.meta;
 INSERT INTO system_pages(page_id,html,require_phone,sync_id,enabled,title,meta)
 SELECT p.control_page_id,b.html,1,p.sync_id,p.enabled,'Điều khiển cửa',json_object('hideLink',json('true'),'publicApi',json_object('allowedCommands',json_array(p.control_command_id),'backendCommands',json_object(p.control_command_id,json_array(p.backend_name)))) FROM retail_pilot_config p JOIN system_pages b ON b.page_id='retail-pilot-base' WHERE p.camera_id=NEW.camera_id
 ON CONFLICT(page_id) DO UPDATE SET enabled=excluded.enabled,meta=excluded.meta;
 INSERT INTO system_pages(page_id,html,require_phone,sync_id,enabled,title,meta)
 SELECT p.count_page_id,b.html,1,p.sync_id,p.enabled,'Đếm kết thúc mua',json_object('hideLink',json('true'),'publicApi',json_object('commandTarget',json_object('type','ai-count','cameraParam','camera_id','callbackMacro','retail-pilot-ai-result'),'allowedCommands',json_array(p.count_command_id),'backendCommands',json_object(p.count_command_id,json_array(p.backend_name)))) FROM retail_pilot_config p JOIN system_pages b ON b.page_id='retail-pilot-base' WHERE p.camera_id=NEW.camera_id
 ON CONFLICT(page_id) DO UPDATE SET enabled=excluded.enabled,meta=excluded.meta;
 INSERT INTO system_cmds(cmd_id,command_template,require_phone,sync_id,enabled,page_only,params_schema) SELECT control_command_id,'D5N24',0,sync_id,enabled,1,'{}' FROM retail_pilot_config WHERE camera_id=NEW.camera_id ON CONFLICT(cmd_id) DO UPDATE SET enabled=excluded.enabled;
 INSERT INTO system_cmds(cmd_id,command_template,require_phone,sync_id,enabled,page_only,params_schema) SELECT count_command_id,'ai-count',0,sync_id,enabled,1,json_object('camera_id',json_object('type','string','required',json('true'),'enum',json_array(camera_id)),'request_id',json_object('type','string','required',json('true'),'maxLength',36,'pattern','^[0-9a-fA-F-]{36}$')) FROM retail_pilot_config WHERE camera_id=NEW.camera_id ON CONFLICT(cmd_id) DO UPDATE SET enabled=excluded.enabled;`;
 db.exec('DROP TRIGGER IF EXISTS retail_pilot_pages_insert;DROP TRIGGER IF EXISTS retail_pilot_pages_update;');
 db.exec(`CREATE TRIGGER retail_pilot_pages_insert AFTER INSERT ON retail_pilot_config BEGIN ${pages} END;CREATE TRIGGER retail_pilot_pages_update AFTER UPDATE ON retail_pilot_config BEGIN ${pages} END;`);
 require('./warehouse-door.cjs').install(db);
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='rc3_warehouse_bindings'").get())require('./commerce/warehouse-revenue.cjs').install(db);
}
module.exports={installAccount,installWarehouse,schema};
