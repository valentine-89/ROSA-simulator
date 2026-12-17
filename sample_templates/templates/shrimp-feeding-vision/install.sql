CREATE TABLE IF NOT EXISTS system_macros(name TEXT PRIMARY KEY, comment TEXT NOT NULL DEFAULT '',source TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS shrimp_trays(
    id INTEGER PRIMARY KEY, sync_id TEXT NOT NULL, device TEXT NOT NULL, pond INTEGER NOT NULL CHECK(pond BETWEEN 1 AND 4),
    camera TEXT NOT NULL, capture TEXT NOT NULL, taken INTEGER NOT NULL CHECK(taken>0), seconds INTEGER CHECK(seconds>=0),
    image TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK(status IN ('waiting','lost','offline','unclear','ok')),
    raw TEXT NOT NULL CHECK(json_valid(raw)), patch TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 0,
    UNIQUE(sync_id,device,pond,camera,capture)
  );
CREATE TABLE IF NOT EXISTS shrimp_edits(
    tray INTEGER NOT NULL, revision INTEGER NOT NULL, ts INTEGER NOT NULL, operator TEXT NOT NULL, reason TEXT NOT NULL,
    before_json TEXT NOT NULL, after_json TEXT NOT NULL, PRIMARY KEY(tray,revision)
  );
CREATE TABLE IF NOT EXISTS system_pages(page_id TEXT PRIMARY KEY,html TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,enabled INTEGER DEFAULT 1,title TEXT,meta TEXT);
CREATE TABLE IF NOT EXISTS system_cmds(cmd_id TEXT PRIMARY KEY,command_template TEXT NOT NULL,require_email INTEGER DEFAULT 0,require_phone INTEGER DEFAULT 1,sync_id TEXT NOT NULL,params_schema TEXT,enabled INTEGER DEFAULT 1,page_only INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS system_service_macros(name TEXT PRIMARY KEY,service TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS system_ai_cameras(camera_id TEXT PRIMARY KEY,area_name TEXT NOT NULL,api_key TEXT NOT NULL,sync_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,revision INTEGER NOT NULL DEFAULT 1,product_map TEXT NOT NULL DEFAULT '[]',callback_macro TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS system_backends(name TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS system_service_backend_queue(service TEXT NOT NULL,request_id TEXT NOT NULL,macro TEXT NOT NULL,backend TEXT NOT NULL,input TEXT NOT NULL,run_id TEXT,PRIMARY KEY(service,request_id,macro,backend));
CREATE TABLE IF NOT EXISTS shrimp_sessions(
      tray INTEGER PRIMARY KEY,ready INTEGER NOT NULL,expires INTEGER NOT NULL,
      request TEXT UNIQUE, sent INTEGER DEFAULT 0,revision INTEGER NOT NULL,simulated INTEGER DEFAULT 0
    );
CREATE INDEX IF NOT EXISTS shrimp_taken ON shrimp_trays(sync_id,device,pond,camera,taken DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS shrimp_camera_key ON system_ai_cameras(api_key) WHERE api_key<>'';
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-ai-result','','
    UPDATE shrimp_sessions SET request=:request_id,simulated=1
    WHERE request IS NULL AND CAST(json_extract(:result,''$.simulated'') AS INTEGER)=1
      AND tray IN (SELECT id FROM shrimp_trays WHERE sync_id=:sync_id AND device=:ioid AND camera=:camera_id
        AND :actor=''backend''||char(58)||''nha-0''||pond AND status=''waiting'' ORDER BY id DESC LIMIT 1)
      AND ready BETWEEN unixepoch()-4 AND unixepoch()+1;
    UPDATE shrimp_trays SET
      (status,raw,image,taken,capture)=(
        WITH items AS (
          SELECT json_extract(value,''$.code'') code,json_extract(value,''$.quantity'') qty,json_type(value,''$.quantity'') kind
          FROM json_each(:result,''$.items'')
        ), m AS (
          SELECT count(*) n,
            CASE WHEN count(*) FILTER(WHERE code=''leftover_level'')=1 THEN max(qty) FILTER(WHERE code=''leftover_level'' AND kind=''integer'' AND qty BETWEEN 0 AND 3) END du,
            CASE WHEN count(*) FILTER(WHERE code=''shrimp_length_mm'')=1 THEN max(qty) FILTER(WHERE code=''shrimp_length_mm'' AND kind=''integer'' AND qty BETWEEN 1 AND 999) END mm,
            CASE WHEN count(*) FILTER(WHERE code=''disease_level'')=1 THEN max(qty) FILTER(WHERE code=''disease_level'' AND kind=''integer'' AND qty BETWEEN 0 AND 3) END benh,
            unixepoch(json_extract(:result,''$.captured_at'')) shot
          FROM items
        )
        SELECT CASE WHEN json_extract(:result,''$.status'') IN (''busy'',''failed'',''unknown'') THEN ''lost''
          WHEN json_extract(:result,''$.status'')=''succeeded'' AND json_extract(:result,''$.image_saved'')=1
            AND (length(json_extract(:result,''$.image_url''))>0 OR s.simulated=1)
            AND (s.simulated=1 OR json_type(:result,''$.flash_requested'')=''true'')
            AND n=3 AND du IS NOT NULL AND mm IS NOT NULL AND benh IS NOT NULL
            AND shot>=s.ready AND shot<s.ready+19 THEN ''ok'' ELSE ''unclear'' END,
          json_object(''leftover_level'',du,''shrimp_length_mm'',mm,''disease_level'',benh),
          coalesce(json_extract(:result,''$.image_url''),''''),coalesce(shot,s.ready),:request_id
        FROM m JOIN shrimp_sessions s ON s.tray=shrimp_trays.id
      )
    WHERE sync_id=:sync_id AND device=:ioid AND camera=:camera_id AND :actor=''backend''||char(58)||''nha-0''||pond
      AND status=''waiting'' AND id=(SELECT tray FROM shrimp_sessions WHERE request=:request_id);
    INSERT OR IGNORE INTO system_service_backend_queue(service,request_id,macro,backend,input)
    SELECT ''ai-count'',:request_id,''shrimp-ai-result'',''gui-nha'',json_object(''capture'',:request_id)
    FROM shrimp_trays t JOIN shrimp_sessions s ON t.id=s.tray
      JOIN system_ai_cameras c ON c.camera_id=t.camera AND c.sync_id=t.sync_id
    WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.camera=:camera_id AND t.capture=:request_id
      AND t.status=''ok'' AND t.revision=0 AND c.enabled=1 AND c.revision=CAST(:camera_revision AS INTEGER)
      AND s.revision=c.revision AND s.expires>unixepoch() AND s.sent=0 AND s.simulated=0
      AND t.id=(SELECT max(id) FROM shrimp_trays WHERE sync_id=t.sync_id AND device=t.device AND pond=t.pond)',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-bind','','
    UPDATE shrimp_sessions SET request=NULLIF(:capture,'''')
      WHERE tray=CAST(:tray AS INTEGER) AND request IS NULL
      AND EXISTS(SELECT 1 FROM shrimp_trays WHERE id=shrimp_sessions.tray AND sync_id=:sync_id AND device=:ioid);
    UPDATE shrimp_trays SET status=''lost'' WHERE id=CAST(:tray AS INTEGER) AND sync_id=:sync_id AND device=:ioid
      AND :capture='''' AND status=''waiting''',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-camera-save','','
    UPDATE system_ai_cameras AS target
    SET api_key=coalesce(nullif(trim(json_extract(item.value,''$.key'')),''''),api_key),
        enabled=coalesce(json_extract(item.value,''$.enabled''),enabled),
        area_name=coalesce(nullif(trim(json_extract(item.value,''$.area'')),''''),area_name),
        revision=revision+(api_key<>coalesce(nullif(trim(json_extract(item.value,''$.key'')),''''),api_key)
          OR enabled<>coalesce(json_extract(item.value,''$.enabled''),enabled))
    FROM json_each(:updates) AS item
    WHERE target.camera_id=json_extract(item.value,''$.camera'')
      AND target.sync_id=:sync_id AND target.callback_macro=''shrimp-ai-result''
      AND json_type(:updates)=''array'' AND json_array_length(:updates) BETWEEN 1 AND 4
      AND json_array_length(:updates)=(SELECT count(DISTINCT c.camera_id)
        FROM json_each(:updates) AS u JOIN system_ai_cameras AS c ON c.camera_id=json_extract(u.value,''$.camera'')
        WHERE c.sync_id=:sync_id AND c.callback_macro=''shrimp-ai-result''
          AND c.camera_id IN (''CAM01'',''CAM02'',''CAM03'',''CAM04'')
          AND json_type(u.value,''$.revision'')=''integer'' AND c.revision=json_extract(u.value,''$.revision'')
          AND (json_type(u.value,''$.enabled'') IS NULL OR json_extract(u.value,''$.enabled'') IN (0,1))
          AND (json_type(u.value,''$.area'') IS NULL OR length(trim(json_extract(u.value,''$.area''))) BETWEEN 1 AND 120)
          AND json_type(u.value,''$.key'')=''text'' AND length(trim(json_extract(u.value,''$.key'')))<=512
          AND (length(trim(json_extract(u.value,''$.key'')))>0 OR json_type(u.value,''$.enabled'')=''integer'')
          AND instr(json_extract(u.value,''$.key''),char(0))=0 AND instr(json_extract(u.value,''$.key''),char(10))=0
          AND instr(json_extract(u.value,''$.key''),char(13))=0
          AND NOT EXISTS(SELECT 1 FROM system_ai_cameras other
            WHERE other.api_key<>'''' AND other.api_key=trim(json_extract(u.value,''$.key'')) AND other.camera_id<>c.camera_id))
      AND json_array_length(:updates)=(SELECT count(DISTINCT nullif(trim(json_extract(value,''$.key'')),''''))
        +sum(trim(json_extract(value,''$.key''))='''') FROM json_each(:updates));
    SELECT changes() saved,status.* FROM (SELECT camera_id,area_name,revision,enabled,CASE WHEN api_key<>'''' THEN 1 ELSE 0 END AS has_key
    FROM system_ai_cameras WHERE sync_id=:sync_id AND callback_macro=''shrimp-ai-result''
      AND camera_id IN (''CAM01'',''CAM02'',''CAM03'',''CAM04'') ORDER BY camera_id) status ORDER BY camera_id',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-cameras','','SELECT camera_id,area_name,revision,enabled,CASE WHEN api_key<>'''' THEN 1 ELSE 0 END AS has_key
    FROM system_ai_cameras WHERE sync_id=:sync_id AND callback_macro=''shrimp-ai-result''
      AND camera_id IN (''CAM01'',''CAM02'',''CAM03'',''CAM04'') ORDER BY camera_id',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-claim','','
    UPDATE shrimp_sessions SET sent=1 WHERE request=:capture AND sent=0 AND expires>unixepoch()
      AND tray IN (SELECT t.id FROM shrimp_trays t JOIN system_ai_cameras c ON c.camera_id=t.camera AND c.sync_id=t.sync_id
        WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.status=''ok'' AND t.capture=:capture AND t.revision=0
          AND c.enabled=1 AND c.revision=shrimp_sessions.revision
          AND t.id=(SELECT max(id) FROM shrimp_trays WHERE sync_id=t.sync_id AND device=t.device AND pond=t.pond));
    SELECT pond,json_extract(raw,''$.leftover_level'') du,json_extract(raw,''$.shrimp_length_mm'') mm,json_extract(raw,''$.disease_level'') benh
      FROM shrimp_trays WHERE id=(SELECT tray FROM shrimp_sessions WHERE request=:capture) AND changes()=1',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-correct','','
  INSERT INTO shrimp_edits(tray,revision,ts,operator,reason,before_json,after_json)
    SELECT id,revision+1,unixepoch(),trim(:operator),trim(:reason),json_patch(raw,patch),json_patch(raw,:patch)
    FROM shrimp_trays WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND id=CAST(:tray AS INTEGER) AND revision=CAST(:expected AS INTEGER)
      AND id=(SELECT id FROM shrimp_trays WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera ORDER BY taken DESC,id DESC LIMIT 1)
      AND length(trim(:reason)) BETWEEN 1 AND 150 AND length(trim(:operator)) BETWEEN 1 AND 64
      AND json_type(:patch)=''object'' AND NOT EXISTS (
  SELECT 1 FROM json_each(:patch) WHERE
    CASE WHEN key IN (''leftover_level'',''disease_level'') THEN NOT (type=''integer'' AND value BETWEEN 0 AND 3 OR type=''null'')
         WHEN key=''shrimp_length_mm'' THEN NOT (type IN (''integer'',''real'') AND value>0 AND value<=999 OR type=''null'')
         ELSE 1 END
) AND NOT EXISTS(SELECT 1 FROM json_each(:patch) WHERE type=''null'')
      AND json(patch)<>json(:patch);
  UPDATE shrimp_trays SET patch=json(:patch),revision=revision+1
    WHERE changes()=1 AND sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND id=CAST(:tray AS INTEGER) AND revision=CAST(:expected AS INTEGER);
  SELECT changes() AS saved
',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-history','','
  SELECT id,pond,taken AS at,seconds AS feedSeconds,image,
    CASE WHEN status=''waiting'' AND EXISTS(SELECT 1 FROM shrimp_sessions ss WHERE ss.tray=t.id AND ss.expires<=unixepoch())
      THEN ''lost'' ELSE status END status,raw,patch,revision,
    (SELECT json_group_array(json_object(''at'',ts,''by'',operator,''reason'',reason,
      ''before'',json(before_json),''after'',json(after_json)))
      FROM (SELECT * FROM shrimp_edits WHERE tray=t.id ORDER BY revision)) AS edits FROM shrimp_trays t WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera ORDER BY taken DESC,id DESC LIMIT 13
',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-latest','','
  SELECT id,pond,taken AS at,seconds AS feedSeconds,image,
    CASE WHEN status=''waiting'' AND EXISTS(SELECT 1 FROM shrimp_sessions ss WHERE ss.tray=t.id AND ss.expires<=unixepoch())
      THEN ''lost'' ELSE status END status,raw,patch,revision,
    (SELECT json_group_array(json_object(''at'',ts,''by'',operator,''reason'',reason,
      ''before'',json(before_json),''after'',json(after_json)))
      FROM (SELECT * FROM shrimp_edits WHERE tray=t.id ORDER BY revision)) AS edits FROM shrimp_trays t WHERE t.id IN (
    SELECT (SELECT id FROM shrimp_trays
      WHERE sync_id=:sync_id AND pond=json_extract(b.value,''$.pond'')
        AND device=json_extract(b.value,''$.device'') AND camera=json_extract(b.value,''$.camera'')
      ORDER BY taken DESC,id DESC LIMIT 1) FROM json_each(:bindings) b)
',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-observe','','
  INSERT INTO shrimp_trays(sync_id,device,pond,camera,capture,taken,seconds,image,status,raw)
  SELECT :sync_id,:device,CAST(:pond AS INTEGER),:camera,:capture,CAST(:taken AS INTEGER),
         json_extract(:observation,''$.seconds''),coalesce(json_extract(:observation,''$.image''),''''),
         :status,json_extract(:observation,''$.raw'')
  WHERE length(trim(:device))>0 AND length(trim(:camera))>0 AND length(trim(:capture))>0
    AND CAST(:taken AS INTEGER)>0 AND json_type(:observation,''$.seconds'') IN (''integer'',''null'')
    AND json_type(json_extract(:observation,''$.raw''))=''object'' AND NOT EXISTS (
  SELECT 1 FROM json_each(json_extract(:observation,''$.raw'')) WHERE
    CASE WHEN key IN (''leftover_level'',''disease_level'') THEN NOT (type=''integer'' AND value BETWEEN 0 AND 3 OR type=''null'')
         WHEN key=''shrimp_length_mm'' THEN NOT (type IN (''integer'',''real'') AND value>0 AND value<=999 OR type=''null'')
         ELSE 1 END
)
  ON CONFLICT(sync_id,device,pond,camera,capture) DO UPDATE SET
    raw=excluded.raw,status=excluded.status,revision=revision+1,
    image=CASE WHEN image='''' THEN excluded.image ELSE image END
  WHERE taken=excluded.taken AND (status=''waiting'' AND excluded.status<>''waiting'' OR
    status=''lost'' AND excluded.status IN (''ok'',''unclear''));
  SELECT changes() AS saved
',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-open','','
    INSERT OR IGNORE INTO shrimp_trays(sync_id,device,pond,camera,capture,taken,seconds,status,raw)
    SELECT :sync_id,:ioid,CAST(:pond AS INTEGER),c.camera_id,''ready-''||:ready,CAST(:ready AS INTEGER),CAST(:seconds AS INTEGER),''waiting'',''{}''
    FROM system_ai_cameras c WHERE c.camera_id=:camera AND c.sync_id=:sync_id AND c.enabled=1
      AND CAST(:ready AS INTEGER) BETWEEN unixepoch()-1 AND unixepoch()+1
      AND CAST(:seconds AS INTEGER) BETWEEN 1 AND 600
      AND NOT EXISTS(SELECT 1 FROM shrimp_sessions s JOIN shrimp_trays t ON t.id=s.tray
        WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.pond=CAST(:pond AS INTEGER) AND s.ready>=unixepoch()-25);
    INSERT INTO shrimp_sessions(tray,ready,expires,revision)
    SELECT last_insert_rowid(),CAST(:ready AS INTEGER),CAST(:ready AS INTEGER)+90,revision
    FROM system_ai_cameras WHERE changes()=1 AND camera_id=:camera AND sync_id=:sync_id;
    SELECT tray FROM shrimp_sessions WHERE tray=last_insert_rowid() AND changes()=1',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-sim-photo','','
    UPDATE shrimp_trays SET image=:image WHERE id=CAST(:tray AS INTEGER) AND sync_id=:sync_id AND device=:ioid
      AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND image='''' AND :image LIKE ''data''||char(58)||''image/svg+xml;base64,%''
      AND EXISTS(SELECT 1 FROM shrimp_sessions WHERE tray=shrimp_trays.id AND simulated=1)',1);
INSERT OR IGNORE INTO system_service_macros(name,service) VALUES('shrimp-ai-result','ai-count');
INSERT OR IGNORE INTO system_pages(page_id,html,require_email,require_phone,sync_id,enabled,title,meta) VALUES('nha-01','<html lang="vi"><title>Nhá</title></html>',0,1,'<<syncid>>',1,'Nhá 1','{"hideLink":true,"publicApi":{"context":{"camera_id":"CAM01"},"commandTarget":{"type":"ai-count","cameraParam":"camera_id","callbackMacro":"shrimp-ai-result","queueSeconds":2},"allowedCommands":["chup-01"],"backendCommands":{"chup-01":["nha-01"]}}}');
INSERT OR IGNORE INTO system_pages(page_id,html,require_email,require_phone,sync_id,enabled,title,meta) VALUES('nha-02','<html lang="vi"><title>Nhá</title></html>',0,1,'<<syncid>>',1,'Nhá 2','{"hideLink":true,"publicApi":{"context":{"camera_id":"CAM02"},"commandTarget":{"type":"ai-count","cameraParam":"camera_id","callbackMacro":"shrimp-ai-result","queueSeconds":2},"allowedCommands":["chup-02"],"backendCommands":{"chup-02":["nha-02"]}}}');
INSERT OR IGNORE INTO system_pages(page_id,html,require_email,require_phone,sync_id,enabled,title,meta) VALUES('nha-03','<html lang="vi"><title>Nhá</title></html>',0,1,'<<syncid>>',1,'Nhá 3','{"hideLink":true,"publicApi":{"context":{"camera_id":"CAM03"},"commandTarget":{"type":"ai-count","cameraParam":"camera_id","callbackMacro":"shrimp-ai-result","queueSeconds":2},"allowedCommands":["chup-03"],"backendCommands":{"chup-03":["nha-03"]}}}');
INSERT OR IGNORE INTO system_pages(page_id,html,require_email,require_phone,sync_id,enabled,title,meta) VALUES('nha-04','<html lang="vi"><title>Nhá</title></html>',0,1,'<<syncid>>',1,'Nhá 4','{"hideLink":true,"publicApi":{"context":{"camera_id":"CAM04"},"commandTarget":{"type":"ai-count","cameraParam":"camera_id","callbackMacro":"shrimp-ai-result","queueSeconds":2},"allowedCommands":["chup-04"],"backendCommands":{"chup-04":["nha-04"]}}}');
INSERT OR IGNORE INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,enabled,revision,product_map,callback_macro) VALUES('CAM01','Ao 01','','<<syncid>>',1,1,'[{"code":"leftover_level"},{"code":"shrimp_length_mm"},{"code":"disease_level"}]','shrimp-ai-result');
INSERT OR IGNORE INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,enabled,revision,product_map,callback_macro) VALUES('CAM02','Ao 02','','<<syncid>>',1,1,'[{"code":"leftover_level"},{"code":"shrimp_length_mm"},{"code":"disease_level"}]','shrimp-ai-result');
INSERT OR IGNORE INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,enabled,revision,product_map,callback_macro) VALUES('CAM03','Ao 03','','<<syncid>>',1,1,'[{"code":"leftover_level"},{"code":"shrimp_length_mm"},{"code":"disease_level"}]','shrimp-ai-result');
INSERT OR IGNORE INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,enabled,revision,product_map,callback_macro) VALUES('CAM04','Ao 04','','<<syncid>>',1,1,'[{"code":"leftover_level"},{"code":"shrimp_length_mm"},{"code":"disease_level"}]','shrimp-ai-result');
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('chup-01','ai-count',0,1,'<<syncid>>','{"camera_id":{"type":"string","required":true,"enum":["CAM01"]},"request_id":{"type":"string","required":true,"maxLength":36,"pattern":"^[0-9a-fA-F-]{36}$"}}',1,1);
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('chup-02','ai-count',0,1,'<<syncid>>','{"camera_id":{"type":"string","required":true,"enum":["CAM02"]},"request_id":{"type":"string","required":true,"maxLength":36,"pattern":"^[0-9a-fA-F-]{36}$"}}',1,1);
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('chup-03','ai-count',0,1,'<<syncid>>','{"camera_id":{"type":"string","required":true,"enum":["CAM03"]},"request_id":{"type":"string","required":true,"maxLength":36,"pattern":"^[0-9a-fA-F-]{36}$"}}',1,1);
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('chup-04','ai-count',0,1,'<<syncid>>','{"camera_id":{"type":"string","required":true,"enum":["CAM04"]},"request_id":{"type":"string","required":true,"maxLength":36,"pattern":"^[0-9a-fA-F-]{36}$"}}',1,1);
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('nhan-nha-1','N72,<<du>>,<<mm>>,<<benh>>',0,0,'<<syncid>>','{"du":{"type":"integer","min":0,"max":3,"required":true},"mm":{"type":"integer","min":1,"max":999,"required":true},"benh":{"type":"integer","min":0,"max":3,"required":true}}',1,0);
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('nhan-nha-2','N73,<<du>>,<<mm>>,<<benh>>',0,0,'<<syncid>>','{"du":{"type":"integer","min":0,"max":3,"required":true},"mm":{"type":"integer","min":1,"max":999,"required":true},"benh":{"type":"integer","min":0,"max":3,"required":true}}',1,0);
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('nhan-nha-3','N74,<<du>>,<<mm>>,<<benh>>',0,0,'<<syncid>>','{"du":{"type":"integer","min":0,"max":3,"required":true},"mm":{"type":"integer","min":1,"max":999,"required":true},"benh":{"type":"integer","min":0,"max":3,"required":true}}',1,0);
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('nhan-nha-4','N75,<<du>>,<<mm>>,<<benh>>',0,0,'<<syncid>>','{"du":{"type":"integer","min":0,"max":3,"required":true},"mm":{"type":"integer","min":1,"max":999,"required":true},"benh":{"type":"integer","min":0,"max":3,"required":true}}',1,0);
INSERT OR IGNORE INTO system_backends(name,definition,updated_at) VALUES('gui-nha','{"name":"gui-nha","contractVersion":1,"source":"export default async function main(input,rosa){\n    const capture=input.capture;\n    const [row]=await rosa.db.macro(\"shrimp-claim\",{capture});\n    if(!row?.pond)return {sent:false};\n    const {pond,du,mm,benh}=row;\n    const delivery=await rosa.iot.command(\"io\",\"nhan-nha-\"+pond,{du,mm,benh});\n    return {sent:delivery.accepted===true};\n  }","inputSchema":{"type":"object","properties":{"capture":{"type":"string","minLength":36,"maxLength":36}},"required":["capture"],"additionalProperties":false},"outputSchema":{"type":"object"},"permissions":{"macros":["shrimp-claim"],"reports":[],"devices":{"io":{"ioid":"self","commands":["nhan-nha-1","nhan-nha-2","nhan-nha-3","nhan-nha-4"]}},"services":{"ai-count":["shrimp-ai-result"]}}}',1);
INSERT OR IGNORE INTO system_backends(name,definition,updated_at) VALUES('nha-01','{"name":"nha-01","contractVersion":1,"source":"export default async function main(input,rosa){\n      const [session]=await rosa.db.macro(\"shrimp-open\",{pond:1,camera:\"CAM01\",ready:input.c1,seconds:input.c2});\n      if(!session?.tray)return {accepted:false};\n      let job;\n      try{job=await rosa.page.command(\"nha-01\",\"chup-01\",{camera_id:\"CAM01\"});}\n      catch(e){await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture:\"\"});throw e;}\n      const capture=job.already_running?\"\":job.request_id||\"\";\n      await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture});\n      if(!job.simulated||!capture)return {accepted:!!capture};\n      // Only Simulator calls the callback synchronously and lacks the service dispatcher.\n      const [row]=await rosa.db.macro(\"shrimp-claim\",{capture});\n    if(!row?.pond)return {sent:false};\n    const {pond,du,mm,benh}=row;\n    const delivery=await rosa.iot.command(\"io\",\"nhan-nha-\"+pond,{du,mm,benh});\n    return {sent:delivery.accepted===true};\n    }","inputSchema":{"type":"object","properties":{"c1":{"type":"integer","minimum":1},"c2":{"type":"integer","minimum":1,"maximum":600}},"required":["c1","c2"],"additionalProperties":false},"outputSchema":{"type":"object"},"permissions":{"macros":["shrimp-open","shrimp-bind","shrimp-claim"],"reports":[],"devices":{"io":{"ioid":"self","commands":["nhan-nha-1"]}},"pages":{"nha-01":["chup-01"]}}}',1);
INSERT OR IGNORE INTO system_backends(name,definition,updated_at) VALUES('nha-02','{"name":"nha-02","contractVersion":1,"source":"export default async function main(input,rosa){\n      const [session]=await rosa.db.macro(\"shrimp-open\",{pond:2,camera:\"CAM02\",ready:input.c1,seconds:input.c2});\n      if(!session?.tray)return {accepted:false};\n      let job;\n      try{job=await rosa.page.command(\"nha-02\",\"chup-02\",{camera_id:\"CAM02\"});}\n      catch(e){await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture:\"\"});throw e;}\n      const capture=job.already_running?\"\":job.request_id||\"\";\n      await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture});\n      if(!job.simulated||!capture)return {accepted:!!capture};\n      // Only Simulator calls the callback synchronously and lacks the service dispatcher.\n      const [row]=await rosa.db.macro(\"shrimp-claim\",{capture});\n    if(!row?.pond)return {sent:false};\n    const {pond,du,mm,benh}=row;\n    const delivery=await rosa.iot.command(\"io\",\"nhan-nha-\"+pond,{du,mm,benh});\n    return {sent:delivery.accepted===true};\n    }","inputSchema":{"type":"object","properties":{"c1":{"type":"integer","minimum":1},"c2":{"type":"integer","minimum":1,"maximum":600}},"required":["c1","c2"],"additionalProperties":false},"outputSchema":{"type":"object"},"permissions":{"macros":["shrimp-open","shrimp-bind","shrimp-claim"],"reports":[],"devices":{"io":{"ioid":"self","commands":["nhan-nha-2"]}},"pages":{"nha-02":["chup-02"]}}}',1);
INSERT OR IGNORE INTO system_backends(name,definition,updated_at) VALUES('nha-03','{"name":"nha-03","contractVersion":1,"source":"export default async function main(input,rosa){\n      const [session]=await rosa.db.macro(\"shrimp-open\",{pond:3,camera:\"CAM03\",ready:input.c1,seconds:input.c2});\n      if(!session?.tray)return {accepted:false};\n      let job;\n      try{job=await rosa.page.command(\"nha-03\",\"chup-03\",{camera_id:\"CAM03\"});}\n      catch(e){await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture:\"\"});throw e;}\n      const capture=job.already_running?\"\":job.request_id||\"\";\n      await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture});\n      if(!job.simulated||!capture)return {accepted:!!capture};\n      // Only Simulator calls the callback synchronously and lacks the service dispatcher.\n      const [row]=await rosa.db.macro(\"shrimp-claim\",{capture});\n    if(!row?.pond)return {sent:false};\n    const {pond,du,mm,benh}=row;\n    const delivery=await rosa.iot.command(\"io\",\"nhan-nha-\"+pond,{du,mm,benh});\n    return {sent:delivery.accepted===true};\n    }","inputSchema":{"type":"object","properties":{"c1":{"type":"integer","minimum":1},"c2":{"type":"integer","minimum":1,"maximum":600}},"required":["c1","c2"],"additionalProperties":false},"outputSchema":{"type":"object"},"permissions":{"macros":["shrimp-open","shrimp-bind","shrimp-claim"],"reports":[],"devices":{"io":{"ioid":"self","commands":["nhan-nha-3"]}},"pages":{"nha-03":["chup-03"]}}}',1);
INSERT OR IGNORE INTO system_backends(name,definition,updated_at) VALUES('nha-04','{"name":"nha-04","contractVersion":1,"source":"export default async function main(input,rosa){\n      const [session]=await rosa.db.macro(\"shrimp-open\",{pond:4,camera:\"CAM04\",ready:input.c1,seconds:input.c2});\n      if(!session?.tray)return {accepted:false};\n      let job;\n      try{job=await rosa.page.command(\"nha-04\",\"chup-04\",{camera_id:\"CAM04\"});}\n      catch(e){await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture:\"\"});throw e;}\n      const capture=job.already_running?\"\":job.request_id||\"\";\n      await rosa.db.macro(\"shrimp-bind\",{tray:session.tray,capture});\n      if(!job.simulated||!capture)return {accepted:!!capture};\n      // Only Simulator calls the callback synchronously and lacks the service dispatcher.\n      const [row]=await rosa.db.macro(\"shrimp-claim\",{capture});\n    if(!row?.pond)return {sent:false};\n    const {pond,du,mm,benh}=row;\n    const delivery=await rosa.iot.command(\"io\",\"nhan-nha-\"+pond,{du,mm,benh});\n    return {sent:delivery.accepted===true};\n    }","inputSchema":{"type":"object","properties":{"c1":{"type":"integer","minimum":1},"c2":{"type":"integer","minimum":1,"maximum":600}},"required":["c1","c2"],"additionalProperties":false},"outputSchema":{"type":"object"},"permissions":{"macros":["shrimp-open","shrimp-bind","shrimp-claim"],"reports":[],"devices":{"io":{"ioid":"self","commands":["nhan-nha-4"]}},"pages":{"nha-04":["chup-04"]}}}',1);
