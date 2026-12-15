// Node 24. Rebuild the simulator fixture, never an operator database.
const {DatabaseSync}=require('node:sqlite');
const path=require('node:path');
const {seed}=require('./simulation.js');
const db=new DatabaseSync(path.join(__dirname,'sample.sqlite'));
db.exec('BEGIN; CREATE TABLE IF NOT EXISTS system_macros(name TEXT PRIMARY KEY,comment TEXT DEFAULT \'\',source TEXT NOT NULL,enabled INTEGER DEFAULT 1);');
db.exec("CREATE TABLE IF NOT EXISTS shrimp_sim_runs(id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, exercise TEXT NOT NULL CHECK(json_valid(exercise)))");
db.prepare('INSERT OR REPLACE INTO shrimp_sim_runs VALUES(1,0,?)').run(JSON.stringify(seed()));
const macro=(name,sql)=>db.prepare('INSERT OR REPLACE INTO system_macros(name,source) VALUES(?,?)').run(name,sql);
macro('shrimp-sim-read','SELECT version,exercise FROM shrimp_sim_runs WHERE id=1');
macro('shrimp-sim-save',[
  'UPDATE shrimp_sim_runs SET version=version+1, exercise=:exercise',
  'WHERE id=1 AND version=CAST(:expected AS INTEGER) AND :expected IS NOT NULL',
  "AND json_array_length(:exercise,'$.ponds')=4;",
  'SELECT changes() AS saved,version FROM shrimp_sim_runs WHERE id=1'
].join(' '));
db.exec('COMMIT; VACUUM;');
db.close();
