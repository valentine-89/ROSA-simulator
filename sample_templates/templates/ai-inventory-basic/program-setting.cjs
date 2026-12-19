// One program configured by the dashboard setup, synchronized to existing camera commands.
const source = `
  DROP TABLE IF EXISTS temp._warehouse_program_guard;
  CREATE TEMP TABLE _warehouse_program_guard(valid INTEGER NOT NULL CHECK(valid=1));
  INSERT INTO _warehouse_program_guard SELECT CASE WHEN length(:io_command) BETWEEN 2 AND 5
    AND substr(:io_command,1,1)='N' AND substr(:io_command,2) NOT GLOB '*[^0-9]*' THEN 1 ELSE 0 END;
  UPDATE system_ai_cameras SET io_command=:io_command
    WHERE sync_id=:sync_id AND io_command<>:io_command;
  UPDATE system_cmds SET command_template=(SELECT :io_command||','||json_quote(c.api_key)||',"<<phone>>"'
    FROM system_ai_cameras c WHERE 'warehouse-count-'||c.camera_id=system_cmds.cmd_id AND c.sync_id=:sync_id)
    WHERE sync_id=:sync_id AND EXISTS(SELECT 1 FROM system_ai_cameras c
      WHERE c.sync_id=:sync_id AND 'warehouse-count-'||c.camera_id=system_cmds.cmd_id
        AND system_cmds.command_template<>:io_command||','||json_quote(c.api_key)||',"<<phone>>"');
  DROP TABLE _warehouse_program_guard;
  SELECT :io_command AS io_command;
`;
module.exports = {source};
if(require.main===module){
  const Database=require('better-sqlite3');
  const db=new Database(process.argv[2],{fileMustExist:true});
  try{
    if(!db.prepare('PRAGMA table_info(system_ai_cameras)').all().some(c=>c.name==='io_command'))throw Error('Not an IoT warehouse database');
    db.prepare('INSERT INTO system_macros(name,source) VALUES (?,?) ON CONFLICT(name) DO UPDATE SET source=excluded.source').run('warehouse-program-save',source);
    console.log('Installed shared program setting macro.');
  }finally{db.close();}
}
