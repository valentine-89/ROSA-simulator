'use strict';
// Add door settings without replacing the warehouse's settlement/credit macros.
const fs = require('node:fs');
const path = require('node:path');
const marker = '-- warehouse-door-v1';
const guard = condition => `DROP TABLE IF EXISTS temp._door_guard;CREATE TEMP TABLE _door_guard(ok INTEGER CHECK(ok=1));INSERT INTO _door_guard SELECT CASE WHEN ${condition} THEN 1 ELSE 0 END;DROP TABLE _door_guard;`;
const put = (db,name,source) => db.prepare('INSERT INTO system_macros(name,source,enabled) VALUES(?,?,1) ON CONFLICT(name) DO UPDATE SET source=excluded.source,enabled=1').run(name,source);
function install(db) {
  const config = db.prepare("SELECT source FROM system_macros WHERE name='retail-pilot-config'").get()?.source;
  const configure = db.prepare("SELECT source FROM system_macros WHERE name='retail-pilot-configure'").get()?.source;
  if (!config || !configure) throw Error('WAREHOUSE_PILOT_SCHEMA_REQUIRED');
  db.exec(`CREATE TABLE IF NOT EXISTS warehouse_door_settings (
    camera_id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0,
    normal_html TEXT NOT NULL, normal_allowed TEXT NOT NULL, normal_backends TEXT NOT NULL,
    normal_command_enabled INTEGER NOT NULL);`);
  const html=fs.readFileSync(path.join(__dirname,'warehouse-door-page.html'),'utf8');
  db.prepare("INSERT INTO system_pages(page_id,html,sync_id,enabled,title,meta) VALUES('warehouse-door-base',?,'<<syncid>>',0,'Cửa kho','{\"closeDelayMs\":5000,\"closeFallbackToLanding\":true}') ON CONFLICT(page_id) DO UPDATE SET html=excluded.html,meta=json_set(meta,'$.closeDelayMs',5000,'$.closeFallbackToLanding',json('true'))").run(html);
  const tail=`
 ${marker}
 INSERT INTO warehouse_door_settings(camera_id,normal_html,normal_allowed,normal_backends,normal_command_enabled)
 SELECT NEW.camera_id,p.html,COALESCE(json_extract(p.meta,'$.publicApi.allowedCommands'),'[]'),COALESCE(json_extract(p.meta,'$.publicApi.backends'),'[]'),COALESCE(c.enabled,0)
 FROM system_pages p LEFT JOIN system_cmds c ON c.cmd_id='warehouse-count-'||NEW.camera_id WHERE p.page_id='warehouse-'||NEW.camera_id
 ON CONFLICT(camera_id) DO NOTHING;
 UPDATE warehouse_door_settings SET revision=revision+1 WHERE camera_id=NEW.camera_id;
 UPDATE system_pages SET html=(SELECT html FROM system_pages WHERE page_id='warehouse-door-base'),require_phone=1,enabled=NEW.enabled,
 meta=json_object('hideLink',json('true'),'closeDelayMs',5000,'closeFallbackToLanding',json('true'),'retailDoor',json_object('backend',NEW.backend_name,'cameraId',NEW.camera_id),
 'publicApi',json_object('backends',json_array(NEW.backend_name),'allowedCommands',json('[]')))
 WHERE page_id='retail-pilot-'||NEW.camera_id;
 UPDATE system_pages SET enabled=NEW.enabled,require_phone=1,html=(SELECT html FROM system_pages WHERE page_id='warehouse-door-base'),
 meta=json_object('hideLink',json('true'),'publicApi',json_object('allowedCommands',json_array(NEW.control_command_id),
 'backendOnlyCommands',json_array(NEW.control_command_id),'backendCommands',json_object(NEW.control_command_id,json_array(NEW.backend_name))))
 WHERE page_id=NEW.control_page_id;
 UPDATE system_pages SET enabled=NEW.enabled,require_phone=1,html=(SELECT html FROM system_pages WHERE page_id='warehouse-door-base'),
 meta=json_object('hideLink',json('true'),'closeDelayMs',5000,'closeFallbackToLanding',json('true'),'retailDoor',json_object('backend',NEW.backend_name,'cameraId',NEW.camera_id,'operation','close'),
 'publicApi',json_object('backends',json_array(NEW.backend_name),'allowedCommands',json_array(NEW.count_command_id),
 'backendOnlyCommands',json_array(NEW.count_command_id),'backendCommands',json_object(NEW.count_command_id,json_array(NEW.backend_name)),
 'commandTarget',json_object('type','ai-count','cameraParam','camera_id','callbackMacro','retail-pilot-ai-result')))
 WHERE page_id=NEW.count_page_id;
 UPDATE system_cmds SET enabled=NEW.enabled,page_only=1 WHERE cmd_id IN(NEW.control_command_id,NEW.count_command_id);
 UPDATE system_pages SET html=CASE WHEN NEW.enabled=1 THEN (SELECT html FROM system_pages WHERE page_id='warehouse-door-base') ELSE (SELECT normal_html FROM warehouse_door_settings WHERE camera_id=NEW.camera_id) END,
 meta=CASE WHEN NEW.enabled=1 THEN json_set(meta,'$.closeDelayMs',5000,'$.closeFallbackToLanding',json('true'),'$.retailDoor',json_object('backend',NEW.backend_name,'cameraId',NEW.camera_id,'operation','open'),
 '$.publicApi.backends',json_array(NEW.backend_name),'$.publicApi.allowedCommands',json('[]'))
 ELSE json_remove(json_set(meta,'$.publicApi.backends',json((SELECT normal_backends FROM warehouse_door_settings WHERE camera_id=NEW.camera_id)),
 '$.publicApi.allowedCommands',json((SELECT normal_allowed FROM warehouse_door_settings WHERE camera_id=NEW.camera_id))),'$.retailDoor') END
 WHERE page_id='warehouse-'||NEW.camera_id;
 UPDATE system_cmds SET enabled=CASE WHEN NEW.enabled=1 THEN 0 ELSE (SELECT normal_command_enabled FROM warehouse_door_settings WHERE camera_id=NEW.camera_id) END
 WHERE cmd_id='warehouse-count-'||NEW.camera_id;
`;
  for (const name of ['retail_pilot_pages_insert','retail_pilot_pages_update']) {
    let sql=db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name=?").get(name)?.sql;
    if(!sql)throw Error('WAREHOUSE_PAGE_TRIGGER_REQUIRED');
    if(sql.includes(marker))sql=sql.slice(0,sql.indexOf(marker));
    else sql=sql.replace(/END\s*;?\s*$/i,'');
    db.exec(`DROP TRIGGER ${name};${sql}\n${tail}\nEND;`);
  }
  // Capture the ordinary inventory page before any custom trigger changes it.
  db.exec(`INSERT INTO warehouse_door_settings(camera_id,normal_html,normal_allowed,normal_backends,normal_command_enabled)
    SELECT c.camera_id,p.html,COALESCE(json_extract(p.meta,'$.publicApi.allowedCommands'),'[]'),COALESCE(json_extract(p.meta,'$.publicApi.backends'),'[]'),COALESCE(cmd.enabled,0)
    FROM retail_pilot_config c JOIN system_pages p ON p.page_id='warehouse-'||c.camera_id
    LEFT JOIN system_cmds cmd ON cmd.cmd_id='warehouse-count-'||c.camera_id WHERE c.enabled=0
    ON CONFLICT(camera_id) DO NOTHING;`);
  put(db,'warehouse-door-settings',`WITH settings AS (${config.trim().replace(/;\s*$/,'')})
    SELECT s.*,COALESCE(d.revision,0) revision,1 door_settings_version,
    'retail-pilot-'||s.camera_id open_page_id,s.count_page_id close_page_id,
    (SELECT command_template FROM system_cmds WHERE cmd_id=s.control_command_id) unlock_command,
    (SELECT count(*) FROM retail_pilot_sessions x WHERE x.camera_id=s.camera_id AND (x.state IN('opening','open','closing') OR (x.state='review' AND x.review_resolved=0))) active_sessions,
    (SELECT enabled FROM system_pages WHERE page_id=s.count_page_id) close_page_enabled
    FROM settings s LEFT JOIN warehouse_door_settings d USING(camera_id);`);
  put(db,'warehouse-door-configure',`${guard("COALESCE((SELECT revision FROM warehouse_door_settings WHERE camera_id=:camera_id),0)=CAST(:expected_revision AS INTEGER)")}
    ${configure}
    SELECT camera_id,revision FROM warehouse_door_settings WHERE camera_id=:camera_id;`);
  const cameraSave=db.prepare("SELECT source FROM system_macros WHERE name='warehouse-camera-save'").get()?.source;
  if(cameraSave && !cameraSave.includes('-- warehouse-door-camera-guard')) put(db,'warehouse-camera-save',`-- warehouse-door-camera-guard\n${guard("NOT EXISTS(SELECT 1 FROM retail_pilot_config WHERE camera_id=:camera_id AND enabled=1) AND NOT EXISTS(SELECT 1 FROM retail_pilot_sessions WHERE camera_id=:camera_id AND (state IN('opening','open','closing') OR (state='review' AND review_resolved=0)))")}\n${cameraSave}`);
}
module.exports={install};
