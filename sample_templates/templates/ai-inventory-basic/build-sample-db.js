const fs = require('node:fs');
const path = require('node:path');
const Database = require('better-sqlite3');

// Reuse the IoT page/command tables. The disabled base page supplies the HTML.
// This fragment is also used by the upgrade without editing camera revisions.
const cameraPageStatements = [
  `INSERT INTO system_pages(page_id,html,require_email,require_phone,sync_id,enabled,title,meta)
    SELECT 'warehouse-'||c.camera_id,p.html,0,1,c.sync_id,c.enabled,c.area_name,
      json_object('hideLink',json('true'),'publicApi',json_object('stream',json('false'),
        'context',json_object('camera_id',c.camera_id),
        'commandTarget',json_object('type','ai-count','cameraParam','camera_id'),
        'allowedCommands',json_array('warehouse-count-'||c.camera_id),
        'macros',json_object('warehouse-camera',json('{}'),'warehouse-latest',json('{}'))))
    FROM system_ai_cameras c JOIN system_pages p ON p.page_id='warehouse'
    WHERE c.camera_id=:camera_id AND c.sync_id=:sync_id
    ON CONFLICT(page_id) DO UPDATE SET html=excluded.html,require_email=0,require_phone=1,
      sync_id=excluded.sync_id,enabled=excluded.enabled,title=excluded.title,meta=excluded.meta;`,
  `INSERT INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,enabled,page_only,params_schema)
    SELECT 'warehouse-count-'||camera_id,'ai-count',0,1,sync_id,enabled,1,
      json_object('camera_id',json_object('type','string','required',json('true'),'enum',json_array(camera_id)),
        'request_id',json_object('type','string','required',json('true'),'maxLength',36,'pattern','^[0-9a-fA-F-]{36}$'))
    FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id=:sync_id
    ON CONFLICT(cmd_id) DO UPDATE SET command_template=excluded.command_template,require_email=0,require_phone=1,
      sync_id=excluded.sync_id,enabled=excluded.enabled,page_only=1,params_schema=excluded.params_schema;`
];

function cameraStatements(mode = 'basic') {
  if (mode !== 'iot') return cameraPageStatements;
  return [cameraPageStatements[0].replace("'commandTarget',json_object('type','ai-count','cameraParam','camera_id'),", "'warehouseMode','iot','hideGatewayText',json('true'),"),
    cameraPageStatements[1].replace("camera_id,'ai-count',0,1", "camera_id,io_command||','||json_quote(api_key)||',\"<<phone>>\"',0,1")];
}

function build(file = path.join(__dirname, 'sample.sqlite'), mode = 'basic') {
  if (!['basic','iot'].includes(mode)) throw Error('Unknown warehouse mode');
  const iot = mode === 'iot';
  if (fs.existsSync(file)) fs.unlinkSync(file);
  const db = new Database(file);
  db.exec(`
    CREATE TABLE system_pages(page_id TEXT PRIMARY KEY,html TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,enabled INTEGER DEFAULT 1,title TEXT,meta TEXT);
    CREATE TABLE system_cmds(cmd_id TEXT PRIMARY KEY,command_template TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,params_schema TEXT,enabled INTEGER DEFAULT 1,page_only INTEGER DEFAULT 1);
    CREATE TABLE system_macros(name TEXT PRIMARY KEY,comment TEXT DEFAULT '',source TEXT NOT NULL,enabled INTEGER DEFAULT 1);
    CREATE TABLE system_service_macros(name TEXT PRIMARY KEY,service TEXT NOT NULL);
    CREATE TABLE system_ai_cameras(camera_id TEXT PRIMARY KEY,area_name TEXT NOT NULL,api_key TEXT NOT NULL,sync_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,revision INTEGER NOT NULL DEFAULT 1,product_map TEXT NOT NULL DEFAULT '[]',callback_macro TEXT NOT NULL DEFAULT '${iot ? '' : 'warehouse-ai-count-result'}'${iot ? ",io_command TEXT NOT NULL DEFAULT 'N20'" : ''});
    CREATE UNIQUE INDEX camera_key_unique ON system_ai_cameras(api_key) WHERE api_key<>'';
    CREATE TABLE warehouse_events(request_id TEXT PRIMARY KEY,camera_id TEXT NOT NULL,revision INTEGER NOT NULL,area_name TEXT,actor TEXT,requested_at INTEGER,captured_at TEXT,status TEXT NOT NULL,image_url TEXT,cost REAL,error TEXT,result_json TEXT NOT NULL);
    CREATE INDEX warehouse_camera_history ON warehouse_events(camera_id,requested_at DESC);
    CREATE TABLE warehouse_items(request_id TEXT NOT NULL,sku TEXT NOT NULL,name TEXT NOT NULL,quantity INTEGER NOT NULL,delta INTEGER,PRIMARY KEY(request_id,sku));
  `);
  require('./products.cjs').install(db);
  const macro = (name, source) => db.prepare('INSERT INTO system_macros(name,source) VALUES (?,?)').run(name, source.trim());
  for (const {name,source} of require('./history-edit-macros.cjs')()) macro(name,source);
  macro('warehouse-cameras-admin', `SELECT camera_id,area_name,enabled,revision,${iot ? 'io_command,' : ''}CASE WHEN api_key<>'' THEN 1 ELSE 0 END AS has_key FROM system_ai_cameras WHERE sync_id=:sync_id ORDER BY rowid;`);
  macro('warehouse-camera-config', `SELECT api_key FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id=:sync_id;`);
  macro('warehouse-camera-save', `
    DROP TABLE IF EXISTS temp._camera_guard;
    CREATE TEMP TABLE _camera_guard(valid INTEGER NOT NULL CHECK(valid=1));
    INSERT INTO _camera_guard SELECT CASE WHEN length(:camera_id) BETWEEN 1 AND 96 AND :camera_id NOT GLOB '*[^A-Za-z0-9._-]*'
      AND length(trim(:area_name)) BETWEEN 1 AND 120 AND length(COALESCE(:api_key,''))<=512
      AND (length(trim(COALESCE(:api_key,'')))>0 OR EXISTS(SELECT 1 FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id=:sync_id))
      AND NOT EXISTS(SELECT 1 FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id<>:sync_id)
      ${iot ? "AND length(COALESCE(:io_command,'N20')) BETWEEN 2 AND 5 AND substr(COALESCE(:io_command,'N20'),1,1)='N' AND substr(COALESCE(:io_command,'N20'),2) NOT GLOB '*[^0-9]*'" : ''}
      THEN 1 ELSE 0 END;
    INSERT INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,enabled,product_map)
      VALUES(:camera_id,trim(:area_name),trim(COALESCE(:api_key,'')),:sync_id,CASE WHEN :enabled='0' THEN 0 ELSE 1 END,'[]')
      ON CONFLICT(camera_id) DO UPDATE SET area_name=excluded.area_name,api_key=CASE WHEN excluded.api_key='' THEN api_key ELSE excluded.api_key END,
      enabled=excluded.enabled,product_map='[]',revision=revision+1;
    ${iot ? "UPDATE system_ai_cameras SET io_command=COALESCE(:io_command,'N20') WHERE camera_id=:camera_id AND sync_id=:sync_id;" : ''}
    DROP TABLE _camera_guard;
    ${cameraStatements(mode).join('\n')}
    SELECT camera_id,area_name FROM system_ai_cameras WHERE camera_id=:camera_id AND sync_id=:sync_id;
  `);
  macro('warehouse-cameras', `SELECT camera_id,area_name FROM system_ai_cameras WHERE sync_id=:sync_id AND enabled=1 ORDER BY rowid;`);
  macro('warehouse-camera', `SELECT camera_id,area_name FROM system_ai_cameras WHERE sync_id=:sync_id AND enabled=1 AND camera_id=:camera_id;`);
  macro('warehouse-stock', require('./product-count.cjs').stock);
  macro('warehouse-latest', `SELECT e.request_id,e.captured_at,e.image_url,e.requested_at,
    (SELECT json_group_array(json_object('sku',i.sku,'name',i.name,'quantity',i.quantity,'delta',i.delta)) FROM warehouse_items i WHERE i.request_id=e.request_id) AS items
    FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
    WHERE c.sync_id=:sync_id AND c.enabled=1 AND e.camera_id=:camera_id AND e.status='applied' ORDER BY e.requested_at DESC LIMIT 1;`);
  macro('warehouse-history', `SELECT e.request_id,e.captured_at,e.requested_at,e.status,e.actor,e.image_url,e.error,
    (SELECT sum(quantity) FROM warehouse_items WHERE request_id=e.request_id) AS quantity,
    (SELECT sum(delta) FROM warehouse_items WHERE request_id=e.request_id) AS delta
    FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
    WHERE c.sync_id=:sync_id AND c.enabled=1 AND e.camera_id=:camera_id
      AND (COALESCE(:hide_errors,'0')<>'1' OR e.status='applied')
    ORDER BY e.requested_at DESC LIMIT 30 OFFSET max(0,CAST(COALESCE(:offset,0) AS INTEGER));`);
  macro('warehouse-event', `SELECT e.request_id,e.captured_at,e.image_url,e.status,e.error,e.actor,
    (SELECT json_group_array(json_object('sku',i.sku,'name',i.name,'quantity',i.quantity,'delta',i.delta)) FROM warehouse_items i WHERE i.request_id=e.request_id) AS items
    FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
    WHERE c.sync_id=:sync_id AND c.enabled=1 AND e.camera_id=:camera_id AND e.request_id=:request_id;`);
  macro('warehouse-ai-count-result', require('./product-count.cjs').callback);
  db.prepare('INSERT INTO system_service_macros VALUES (?,?)').run('warehouse-ai-count-result', 'ai-count');
  if (iot) {
    macro('warehouse-program-save', require('./program-setting.cjs').source);
    // IO forwards scalar polling fields; comma-separated codes/quantities are decoded only on ROSA.
    // This is an ordinary authenticated data macro. Billing remains owned by ai-count.
    const resultSql = db.prepare("SELECT source FROM system_macros WHERE name='warehouse-ai-count-result'").get().source
      .replace(/:(request_id|camera_id|camera_revision|area_name|actor|requested_at|result)\b/g,
        (_, name) => '(SELECT '+name+' FROM temp._warehouse_io_report)');
    macro('warehouse-io-result', `
      DROP TABLE IF EXISTS temp._warehouse_io_guard;
      CREATE TEMP TABLE _warehouse_io_guard(valid INTEGER NOT NULL CHECK(valid=1));
      INSERT INTO _warehouse_io_guard SELECT CASE WHEN length(:c2)=22 AND :c2 NOT GLOB '*[^A-Za-z0-9_-]*'
        AND :c3 IN ('succeeded','failed','partial','busy','unknown')
        AND length(COALESCE(:c4,''))<=80500 AND length(COALESCE(:c5,''))<=8500
        AND (trim(COALESCE(:c7,'')) IN ('','cảm biến') OR (length(trim(:c7)) BETWEEN 8 AND 16
          AND trim(:c7) NOT GLOB '*[^0-9+]*' AND instr(substr(trim(:c7),2),'+')=0))
        AND EXISTS(SELECT 1 FROM system_ai_cameras WHERE api_key=:c1 AND sync_id=:sync_id)
        AND NOT EXISTS(SELECT 1 FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
          WHERE e.request_id=:c2 AND (c.api_key<>:c1 OR c.sync_id<>:sync_id))
        THEN 1 ELSE 0 END;
      DROP TABLE IF EXISTS temp._warehouse_io_csv;
      CREATE TEMP TABLE _warehouse_io_csv AS
      WITH RECURSIVE split(kind,pos,value,rest) AS (
        SELECT 'code',0,'',CASE WHEN COALESCE(:c4,'')='' THEN '' ELSE :c4||',' END
        UNION ALL SELECT 'quantity',0,'',CASE WHEN COALESCE(:c5,'')='' THEN '' ELSE :c5||',' END
        UNION ALL SELECT kind,pos+1,substr(rest,1,instr(rest,',')-1),substr(rest,instr(rest,',')+1)
          FROM split WHERE rest<>'' AND pos<501
      ) SELECT kind,pos,value FROM split WHERE pos>0;
      INSERT INTO _warehouse_io_guard SELECT CASE WHEN
        (SELECT count(*) FROM _warehouse_io_csv WHERE kind='code')=(SELECT count(*) FROM _warehouse_io_csv WHERE kind='quantity')
        AND (SELECT count(*) FROM _warehouse_io_csv WHERE kind='code')<=500
        AND NOT EXISTS(SELECT 1 FROM _warehouse_io_csv WHERE
          (kind='code' AND (trim(value)='' OR length(value)>160 OR instr(value,char(10))>0 OR instr(value,char(13))>0))
          OR (kind='quantity' AND (value='' OR value GLOB '*[^0-9]*' OR length(value)>16 OR CAST(value AS INTEGER)>9007199254740991)))
        AND NOT EXISTS(SELECT value FROM _warehouse_io_csv WHERE kind='code' GROUP BY value HAVING count(*)>1)
        THEN 1 ELSE 0 END;
      DROP TABLE IF EXISTS temp._warehouse_io_report;
      CREATE TEMP TABLE _warehouse_io_report AS SELECT :c2 AS request_id,c.camera_id,c.revision AS camera_revision,c.area_name,
        COALESCE(NULLIF(trim(:c7),''),'device:'||:ioid) AS actor,
        CAST(round((julianday('now')-2440587.5)*86400000) AS INTEGER) AS requested_at,
        json_object('status',:c3,'captured_at',strftime('%Y-%m-%dT%H:%M:%fZ','now'),'image_url',CASE WHEN length(:c6)=55 AND :c6 NOT GLOB '*[^A-Za-z0-9_-]*' THEN 'https://vision.ioeasy.com/count-images/'||:c6||'.jpg' ELSE NULL END,'error',:c8,
          'image_saved',CASE WHEN length(:c6)=55 AND :c6 NOT GLOB '*[^A-Za-z0-9_-]*' THEN 1 ELSE 0 END,
          'items',json((SELECT json_group_array(json_object('code',v.value,'quantity',CAST(q.value AS INTEGER)))
            FROM _warehouse_io_csv v JOIN _warehouse_io_csv q ON v.pos=q.pos AND q.kind='quantity' WHERE v.kind='code'))
        ) AS result
      FROM system_ai_cameras c WHERE c.api_key=:c1 AND c.sync_id=:sync_id
        AND NOT EXISTS(SELECT 1 FROM warehouse_events WHERE request_id=:c2);
      ${resultSql}
      DROP TABLE _warehouse_io_report;
      DROP TABLE _warehouse_io_csv;
      DROP TABLE _warehouse_io_guard;
      SELECT 'OK' AS c1 FROM warehouse_events e JOIN system_ai_cameras c ON c.camera_id=e.camera_id
        WHERE e.request_id=:c2 AND c.api_key=:c1 AND c.sync_id=:sync_id;
    `);
  }
  for (const name of ['warehouse-latest','warehouse-history','warehouse-event']) {
    macro(name+'-admin',db.prepare('SELECT source FROM system_macros WHERE name=?').get(name).source.replace(' AND c.enabled=1',''));
  }
  const cameraParam = { type: 'string', required: true, maxLength: 96, pattern: '^[A-Za-z0-9._-]+$' };
  const meta = { hideLink: true, publicApi: { stream: false, commandTarget: { type: 'ai-count', cameraParam: 'camera_id' },
    allowedCommands: ['warehouse-count'], macros: {
      'warehouse-cameras': {}, 'warehouse-latest': { params: { camera_id: cameraParam } },
      'warehouse-history': { params: { camera_id: cameraParam, offset: { type: 'number', min: 0, max: 1000000 } } },
      'warehouse-event': { params: { camera_id: cameraParam, request_id: { type: 'string', required: true, maxLength: 36 } } }
    } } };
  if (iot) { delete meta.publicApi.commandTarget; meta.publicApi.warehouseMode = 'iot'; }
  db.prepare('INSERT INTO system_pages(page_id,html,sync_id,title,meta) VALUES (?,?,?,?,?)').run('warehouse', fs.readFileSync(path.join(__dirname, 'warehouse_page.html'),'utf8'), '<<syncid>>', 'Kho AI', JSON.stringify(meta));
  db.prepare('INSERT INTO system_cmds(cmd_id,command_template,sync_id,params_schema) VALUES (?,?,?,?)').run('warehouse-count','ai-count','<<syncid>>',JSON.stringify({camera_id:cameraParam,request_id:{type:'string',required:true,maxLength:36,pattern:'^[A-Za-z0-9_-]{22,36}$'}}));
  db.prepare("UPDATE system_pages SET enabled=0 WHERE page_id='warehouse'").run();
  db.prepare("UPDATE system_cmds SET enabled=0 WHERE cmd_id='warehouse-count'").run();
  if(iot)require('./install-payment.cjs').installPayment(db);
  require('./camera-schedules.cjs').install(db);
  require('./camera-events.cjs').install(db);
  require('./history-management.cjs').install(db);
  if(iot)require('../retail-chain/warehouse-pilot.cjs').installWarehouse(db);
  if(db.pragma('integrity_check',{simple:true})!=='ok') throw new Error('Invalid sample database');
  require('../../shared/inbox-notifications.cjs').install(db);
  db.close();
}
if (require.main === module) build(process.argv[2],process.argv[3]);
module.exports = { build, cameraPageStatements, cameraStatements };
