CREATE TABLE IF NOT EXISTS system_macros(name TEXT PRIMARY KEY, comment TEXT NOT NULL DEFAULT '',source TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS shrimp_trays(
    id INTEGER PRIMARY KEY, sync_id TEXT NOT NULL, device TEXT NOT NULL, pond INTEGER NOT NULL CHECK(pond=1),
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
CREATE TABLE IF NOT EXISTS system_ai_cameras(camera_id TEXT PRIMARY KEY,area_name TEXT NOT NULL,api_key TEXT NOT NULL,sync_id TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,revision INTEGER NOT NULL DEFAULT 1,product_map TEXT NOT NULL DEFAULT '[]',callback_macro TEXT NOT NULL DEFAULT '',device_backend TEXT NOT NULL DEFAULT '',capture_profile TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS system_backends(name TEXT PRIMARY KEY,definition TEXT NOT NULL,updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS system_service_backend_queue(service TEXT NOT NULL,request_id TEXT NOT NULL,macro TEXT NOT NULL,backend TEXT NOT NULL,input TEXT NOT NULL,run_id TEXT,PRIMARY KEY(service,request_id,macro,backend));
CREATE TABLE IF NOT EXISTS shrimp_sessions(
      tray INTEGER PRIMARY KEY,ready INTEGER NOT NULL,expires INTEGER NOT NULL,
      request TEXT UNIQUE, sent INTEGER DEFAULT 0,revision INTEGER NOT NULL,simulated INTEGER DEFAULT 0
    );
CREATE INDEX IF NOT EXISTS shrimp_taken ON shrimp_trays(sync_id,device,pond,camera,taken DESC,id DESC);
CREATE UNIQUE INDEX IF NOT EXISTS shrimp_camera_key ON system_ai_cameras(api_key) WHERE api_key<>'';
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-camera-save','','
    UPDATE system_ai_cameras AS target
    SET api_key=coalesce(nullif(trim(json_extract(item.value,''$.key'')),''''),api_key),
        enabled=coalesce(json_extract(item.value,''$.enabled''),enabled),
        area_name=coalesce(nullif(trim(json_extract(item.value,''$.area'')),''''),area_name),
        revision=revision+(api_key<>coalesce(nullif(trim(json_extract(item.value,''$.key'')),''''),api_key)
          OR enabled<>coalesce(json_extract(item.value,''$.enabled''),enabled))
    FROM json_each(:updates) AS item
    WHERE target.camera_id=json_extract(item.value,''$.camera'')
      AND target.sync_id=:sync_id AND target.device_backend=''ket-qua-nha''
      AND json_type(:updates)=''array'' AND json_array_length(:updates) =1
      AND json_array_length(:updates)=(SELECT count(DISTINCT c.camera_id)
        FROM json_each(:updates) AS u JOIN system_ai_cameras AS c ON c.camera_id=json_extract(u.value,''$.camera'')
        WHERE c.sync_id=:sync_id AND c.device_backend=''ket-qua-nha''
          AND c.camera_id=''CAM01''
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
    FROM system_ai_cameras WHERE sync_id=:sync_id AND device_backend=''ket-qua-nha''
      AND camera_id=''CAM01'' ORDER BY camera_id) status ORDER BY camera_id',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-cameras','','SELECT camera_id,area_name,revision,enabled,CASE WHEN api_key<>'''' THEN 1 ELSE 0 END AS has_key
    FROM system_ai_cameras WHERE sync_id=:sync_id AND device_backend=''ket-qua-nha''
      AND camera_id=''CAM01'' ORDER BY camera_id',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-correct','','
  INSERT INTO shrimp_edits(tray,revision,ts,operator,reason,before_json,after_json)
    SELECT id,revision+1,unixepoch(),trim(:operator),trim(:reason),json_patch(raw,patch),json_patch(raw,:patch)
    FROM shrimp_trays WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND id=CAST(:tray AS INTEGER) AND revision=CAST(:expected AS INTEGER)
      AND length(trim(:reason)) <= 150 AND length(trim(:operator)) BETWEEN 1 AND 64
      AND json_type(:patch)=''object'' AND NOT EXISTS (
  SELECT 1 FROM json_each(:patch) WHERE
    CASE WHEN key=''disease_level'' THEN NOT (type=''text'' AND length(trim(value)) BETWEEN 1 AND 240 AND instr(value,char(0))=0 OR type=''null'')
         WHEN key=''leftover_level'' THEN NOT (type=''integer'' AND value BETWEEN 0 AND 3 OR type=''null'')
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
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-history-page','','
  SELECT id,pond,taken AS at,seconds AS feedSeconds,image,
    CASE WHEN status=''waiting'' AND EXISTS(SELECT 1 FROM shrimp_sessions ss WHERE ss.tray=t.id AND ss.expires<=unixepoch())
      THEN ''lost'' ELSE status END status,raw,patch,revision,
    (SELECT json_group_array(json_object(''at'',ts,''by'',operator,''reason'',reason,
      ''before'',json(before_json),''after'',json(after_json)))
      FROM (SELECT * FROM shrimp_edits WHERE tray=t.id ORDER BY revision)) AS edits,
    (SELECT count(*) FROM shrimp_trays WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND (CAST(:anchor AS INTEGER)=0 OR id<=CAST(:anchor AS INTEGER))) AS total,
    (SELECT max(id) FROM shrimp_trays WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND (CAST(:anchor AS INTEGER)=0 OR id<=CAST(:anchor AS INTEGER))) AS anchorId
  FROM shrimp_trays t WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND (CAST(:anchor AS INTEGER)=0 OR id<=CAST(:anchor AS INTEGER))
  ORDER BY taken DESC,id DESC LIMIT 10 OFFSET max(0,CAST(:skip AS INTEGER))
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
    CASE WHEN key=''disease_level'' THEN NOT (type=''text'' AND length(trim(value)) BETWEEN 1 AND 240 AND instr(value,char(0))=0 OR type=''null'')
         WHEN key=''leftover_level'' THEN NOT (type=''integer'' AND value BETWEEN 0 AND 3 OR type=''null'')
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
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-record','','
    INSERT OR IGNORE INTO shrimp_trays(sync_id,device,pond,camera,capture,taken,seconds,image,status,raw)
        WITH m AS (
          SELECT CASE WHEN json_type(:reading,''$.leftover_level'')=''integer''
              AND json_extract(:reading,''$.leftover_level'') BETWEEN 0 AND 3
              THEN json_extract(:reading,''$.leftover_level'') END du,
            CASE WHEN json_type(:reading,''$.shrimp_length_mm'')=''integer''
              AND json_extract(:reading,''$.shrimp_length_mm'') BETWEEN 1 AND 999
              THEN json_extract(:reading,''$.shrimp_length_mm'') END mm,
            CASE WHEN json_type(:reading,''$.disease_level'')=''text'' AND json_extract(:reading,''$.status'')=''succeeded''
              THEN nullif(trim(substr(json_extract(:reading,''$.disease_level''),1,240)),'''') END benh,
            unixepoch(json_extract(:reading,''$.captured_at'')) shot
        )
        SELECT :sync_id,:ioid,1,:camera,:capture,coalesce(shot,CAST(:ready AS INTEGER)),CAST(:seconds AS INTEGER),
          coalesce(json_extract(:reading,''$.image_url''),''''),
          CASE WHEN json_extract(:reading,''$.status'') IN (''busy'',''failed'',''unknown'') THEN ''lost''
          WHEN json_extract(:reading,''$.status'')=''succeeded'' AND json_extract(:reading,''$.image_saved'')=1
            AND (length(json_extract(:reading,''$.image_url''))>0 OR :sync_id=''SIM_SYNC'')
            AND (:sync_id=''SIM_SYNC'' OR json_type(:reading,''$.flash_requested'')=''true'')
            AND du IS NOT NULL AND mm IS NOT NULL
            AND shot>=CAST(:ready AS INTEGER) AND shot<CAST(:ready AS INTEGER)+19 THEN ''ok'' ELSE ''unclear'' END,
          json_object(''leftover_level'',du,''shrimp_length_mm'',mm,''disease_level'',benh)
        FROM m WHERE :camera=''CAM01'' AND CAST(:ready AS INTEGER)>0 AND CAST(:seconds AS INTEGER) BETWEEN 0 AND 600;
    INSERT OR IGNORE INTO shrimp_sessions(tray,ready,expires,request,revision,simulated)
      SELECT last_insert_rowid(),CAST(:ready AS INTEGER),CAST(:ready AS INTEGER)+90,:capture,CAST(:revision AS INTEGER),:sync_id=''SIM_SYNC'' WHERE changes()=1;
    UPDATE shrimp_sessions SET sent=1
      WHERE changes()=1 AND request=:capture AND sent=0 AND expires>unixepoch()
        AND tray IN (SELECT t.id FROM shrimp_trays t JOIN system_ai_cameras c
          ON c.camera_id=t.camera AND c.sync_id=t.sync_id
          WHERE t.sync_id=:sync_id AND t.device=:ioid AND t.status=''ok'' AND t.revision=0
            AND c.enabled=1 AND c.revision=CAST(:revision AS INTEGER) AND c.device_backend=''ket-qua-nha''
            AND t.id=(SELECT id FROM shrimp_trays WHERE sync_id=t.sync_id AND device=t.device
              AND pond=1 ORDER BY taken DESC,id DESC LIMIT 1));
    SELECT json_extract(raw,''$.leftover_level'') du,json_extract(raw,''$.shrimp_length_mm'') mm,
           json_extract(raw,''$.disease_level'') benh
      FROM shrimp_trays WHERE id=(SELECT tray FROM shrimp_sessions WHERE request=:capture) AND changes()=1
  ',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-sim-photo','','
    UPDATE shrimp_trays SET image=:image WHERE id=CAST(:tray AS INTEGER) AND sync_id=:sync_id AND device=:ioid
      AND pond=CAST(:pond AS INTEGER) AND camera=:camera AND image='''' AND :image LIKE ''data''||char(58)||''image/svg+xml;base64,%''
      AND EXISTS(SELECT 1 FROM shrimp_sessions WHERE tray=shrimp_trays.id AND simulated=1)',1);
INSERT OR IGNORE INTO system_ai_cameras(camera_id,area_name,api_key,sync_id,enabled,revision,product_map,callback_macro,device_backend,capture_profile) VALUES('CAM01','Ao 01','','<<syncid>>',1,1,'[{"code":"leftover_level"},{"code":"shrimp_length_mm"},{"code":"disease_level"}]','','ket-qua-nha','shrimp-tray');
INSERT OR IGNORE INTO system_cmds(cmd_id,command_template,require_email,require_phone,sync_id,params_schema,enabled,page_only) VALUES('nhan-nha','N6,<<du>>,<<mm>>,"<<benh>>"',0,0,'<<syncid>>','{"du":{"type":"integer","min":0,"max":3,"required":true},"mm":{"type":"integer","min":1,"max":999,"required":true},"benh":{"type":"string","required":true,"maxLength":76,"pattern":"^[A-Za-z0-9À-ÖØ-öø-ÿĂăĐđĨĩŨũƠơƯưẠ-ỹ .!?·-]*$"}}',1,0);
INSERT OR IGNORE INTO system_backends(name,definition,updated_at) VALUES('ket-qua-nha','{"name":"ket-qua-nha","contractVersion":1,"source":"export default async function main(input,rosa){\n    const [row]=await rosa.db.macro(\"shrimp-record\",{\n      capture:input.request_id,camera:input.camera_id,revision:input.camera_revision,\n      seconds:Number(input.params.c5),ready:Number(input.params.c6),reading:JSON.stringify(input)\n    });\n    if(row?.du==null || row.mm==null)return {sent:false};\n    const {du,mm}=row;\n    // Keep the full observation in history. A quoted IO262 argument has a 255-byte buffer.\n    const benh=String(row.benh||\"\").replace(/[^A-Za-z0-9À-ÖØ-öø-ÿĂăĐđĨĩŨũƠơƯưẠ-ỹ .!?·-]+/g,\" \")\n      .replace(/ +/g,\" \").slice(0,76).trim();\n    const delivery=await rosa.iot.command(\"io\",\"nhan-nha\",{du,mm,benh});\n    return {sent:delivery.accepted===true};\n  }","inputSchema":{"type":"object","properties":{"request_id":{"type":"string","minLength":36,"maxLength":36},"camera_id":{"const":"CAM01"},"camera_revision":{"type":"integer"},"requested_at":{"type":"integer"},"status":{"type":"string"},"leftover_level":{"type":"integer","nullable":true,"minimum":0,"maximum":3},"shrimp_length_mm":{"type":"integer","nullable":true,"minimum":1,"maximum":999},"disease_level":{"type":"string","nullable":true,"maxLength":240},"captured_at":{"type":"string"},"image_url":{"type":"string"},"image_saved":{"type":"boolean"},"flash_requested":{"type":"boolean"},"error":{"type":"string"},"params":{"type":"object","required":["c5","c6"],"properties":{"c5":{},"c6":{}},"additionalProperties":false}},"required":["request_id","camera_id","camera_revision","requested_at","status","leftover_level","shrimp_length_mm","disease_level","captured_at","image_url","image_saved","flash_requested","error","params"],"additionalProperties":false},"outputSchema":{"type":"object"},"permissions":{"macros":["shrimp-record"],"reports":[],"devices":{"io":{"ioid":"self","commands":["nhan-nha"]}},"services":{"ai-count":["device-result"]}}}',1);
