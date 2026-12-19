'use strict';
// Read projection only: preserve the original event actor and all ledger rows.
const names=['warehouse-history','warehouse-history-admin','warehouse-event','warehouse-event-admin'];
function upgrade(source){
 if(source.includes('AS retail_test_event'))return source;
 if(source.split('e.actor,').length!==2)throw Error('WAREHOUSE_HISTORY_SOURCE_DRIFT');
 const session="SELECT s.phone FROM retail_pilot_event_links l JOIN retail_pilot_sessions s USING(session_id) WHERE l.event_id=e.request_id AND s.event_id=e.request_id AND s.camera_id=e.camera_id AND s.sync_id=c.sync_id";
 const test="e.actor='SYNTHETIC DB FIXTURE; no camera capture' AND EXISTS(SELECT 1 FROM retail_pilot_sessions s WHERE s.event_id=e.request_id AND s.camera_id=e.camera_id AND s.sync_id=c.sync_id AND s.note LIKE 'SYNTHETIC DB FIXTURE;%')";
 return source.replace('e.actor,',`COALESCE((${session}),e.actor) AS actor,CASE WHEN ${test} THEN 1 ELSE 0 END AS retail_test_event,`);
}
function install(db){let changed=0;for(const name of names){const row=db.prepare('SELECT source FROM system_macros WHERE name=?').get(name);if(!row)throw Error('WAREHOUSE_HISTORY_MACRO_MISSING');const next=upgrade(row.source);if(next!==row.source){db.prepare('UPDATE system_macros SET source=? WHERE name=?').run(next,name);changed++;}}return changed;}
module.exports={names,upgrade,install};
