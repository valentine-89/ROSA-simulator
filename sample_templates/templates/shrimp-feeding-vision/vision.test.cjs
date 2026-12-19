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
test('camera keys stay in SQLite, support rotation and guard the entire batch',t=>{
  const {db,macro}=create(t);
  const status=()=>macro('shrimp-cameras',{}),write=(...updates)=>macro('shrimp-camera-save',{updates:JSON.stringify(updates)});
  const edit=(camera,key,revision=1)=>({camera,key,revision});
  assert.deepEqual(status().map(x=>x.has_key),[0,0,0,0]);
  const initial=write(edit('CAM01','  demo-a '),edit('CAM03','demo-c'));
  assert.equal(initial[0].saved,2);
  assert.deepEqual(initial.map(x=>x.has_key),[1,0,1,0]);
  assert.deepEqual(initial.map(x=>x.revision),[2,1,2,1]);
  assert.ok(!JSON.stringify([initial,status()]).includes('demo-'));
  const valid=edit('CAM02','demo-b');
  for(const bad of [edit('CAM01','new'),edit('CAM09','missing'),edit('CAM04',' '),edit('CAM04','demo-b'),
    edit('CAM02','dup'),edit('CAM04','demo-a'),edit('CAM04','x'.repeat(513))]){
    assert.equal(write(valid,bad)[0].saved,0);
    assert.equal(status()[1].has_key,0);
  }
  assert.equal(write(edit('CAM01','demo-a',2))[0].revision,2);
  assert.equal(write(edit('CAM01','new-a',2))[0].revision,3);
  const off=write({...edit('CAM03','',2),enabled:0,area:'Ao miền Tây'});
  assert.equal(off[2].saved,1);assert.equal(off[2].enabled,0);assert.equal(off[2].revision,3);
  assert.equal(off[2].area_name,'Ao miền Tây');assert.equal(off[2].has_key,1);
  assert.equal(write({...edit('CAM03','',3),enabled:1})[2].revision,4);
  assert.equal(write({...edit('CAM02',''),enabled:7})[1].saved,0);
  db.prepare("UPDATE system_ai_cameras SET sync_id='elsewhere' WHERE camera_id='CAM04'").run();
  assert.equal(write(valid,edit('CAM04','demo-d'))[0].saved,0);
  assert.deepEqual(status().map(x=>x.camera_id),['CAM01','CAM02','CAM03']);
  assert.deepEqual(db.prepare('SELECT api_key FROM system_ai_cameras ORDER BY camera_id').all().map(x=>x.api_key),['new-a','','demo-c','']);
});
test('only setup supplies camera changes, bound to one dashboard load and current revisions',async t=>{
  const {db,macro}=create(t);
  const scope={sessionId:'IOtest@simulate',syncId:'farm'};
  const parent={Map,setTimeout(){}};
  const sandbox={window:{parent},crypto:{randomUUID},AbortSignal,fetch:async(url,{body})=>{
    assert.equal(url,'/api/IOtest%40simulate/farm/data');
    const {macro:name,...args}=JSON.parse(body);
    const rows=macro(name,args);
    return {ok:true,json:async()=>rows};
  }};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(__dirname,'feeding.js'),'utf8'),sandbox);
  const C=sandbox.ShrimpFeeding.cameras;
  const stage=edit=>({...scope,cameraSetup:C.stageKeys(scope,[{camera:'CAM01',...edit}])});
  const read=()=>({...db.prepare("SELECT api_key,enabled,revision FROM system_ai_cameras WHERE camera_id='CAM01'").get()});
  const fresh=stage({key:'demo-key',enabled:1});
  assert(!JSON.stringify(fresh).includes('demo-key'));
  await C.finishSetup({...fresh,syncId:'wrong'});
  assert.equal(read().api_key,'');
  await C.finishSetup(fresh);
  const disable=stage({key:'',enabled:0,revision:2});
  await C.finishSetup(disable);
  await C.finishSetup(fresh);
  assert.deepEqual(read(),{api_key:'demo-key',enabled:0,revision:3});
  await assert.rejects(C.finishSetup(stage({key:'demo-stale',revision:2})),/Thiết lập/);
  assert.equal(read().api_key,'demo-key');
  await C.finishSetup(stage({key:'demo-new',enabled:0,revision:3}));
  assert.deepEqual(read(),{api_key:'demo-new',enabled:0,revision:4});
});
test('four callbacks on the same IO save first, then emit one compact copy per pond',async t=>{
  const {db,macro,open}=create(t),all=[1,2,3,4].map(open);
  const {source}=JSON.parse(db.prepare("SELECT definition FROM system_backends WHERE name='gui-nha'").get().definition);
  const {default:deliver}=await import('data:text/javascript,'+encodeURIComponent(source));
  const calls=[];
  const rosa={db:{macro},iot:{command(alias,command,values){
    assert.equal(alias,'io');
    assert.equal(command,'nhan-nha');
    assert.deepEqual(Object.keys(values),['ao','du','mm','benh']);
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
  assert.deepEqual(calls,['N72,4,3,85,0','N72,3,2,85,0','N72,2,1,85,0','N72,1,0,85,0']);
});
test('manual review, new camera revision and expiry invalidate a pending copy without erasing history',t=>{
  const {db,macro,open}=create(t);
  for(const pond of [1,2,3]){
    const {tray,callback}=open(pond);
    macro('shrimp-ai-result',callback);
    if(pond===1)assert.equal(macro('shrimp-correct',{pond,tray,camera:'CAM01',device:'IO123abcd',
      patch:'{"leftover_level":2}',expected:0,operator:'test',reason:'test'})[0].saved,1);
    if(pond===2)assert.equal(macro('shrimp-camera-save',{updates:JSON.stringify([{camera:'CAM02',revision:1,key:'different'}])})[1].revision,2);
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
