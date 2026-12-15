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
CREATE INDEX IF NOT EXISTS shrimp_taken ON shrimp_trays(sync_id,device,pond,camera,taken DESC,id DESC);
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
  SELECT id,pond,taken AS at,seconds AS feedSeconds,image,status,raw,patch,revision,
    (SELECT json_group_array(json_object(''at'',ts,''by'',operator,''reason'',reason,
      ''before'',json(before_json),''after'',json(after_json)))
      FROM (SELECT * FROM shrimp_edits WHERE tray=t.id ORDER BY revision)) AS edits FROM shrimp_trays t WHERE sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera ORDER BY taken DESC,id DESC LIMIT 13
',1);
INSERT OR IGNORE INTO system_macros(name,comment,source,enabled) VALUES('shrimp-latest','','
  SELECT id,pond,taken AS at,seconds AS feedSeconds,image,status,raw,patch,revision,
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
