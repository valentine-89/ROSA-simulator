// Installed as part of the template database. No camera or IO credentials in the sample.
'use strict';
const metrics=['leftover_level','shrimp_length_mm','disease_level'];
const binding='<<syncid>>';
function install(db,macro){
  db.exec(`
    CREATE TABLE system_pages(page_id TEXT PRIMARY KEY,html TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,enabled INTEGER DEFAULT 1,title TEXT,meta TEXT);
    CREATE TABLE system_cmds(cmd_id TEXT PRIMARY KEY,command_template TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,params_schema TEXT,enabled INTEGER DEFAULT 1,page_only INTEGER DEFAULT 1);
    CREATE TABLE system_service_macros(name TEXT PRIMARY KEY,service TEXT NOT NULL);
    CREATE TABLE system_ai_cameras(camera_id TEXT PRIMARY KEY,area_name TEXT NOT NULL,api_key TEXT NOT NULL,sync_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,revision INTEGER NOT NULL DEFAULT 1,product_map TEXT NOT NULL DEFAULT '[]',callback_macro TEXT NOT NULL DEFAULT '');
    CREATE UNIQUE INDEX shrimp_camera_key ON system_ai_cameras(api_key) WHERE api_key<>'';
    CREATE TABLE system_backends(name TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE system_service_backend_queue(service TEXT NOT NULL,request_id TEXT NOT NULL,macro TEXT NOT NULL,backend TEXT NOT NULL,input TEXT NOT NULL,run_id TEXT,PRIMARY KEY(service,request_id,macro,backend));
    CREATE TABLE shrimp_sessions(
      tray INTEGER PRIMARY KEY,ready INTEGER NOT NULL,expires INTEGER NOT NULL,
      request TEXT UNIQUE, sent INTEGER DEFAULT 0,revision INTEGER NOT NULL,simulated INTEGER DEFAULT 0
    );
    INSERT INTO system_service_macros VALUES ('shrimp-ai-result','ai-count');
  `);
  macro('shrimp-sim-photo',`
    UPDATE shrimp_trays SET image=:image WHERE id=CAST(:tray AS INTEGER) AND sync_id=:sync_id AND device=:ioid
      AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND image='' AND :image LIKE 'data'||char(58)||'image/svg+xml;base64,%'
      AND EXISTS(SELECT 1 FROM shrimp_sessions WHERE tray=shrimp_trays.id AND simulated=1)`);
  // Keep the credentials in the camera table. Neither macro returns a key.
  const cameraRows=`SELECT camera_id,area_name,revision,enabled,CASE WHEN api_key<>'' THEN 1 ELSE 0 END AS has_key
    FROM system_ai_cameras WHERE sync_id=:sync_id AND callback_macro='shrimp-ai-result'
      AND camera_id IN ('CAM01','CAM02','CAM03','CAM04') ORDER BY camera_id`;
  macro('shrimp-cameras',cameraRows);
  // One batch, guarded by every expected revision. Never partly apply a stale edit.
  macro('shrimp-camera-save',`
    UPDATE system_ai_cameras AS target
    SET api_key=coalesce(nullif(trim(json_extract(item.value,'$.key')),''),api_key),
        enabled=coalesce(json_extract(item.value,'$.enabled'),enabled),
        area_name=coalesce(nullif(trim(json_extract(item.value,'$.area')),''),area_name),
        revision=revision+(api_key<>coalesce(nullif(trim(json_extract(item.value,'$.key')),''),api_key)
          OR enabled<>coalesce(json_extract(item.value,'$.enabled'),enabled))
    FROM json_each(:updates) AS item
    WHERE target.camera_id=json_extract(item.value,'$.camera')
      AND target.sync_id=:sync_id AND target.callback_macro='shrimp-ai-result'
      AND json_type(:updates)='array' AND json_array_length(:updates) BETWEEN 1 AND 4
      AND json_array_length(:updates)=(SELECT count(DISTINCT c.camera_id)
        FROM json_each(:updates) AS u JOIN system_ai_cameras AS c ON c.camera_id=json_extract(u.value,'$.camera')
        WHERE c.sync_id=:sync_id AND c.callback_macro='shrimp-ai-result'
          AND c.camera_id IN ('CAM01','CAM02','CAM03','CAM04')
          AND json_type(u.value,'$.revision')='integer' AND c.revision=json_extract(u.value,'$.revision')
          AND (json_type(u.value,'$.enabled') IS NULL OR json_extract(u.value,'$.enabled') IN (0,1))
          AND (json_type(u.value,'$.area') IS NULL OR length(trim(json_extract(u.value,'$.area'))) BETWEEN 1 AND 120)
          AND json_type(u.value,'$.key')='text' AND length(trim(json_extract(u.value,'$.key')))<=512
          AND (length(trim(json_extract(u.value,'$.key')))>0 OR json_type(u.value,'$.enabled')='integer')
          AND instr(json_extract(u.value,'$.key'),char(0))=0 AND instr(json_extract(u.value,'$.key'),char(10))=0
          AND instr(json_extract(u.value,'$.key'),char(13))=0
          AND NOT EXISTS(SELECT 1 FROM system_ai_cameras other
            WHERE other.api_key<>'' AND other.api_key=trim(json_extract(u.value,'$.key')) AND other.camera_id<>c.camera_id))
      AND json_array_length(:updates)=(SELECT count(DISTINCT nullif(trim(json_extract(value,'$.key')),''))
        +sum(trim(json_extract(value,'$.key'))='') FROM json_each(:updates));
    SELECT changes() saved,status.* FROM (${cameraRows}) status ORDER BY camera_id`);
  // One fresh trigger per pond. Protect history against duplicate delivery or a busy camera.
  macro('shrimp-open',`
    INSERT OR IGNORE INTO shrimp_trays(sync_id,device,pond,camera,capture,taken,seconds,status,raw)
    SELECT :sync_id,:ioid,CAST(:pond AS INTEGER),c.camera_id,'ready-'||:ready,CAST(:ready AS INTEGER),CAST(:seconds AS INTEGER),'waiting','{}'
    FROM system_ai_cameras c WHERE c.camera_id=:camera AND c.sync_id=:sync_id AND c.enabled=1
      AND CAST(:ready AS INTEGER) BETWEEN unixepoch()-1 AND unixepoch()+1
      AND CAST(:seconds AS INTEGER) BETWEEN 1 AND 600
      AND NOT EXISTS(SELECT 1 FROM shrimp_sessions s JOIN shrimp_trays t ON t.id=s.tray
        WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.pond=CAST(:pond AS INTEGER) AND s.ready>=unixepoch()-25);
    INSERT INTO shrimp_sessions(tray,ready,expires,revision)
    SELECT last_insert_rowid(),CAST(:ready AS INTEGER),CAST(:ready AS INTEGER)+90,revision
    FROM system_ai_cameras WHERE changes()=1 AND camera_id=:camera AND sync_id=:sync_id;
    SELECT tray FROM shrimp_sessions WHERE tray=last_insert_rowid() AND changes()=1`);
  macro('shrimp-bind',`
    UPDATE shrimp_sessions SET request=NULLIF(:capture,'')
      WHERE tray=CAST(:tray AS INTEGER) AND request IS NULL
      AND EXISTS(SELECT 1 FROM shrimp_trays WHERE id=shrimp_sessions.tray AND sync_id=:sync_id AND device=:ioid);
    UPDATE shrimp_trays SET status='lost' WHERE id=CAST(:tray AS INTEGER) AND sync_id=:sync_id AND device=:ioid
      AND :capture='' AND status='waiting'`);
  macro('shrimp-ai-result',`
    UPDATE shrimp_sessions SET request=:request_id,simulated=1
    WHERE request IS NULL AND CAST(json_extract(:result,'$.simulated') AS INTEGER)=1
      AND tray IN (SELECT id FROM shrimp_trays WHERE sync_id=:sync_id AND device=:ioid AND camera=:camera_id
        AND :actor='backend'||char(58)||'nha-0'||pond AND status='waiting' ORDER BY id DESC LIMIT 1)
      AND ready BETWEEN unixepoch()-4 AND unixepoch()+1;
    UPDATE shrimp_trays SET
      (status,raw,image,taken,capture)=(
        WITH items AS (
          SELECT json_extract(value,'$.code') code,json_extract(value,'$.quantity') qty,json_type(value,'$.quantity') kind
          FROM json_each(:result,'$.items')
        ), m AS (
          SELECT count(*) n,
            CASE WHEN count(*) FILTER(WHERE code='leftover_level')=1 THEN max(qty) FILTER(WHERE code='leftover_level' AND kind='integer' AND qty BETWEEN 0 AND 3) END du,
            CASE WHEN count(*) FILTER(WHERE code='shrimp_length_mm')=1 THEN max(qty) FILTER(WHERE code='shrimp_length_mm' AND kind='integer' AND qty BETWEEN 1 AND 999) END mm,
            CASE WHEN count(*) FILTER(WHERE code='disease_level')=1 THEN max(qty) FILTER(WHERE code='disease_level' AND kind='integer' AND qty BETWEEN 0 AND 3) END benh,
            unixepoch(json_extract(:result,'$.captured_at')) shot
          FROM items
        )
        SELECT CASE WHEN json_extract(:result,'$.status') IN ('busy','failed','unknown') THEN 'lost'
          WHEN json_extract(:result,'$.status')='succeeded' AND json_extract(:result,'$.image_saved')=1
            AND (length(json_extract(:result,'$.image_url'))>0 OR s.simulated=1)
            AND (s.simulated=1 OR json_type(:result,'$.flash_requested')='true')
            AND n=3 AND du IS NOT NULL AND mm IS NOT NULL AND benh IS NOT NULL
            AND shot>=s.ready AND shot<s.ready+19 THEN 'ok' ELSE 'unclear' END,
          json_object('leftover_level',du,'shrimp_length_mm',mm,'disease_level',benh),
          coalesce(json_extract(:result,'$.image_url'),''),coalesce(shot,s.ready),:request_id
        FROM m JOIN shrimp_sessions s ON s.tray=shrimp_trays.id
      )
    WHERE sync_id=:sync_id AND device=:ioid AND camera=:camera_id AND :actor='backend'||char(58)||'nha-0'||pond
      AND status='waiting' AND id=(SELECT tray FROM shrimp_sessions WHERE request=:request_id);
    INSERT OR IGNORE INTO system_service_backend_queue(service,request_id,macro,backend,input)
    SELECT 'ai-count',:request_id,'shrimp-ai-result','gui-nha',json_object('capture',:request_id)
    FROM shrimp_trays t JOIN shrimp_sessions s ON t.id=s.tray
      JOIN system_ai_cameras c ON c.camera_id=t.camera AND c.sync_id=t.sync_id
    WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.camera=:camera_id AND t.capture=:request_id
      AND t.status='ok' AND t.revision=0 AND c.enabled=1 AND c.revision=CAST(:camera_revision AS INTEGER)
      AND s.revision=c.revision AND s.expires>unixepoch() AND s.sent=0 AND s.simulated=0
      AND t.id=(SELECT max(id) FROM shrimp_trays WHERE sync_id=t.sync_id AND device=t.device AND pond=t.pond)`);
  // Claim once before attempting a command, never replay an uncertain POST.
  macro('shrimp-claim',`
    UPDATE shrimp_sessions SET sent=1 WHERE request=:capture AND sent=0 AND expires>unixepoch()
      AND tray IN (SELECT t.id FROM shrimp_trays t JOIN system_ai_cameras c ON c.camera_id=t.camera AND c.sync_id=t.sync_id
        WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.status='ok' AND t.capture=:capture AND t.revision=0
          AND c.enabled=1 AND c.revision=shrimp_sessions.revision
          AND t.id=(SELECT max(id) FROM shrimp_trays WHERE sync_id=t.sync_id AND device=t.device AND pond=t.pond));
    SELECT pond,json_extract(raw,'$.leftover_level') du,json_extract(raw,'$.shrimp_length_mm') mm,json_extract(raw,'$.disease_level') benh
      FROM shrimp_trays WHERE id=(SELECT tray FROM shrimp_sessions WHERE request=:capture) AND changes()=1`);
  const def=(name,source,properties,permissions)=>{
    const definition={name,contractVersion:1,source,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},
      outputSchema:{type:'object'},permissions:{macros:[],reports:[],devices:{},...permissions}};
    db.prepare('INSERT INTO system_backends VALUES(?,?,?)').run(name,JSON.stringify(definition),1);
  };
  const integer=(min,max)=>({type:'integer',min,max,required:true});
  const ids=[1,2,3,4],command=i=>'nhan-nha-'+i;
  const devices={io:{ioid:'self',commands:ids.map(command)}};
  const send=`const [row]=await rosa.db.macro("shrimp-claim",{capture});
    if(!row?.pond)return {sent:false};
    const {pond,du,mm,benh}=row;
    const delivery=await rosa.iot.command("io","nhan-nha-"+pond,{du,mm,benh});
    return {sent:delivery.accepted===true};`;
  def('gui-nha',`export default async function main(input,rosa){
    const capture=input.capture;
    ${send}
  }`,{capture:{type:'string',minLength:36,maxLength:36}},{services:{'ai-count':['shrimp-ai-result']},macros:['shrimp-claim'],devices});
  for(const i of ids){
    const cam='CAM0'+i, name='nha-0'+i, cmd='chup-0'+i;
    const api={context:{camera_id:cam},commandTarget:{type:'ai-count',cameraParam:'camera_id',callbackMacro:'shrimp-ai-result',queueSeconds:2},
      allowedCommands:[cmd],backendCommands:{[cmd]:[name]}};
    const meta={hideLink:true,publicApi:api};
    db.prepare("INSERT INTO system_pages VALUES(?,?,0,1,?,1,?,?)").run(name,'<html lang="vi"><title>Nhá</title></html>',binding,'Nhá '+i,JSON.stringify(meta));
    db.prepare("INSERT INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,product_map,callback_macro) VALUES(?,?,'',?,?,?)")
      .run(cam,'Ao 0'+i,binding,JSON.stringify(metrics.map(code=>({code}))),"shrimp-ai-result");
    const params={camera_id:{type:'string',required:true,enum:[cam]},request_id:{type:'string',required:true,maxLength:36,pattern:'^[0-9a-fA-F-]{36}$'}};
    db.prepare("INSERT INTO system_cmds VALUES(?,'ai-count',0,1,?,?,1,1)").run(cmd,binding,JSON.stringify(params));
    db.prepare("INSERT INTO system_cmds VALUES(?,?,0,0,?,?,1,0)").run(command(i),'N'+(71+i)+',<<du>>,<<mm>>,<<benh>>',binding,
      JSON.stringify({du:integer(0,3),mm:integer(1,999),benh:integer(0,3)}));
    def(name,`export default async function main(input,rosa){
      const [session]=await rosa.db.macro("shrimp-open",{pond:${i},camera:"${cam}",ready:input.c1,seconds:input.c2});
      if(!session?.tray)return {accepted:false};
      let job;
      try{job=await rosa.page.command("${name}","${cmd}",{camera_id:"${cam}"});}
      catch(e){await rosa.db.macro("shrimp-bind",{tray:session.tray,capture:""});throw e;}
      const capture=job.already_running?"":job.request_id||"";
      await rosa.db.macro("shrimp-bind",{tray:session.tray,capture});
      if(!job.simulated||!capture)return {accepted:!!capture};
      // Only Simulator calls the callback synchronously and lacks the service dispatcher.
      ${send}
    }`,{c1:{type:'integer',minimum:1},c2:{type:'integer',minimum:1,maximum:600}},
      {macros:['shrimp-open','shrimp-bind','shrimp-claim'],pages:{[name]:[cmd]},devices:{io:{ioid:'self',commands:[command(i)]}}});
  }
}
module.exports={install};
