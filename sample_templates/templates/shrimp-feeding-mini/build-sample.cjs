// Build an empty ROSA business database. Never modify an installed database.
'use strict';
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'sample.sqlite');
const temp=path.join(__dirname,'sample.build.sqlite');
const db=new DatabaseSync(temp);
db.exec(`
  BEGIN;
  CREATE TABLE system_macros(name TEXT PRIMARY KEY, comment TEXT NOT NULL DEFAULT '',source TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE shrimp_trays(
    id INTEGER PRIMARY KEY, sync_id TEXT NOT NULL, device TEXT NOT NULL, pond INTEGER NOT NULL CHECK(pond=1),
    camera TEXT NOT NULL, capture TEXT NOT NULL, taken INTEGER NOT NULL CHECK(taken>0), seconds INTEGER CHECK(seconds>=0),
    image TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK(status IN ('waiting','lost','offline','unclear','ok')),
    raw TEXT NOT NULL CHECK(json_valid(raw)), patch TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 0,
    UNIQUE(sync_id,device,pond,camera,capture)
  );
  CREATE INDEX shrimp_taken ON shrimp_trays(sync_id,device,pond,camera,taken DESC,id DESC);
  CREATE TABLE shrimp_edits(
    tray INTEGER NOT NULL, revision INTEGER NOT NULL, ts INTEGER NOT NULL, operator TEXT NOT NULL, reason TEXT NOT NULL,
    before_json TEXT NOT NULL, after_json TEXT NOT NULL, PRIMARY KEY(tray,revision)
  );
`);
const macro=(name,source)=>db.prepare('INSERT INTO system_macros(name,source) VALUES(?,?)').run(name,source);
const scope='sync_id=:sync_id AND device=:device AND pond=CAST(:pond AS INTEGER) AND camera=:camera';
const metrics=value=>`json_type(${value})='object' AND NOT EXISTS (
  SELECT 1 FROM json_each(${value}) WHERE
    CASE WHEN key='disease_level' THEN NOT (type='text' AND length(trim(value)) BETWEEN 1 AND 240 AND instr(value,char(0))=0 OR type='null')
         WHEN key='leftover_level' THEN NOT (type='integer' AND value BETWEEN 0 AND 3 OR type='null')
         WHEN key='shrimp_length_mm' THEN NOT (type IN ('integer','real') AND value>0 AND value<=999 OR type='null')
         ELSE 1 END
)`;
// Identity and camera come from the authorised producer. No IO command is run by a macro.
macro('shrimp-observe',`
  INSERT INTO shrimp_trays(sync_id,device,pond,camera,capture,taken,seconds,image,status,raw)
  SELECT :sync_id,:device,CAST(:pond AS INTEGER),:camera,:capture,CAST(:taken AS INTEGER),
         json_extract(:observation,'$.seconds'),coalesce(json_extract(:observation,'$.image'),''),
         :status,json_extract(:observation,'$.raw')
  WHERE length(trim(:device))>0 AND length(trim(:camera))>0 AND length(trim(:capture))>0
    AND CAST(:taken AS INTEGER)>0 AND json_type(:observation,'$.seconds') IN ('integer','null')
    AND ${metrics("json_extract(:observation,'$.raw')")}
  ON CONFLICT(sync_id,device,pond,camera,capture) DO UPDATE SET
    raw=excluded.raw,status=excluded.status,revision=revision+1,
    image=CASE WHEN image='' THEN excluded.image ELSE image END
  WHERE taken=excluded.taken AND (status='waiting' AND excluded.status<>'waiting' OR
    status='lost' AND excluded.status IN ('ok','unclear'));
  SELECT changes() AS saved
`);
const columns=`id,pond,taken AS at,seconds AS feedSeconds,image,
    CASE WHEN status='waiting' AND EXISTS(SELECT 1 FROM shrimp_sessions ss WHERE ss.tray=t.id AND ss.expires<=unixepoch())
      THEN 'lost' ELSE status END status,raw,patch,revision,
    (SELECT json_group_array(json_object('at',ts,'by',operator,'reason',reason,
      'before',json(before_json),'after',json(after_json)))
      FROM (SELECT * FROM shrimp_edits WHERE tray=t.id ORDER BY revision)) AS edits`;
macro('shrimp-latest',`
  SELECT ${columns} FROM shrimp_trays t WHERE t.id IN (
    SELECT (SELECT id FROM shrimp_trays
      WHERE sync_id=:sync_id AND pond=json_extract(b.value,'$.pond')
        AND device=json_extract(b.value,'$.device') AND camera=json_extract(b.value,'$.camera')
      ORDER BY taken DESC,id DESC LIMIT 1) FROM json_each(:bindings) b)
`);
macro('shrimp-history',`
  SELECT ${columns} FROM shrimp_trays t WHERE ${scope} ORDER BY taken DESC,id DESC LIMIT 13
`);
// Freeze the newest ID while browsing, even if the next camera result arrives.
const snapshot=`${scope} AND (CAST(:anchor AS INTEGER)=0 OR id<=CAST(:anchor AS INTEGER))`;
macro('shrimp-history-page',`
  SELECT ${columns},
    (SELECT count(*) FROM shrimp_trays WHERE ${snapshot}) AS total,
    (SELECT max(id) FROM shrimp_trays WHERE ${snapshot}) AS anchorId
  FROM shrimp_trays t WHERE ${snapshot}
  ORDER BY taken DESC,id DESC LIMIT 10 OFFSET max(0,CAST(:skip AS INTEGER))
`);
// Check the revision of the selected reading, independently of newer captures.
macro('shrimp-correct',`
  INSERT INTO shrimp_edits(tray,revision,ts,operator,reason,before_json,after_json)
    SELECT id,revision+1,unixepoch(),trim(:operator),trim(:reason),json_patch(raw,patch),json_patch(raw,:patch)
    FROM shrimp_trays WHERE ${scope} AND id=CAST(:tray AS INTEGER) AND revision=CAST(:expected AS INTEGER)
      AND length(trim(:reason)) <= 150 AND length(trim(:operator)) BETWEEN 1 AND 64
      AND ${metrics(':patch')} AND NOT EXISTS(SELECT 1 FROM json_each(:patch) WHERE type='null')
      AND json(patch)<>json(:patch);
  UPDATE shrimp_trays SET patch=json(:patch),revision=revision+1
    WHERE changes()=1 AND ${scope} AND id=CAST(:tray AS INTEGER) AND revision=CAST(:expected AS INTEGER);
  SELECT changes() AS saved
`);
require('./vision.cjs').install(db,macro);
db.exec('COMMIT; VACUUM;');
// The ZIP importer embeds HTML and setup only. Also ship additive SQL for the SQLite editor.
const ddl=db.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC").all()
  .map(row=>row.sql.replace(/^CREATE (TABLE|INDEX|UNIQUE INDEX) /,'CREATE $1 IF NOT EXISTS ')+';');
const inserts=[];
for(const table of ['system_macros','system_service_macros','system_pages','system_ai_cameras','system_cmds','system_backends']){
  const cols=db.prepare('PRAGMA table_info('+table+')').all().map(c=>c.name);
  const expr=cols.map(name=>'quote('+name+') AS '+name).join(',');
  for(const row of db.prepare('SELECT '+expr+' FROM '+table+' ORDER BY 1').all()){
    inserts.push('INSERT OR IGNORE INTO '+table+'('+cols.join(',')+') VALUES('+cols.map(name=>row[name]).join(',')+');');
  }
}
fs.writeFileSync(path.join(__dirname,'install.sql'),[...ddl,...inserts,''].join('\n'));
db.close();
fs.renameSync(temp,file);
