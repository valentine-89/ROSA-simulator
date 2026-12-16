'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
function create(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  const sql=fs.readFileSync(path.join(__dirname,'install.sql'),'utf8').replaceAll('<<syncid>>','farm');
  db.exec(sql);db.exec(sql);
  const source=new DatabaseSync(path.join(__dirname,'sample.sqlite'),{readOnly:true});
  for(const table of ['system_macros','system_backends','system_service_macros']){
    const q='SELECT * FROM '+table+' ORDER BY 1';
    assert.deepEqual(db.prepare(q).all(),source.prepare(q).all());
  }
  source.close();
  const params={ioid:'IO123abcd',sync_id:'farm'};
  function macro(name,args){
    const {source}=db.prepare('SELECT source FROM system_macros WHERE name=? AND enabled=1').get(name);
    const bind={...params,...args};
    let rows=[];
    db.exec('BEGIN');
    try{
      for(const part of source.split(';').filter(v=>v.trim())){
        for(const match of part.matchAll(/:([a-z_][a-z_0-9]*)/ig))assert.ok(match[1] in bind,'missing '+match[1]);
        const st=db.prepare(part);
        st.setAllowUnknownNamedParameters(true);
        rows=st.all(bind).map(r=>({...r}));
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    return rows;
  }
  function open(pond){
    const ready=db.prepare('SELECT unixepoch() n').get().n;
    const camera='CAM0'+pond,request_id=randomUUID();
    const args={camera,ready,pond,seconds:17};
    const [{tray}]=macro('shrimp-open',args);
    assert.deepEqual(macro('shrimp-open',args),[]);
    macro('shrimp-bind',{tray,capture:request_id});
    const raw={leftover_level:pond-1,shrimp_length_mm:85,disease_level:0};
    const result=JSON.stringify({status:'succeeded',flash_requested:true,image_saved:true,image_url:'https://example.test/'+request_id,
      captured_at:new Date(1000*(ready+1)).toISOString(),items:Object.entries(raw).map(([code,quantity])=>({code,quantity}))});
    return {tray,callback:{request_id,camera_id:camera,actor:'backend:nha-0'+pond,camera_revision:1,result}};
  }
  return {db,macro,open};
}
test('four callbacks on the same IO save first, then emit one compact copy per pond',async t=>{
  const {db,macro,open}=create(t),all=[1,2,3,4].map(open);
  const {source}=JSON.parse(db.prepare("SELECT definition FROM system_backends WHERE name='gui-nha'").get().definition);
  const {default:deliver}=await import('data:text/javascript,'+encodeURIComponent(source));
  const calls=[];
  const rosa={db:{macro},iot:{command(alias,command,values){
    assert.equal(alias,'io');
    assert.deepEqual(Object.keys(values),['du','mm','benh']);
    const {command_template}=db.prepare('SELECT command_template FROM system_cmds WHERE cmd_id=? AND page_only=0').get(command);
    calls.push(command_template.replace(/<<(\w+)>>/g,(_,k)=>values[k]));
    return {accepted:true};
  }}};
  for(const {callback} of all.reverse()){
    macro('shrimp-ai-result',{...callback,actor:'backend:nha-09'});
    assert.equal(db.prepare("SELECT count(*) n FROM system_service_backend_queue WHERE request_id=?").get(callback.request_id).n,0);
    macro('shrimp-ai-result',callback);
    macro('shrimp-ai-result',callback);
    const [job]=db.prepare("SELECT q.input FROM system_service_backend_queue q JOIN shrimp_trays t ON t.capture=q.request_id WHERE t.status='ok' AND t.image<>'' AND q.backend='gui-nha' AND q.request_id=?").all(callback.request_id);
    const input=JSON.parse(job.input);
    assert.deepEqual(await deliver(input,rosa),{sent:true});
    assert.deepEqual(await deliver(input,rosa),{sent:false});
  }
  assert.deepEqual(calls,['N75,3,85,0','N74,2,85,0','N73,1,85,0','N72,0,85,0']);
});
test('manual review, new camera revision and expiry invalidate a pending copy without erasing history',t=>{
  const {db,macro,open}=create(t);
  for(const pond of [1,2,3]){
    const {tray,callback}=open(pond);
    macro('shrimp-ai-result',callback);
    if(pond===1)assert.equal(macro('shrimp-correct',{pond,tray,camera:'CAM01',device:'IO123abcd',
      patch:'{"leftover_level":2}',expected:0,operator:'test',reason:'test'})[0].saved,1);
    if(pond===2)db.exec("UPDATE system_ai_cameras SET revision=revision+1 WHERE camera_id='CAM02'");
    if(pond===3)db.prepare('UPDATE shrimp_sessions SET expires=unixepoch()-1 WHERE tray=?').run(tray);
    assert.deepEqual(macro('shrimp-claim',{capture:callback.request_id}),[]);
  }
  assert.equal(db.prepare("SELECT count(*) n FROM shrimp_trays WHERE status='ok'").get().n,3);
});

test('accept delayed exposures only before descent and with a flash command',t=>{
  const {db,macro,open}=create(t);
  for(const [pond,delay,flash] of [[1,7,true],[2,19,true],[3,6,false],[4,8,undefined]]){
    const {callback,tray}=open(pond);
    const data=JSON.parse(callback.result);
    const {ready}=db.prepare('SELECT ready FROM shrimp_sessions WHERE tray=?').get(tray);
    data.captured_at=new Date(1000*(ready+delay)).toISOString();
    data.flash_requested=flash;
    macro('shrimp-ai-result',{...callback,result:JSON.stringify(data)});
    const row=db.prepare('SELECT status FROM shrimp_trays WHERE id=?').get(tray);
    assert.equal(row.status,pond===1?'ok':'unclear');
    assert.equal(macro('shrimp-claim',{capture:callback.request_id}).length,pond===1?1:0);
  }
});
