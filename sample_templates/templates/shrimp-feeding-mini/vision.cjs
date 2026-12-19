// Installed as part of the template database. No camera or IO credentials in the sample.
'use strict';
const metrics=['leftover_level','shrimp_length_mm','disease_level'];
const binding='<<syncid>>';
function install(db,macro){
  db.exec(`
    CREATE TABLE system_pages(page_id TEXT PRIMARY KEY,html TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,enabled INTEGER DEFAULT 1,title TEXT,meta TEXT);
    CREATE TABLE system_cmds(cmd_id TEXT PRIMARY KEY,command_template TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,params_schema TEXT,enabled INTEGER DEFAULT 1,page_only INTEGER DEFAULT 1);
    CREATE TABLE system_service_macros(name TEXT PRIMARY KEY,service TEXT NOT NULL);
    CREATE TABLE system_ai_cameras(camera_id TEXT PRIMARY KEY,area_name TEXT NOT NULL,api_key TEXT NOT NULL,sync_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,revision INTEGER NOT NULL DEFAULT 1,product_map TEXT NOT NULL DEFAULT '[]',callback_macro TEXT NOT NULL DEFAULT '',device_backend TEXT NOT NULL DEFAULT '',capture_profile TEXT NOT NULL DEFAULT '');
    CREATE UNIQUE INDEX shrimp_camera_key ON system_ai_cameras(api_key) WHERE api_key<>'';
    CREATE TABLE system_backends(name TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at INTEGER NOT NULL);
    CREATE TABLE system_service_backend_queue(service TEXT NOT NULL,request_id TEXT NOT NULL,macro TEXT NOT NULL,backend TEXT NOT NULL,input TEXT NOT NULL,run_id TEXT,PRIMARY KEY(service,request_id,macro,backend));
    CREATE TABLE shrimp_sessions(
      tray INTEGER PRIMARY KEY,ready INTEGER NOT NULL,expires INTEGER NOT NULL,
      request TEXT UNIQUE, sent INTEGER DEFAULT 0,revision INTEGER NOT NULL,simulated INTEGER DEFAULT 0
    );
  `);
  macro('shrimp-sim-photo',`
    UPDATE shrimp_trays SET image=:image WHERE id=CAST(:tray AS INTEGER) AND sync_id=:sync_id AND device=:ioid
      AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND image='' AND :image LIKE 'data'||char(58)||'image/svg+xml;base64,%'
      AND EXISTS(SELECT 1 FROM shrimp_sessions WHERE tray=shrimp_trays.id AND simulated=1)`);
  // Keep the credentials in the camera table. Neither macro returns a key.
  const cameraRows=`SELECT camera_id,area_name,revision,enabled,CASE WHEN api_key<>'' THEN 1 ELSE 0 END AS has_key
    FROM system_ai_cameras WHERE sync_id=:sync_id AND device_backend='ket-qua-nha'
      AND camera_id='CAM01' ORDER BY camera_id`;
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
      AND target.sync_id=:sync_id AND target.device_backend='ket-qua-nha'
      AND json_type(:updates)='array' AND json_array_length(:updates) =1
      AND json_array_length(:updates)=(SELECT count(DISTINCT c.camera_id)
        FROM json_each(:updates) AS u JOIN system_ai_cameras AS c ON c.camera_id=json_extract(u.value,'$.camera')
        WHERE c.sync_id=:sync_id AND c.device_backend='ket-qua-nha'
          AND c.camera_id='CAM01'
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
  // One transaction saves history and claims only a new, usable, unedited result.
  macro('shrimp-record',`
    INSERT OR IGNORE INTO shrimp_trays(sync_id,device,pond,camera,capture,taken,seconds,image,status,raw)
        WITH items AS (
          SELECT json_extract(value,'$.code') code,json_extract(value,'$.quantity') qty,json_type(value,'$.quantity') kind,
            CASE WHEN json_type(value,'$.text')='text' THEN nullif(substr(trim(json_extract(value,'$.text')),1,240),'') END note
          FROM json_each(:reading,'$.items')
        ), m AS (
          SELECT count(*) n,
            CASE WHEN count(*) FILTER(WHERE code='leftover_level')=1 THEN max(qty) FILTER(WHERE code='leftover_level' AND kind='integer' AND qty BETWEEN 0 AND 3) END du,
            CASE WHEN count(*) FILTER(WHERE code='shrimp_length_mm')=1 THEN max(qty) FILTER(WHERE code='shrimp_length_mm' AND kind='integer' AND qty BETWEEN 1 AND 999) END mm,
            CASE WHEN count(*) FILTER(WHERE code='disease_level')=1 THEN max(qty) FILTER(WHERE code='disease_level' AND kind='integer' AND qty BETWEEN 0 AND 3) END benh,
            CASE WHEN count(*) FILTER(WHERE code='disease_level')=1 AND json_extract(:reading,'$.status')='succeeded'
              THEN max(note) FILTER(WHERE code='disease_level' AND kind='integer' AND qty BETWEEN 0 AND 3) END disease_text,
            unixepoch(json_extract(:reading,'$.captured_at')) shot
          FROM items
        )
        SELECT :sync_id,:ioid,1,:camera,:capture,coalesce(shot,CAST(:ready AS INTEGER)),CAST(:seconds AS INTEGER),
          coalesce(json_extract(:reading,'$.image_url'),''),
          CASE WHEN json_extract(:reading,'$.status') IN ('busy','failed','unknown') THEN 'lost'
          WHEN json_extract(:reading,'$.status')='succeeded' AND json_extract(:reading,'$.image_saved')=1
            AND (length(json_extract(:reading,'$.image_url'))>0 OR :sync_id='SIM_SYNC')
            AND (:sync_id='SIM_SYNC' OR json_type(:reading,'$.flash_requested')='true')
            AND n IN (2,3) AND du IS NOT NULL AND mm IS NOT NULL
            AND shot>=CAST(:ready AS INTEGER) AND shot<CAST(:ready AS INTEGER)+19 THEN 'ok' ELSE 'unclear' END,
          json_patch(json_object('leftover_level',du,'shrimp_length_mm',mm,'disease_level',benh),
                     json_object('disease_text',disease_text))
        FROM m WHERE :camera='CAM01' AND CAST(:ready AS INTEGER)>0 AND CAST(:seconds AS INTEGER) BETWEEN 0 AND 600;
    INSERT OR IGNORE INTO shrimp_sessions(tray,ready,expires,request,revision,simulated)
      SELECT last_insert_rowid(),CAST(:ready AS INTEGER),CAST(:ready AS INTEGER)+90,:capture,CAST(:revision AS INTEGER),:sync_id='SIM_SYNC' WHERE changes()=1;
    UPDATE shrimp_sessions SET sent=1
      WHERE changes()=1 AND request=:capture AND sent=0 AND expires>unixepoch()
        AND tray IN (SELECT t.id FROM shrimp_trays t JOIN system_ai_cameras c
          ON c.camera_id=t.camera AND c.sync_id=t.sync_id
          WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.status='ok' AND t.revision=0
            AND c.enabled=1 AND c.revision=CAST(:revision AS INTEGER) AND c.device_backend='ket-qua-nha'
            AND t.id=(SELECT id FROM shrimp_trays WHERE sync_id=t.sync_id AND device=t.device
              AND pond=1 ORDER BY taken DESC,id DESC LIMIT 1));
    SELECT json_extract(raw,'$.leftover_level') du,json_extract(raw,'$.shrimp_length_mm') mm,
           coalesce(json_extract(raw,'$.disease_level'),-1) benh
      FROM shrimp_trays WHERE id=(SELECT tray FROM shrimp_sessions WHERE request=:capture) AND changes()=1
  `);
  const def=(name,source,properties,permissions)=>{
    const definition={name,contractVersion:1,source,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false},
      outputSchema:{type:'object'},permissions:{macros:[],reports:[],devices:{},...permissions}};
    db.prepare('INSERT INTO system_backends VALUES(?,?,?)').run(name,JSON.stringify(definition),1);
  };
  const integer=(min,max)=>({type:'integer',min,max,required:true});
  const devices={io:{ioid:'self',commands:['nhan-nha']}};
  db.prepare("INSERT INTO system_cmds VALUES('nhan-nha',?,0,0,?,?,1,0)").run(
    'N6,<<du>>,<<mm>>,<<benh>>',binding,
    JSON.stringify({du:integer(0,3),mm:integer(1,999),benh:integer(-1,3)}));
  db.prepare(`INSERT INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,product_map,device_backend,capture_profile)
    VALUES('CAM01','Ao 01','',?,?,'ket-qua-nha','shrimp-tray')`).run(binding,JSON.stringify(metrics.map(code=>({code}))));
  const text={type:'string'};
  def('ket-qua-nha',`export default async function main(input,rosa){
    const [row]=await rosa.db.macro("shrimp-record",{
      capture:input.request_id,camera:input.camera_id,revision:input.camera_revision,
      seconds:Number(input.params.c5),ready:Number(input.params.c6),reading:JSON.stringify(input)
    });
    if(row?.du==null || row.mm==null || row.benh==null)return {sent:false};
    const {du,mm,benh}=row;
    const delivery=await rosa.iot.command("io","nhan-nha",{du,mm,benh});
    return {sent:delivery.accepted===true};
  }`,{
    request_id:{type:'string',minLength:36,maxLength:36},camera_id:{const:'CAM01'},camera_revision:{type:'integer'},
    requested_at:{type:'integer'},status:text,items:{type:'array'},captured_at:text,image_url:text,
    image_saved:{type:'boolean'},flash_requested:{type:'boolean'},error:text,
    params:{type:'object',required:['c5','c6'],properties:{c5:{},c6:{}},additionalProperties:false}
  },{services:{'ai-count':['device-result']},macros:['shrimp-record'],devices});
}
module.exports={install};
