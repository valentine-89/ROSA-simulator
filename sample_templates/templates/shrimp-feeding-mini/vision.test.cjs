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
  const params={ioid:'IO2620001',sync_id:'farm'};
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
  return {db,macro};
}
test('camera keys stay in SQLite, support rotation and guard the entire batch',t=>{
  const {db,macro}=create(t);
  const status=()=>macro('shrimp-cameras',{}),write=(...updates)=>macro('shrimp-camera-save',{updates:JSON.stringify(updates)});
  const edit=(camera,key,revision=1)=>({camera,key,revision});
  assert.deepEqual(status().map(x=>x.has_key),[0]);
  const initial=write(edit('CAM01','  demo-a '));
  assert.equal(initial[0].saved,1);
  assert.equal(initial[0].revision,2);
  assert.ok(!JSON.stringify([initial,status()]).includes('demo-'));
  for(const bad of [edit('CAM01','new'),edit('CAM09','missing'),edit('CAM01','x'.repeat(513),2)])
    assert.equal(write(bad)[0].saved,0);
  assert.equal(write(edit('CAM01','demo-a',2))[0].revision,2);
  assert.equal(write(edit('CAM01','new-a',2))[0].revision,3);
  const off=write({...edit('CAM01','',3),enabled:0,area:'Ao miền Tây'});
  assert.equal(off[0].enabled,0);assert.equal(off[0].has_key,1);
  assert.equal(write({...edit('CAM01','',4),enabled:1})[0].revision,5);
  db.prepare("UPDATE system_ai_cameras SET sync_id='elsewhere'").run();
  assert.deepEqual(status(),[]);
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
test('one backend saves each observation, sends N6 only once, honours flash, time, revision and operator edits',async t=>{
  for (const [delay,flash,state,age,rev,expected,seconds=17,missingDisease=false] of [
    [5,true,'succeeded',60,1,'ok',19],[5,true,'succeeded',12,1,'ok',17,true],[2,true,'succeeded',8,1,'ok',0],[18,true,'succeeded',19,1,'ok'],
    [19,true,'succeeded',20,1,'unclear'],[4,false,'succeeded',6,1,'unclear'],
    [3,true,'failed',7,1,'lost'],[3,true,'partial',8,1,'unclear'],
    [3,true,'succeeded',91,1,'ok'],[3,true,'succeeded',10,2,'ok']
  ]){
    const {db,macro}=create(t);
    const {source}=JSON.parse(db.prepare("SELECT definition FROM system_backends WHERE name='ket-qua-nha'").get().definition);
    const {default:deliver}=await import('data:text/javascript,'+encodeURIComponent(source));
    const ready=Math.floor(Date.now()/1000)-age;
    const input={request_id:randomUUID(),camera_id:'CAM01',camera_revision:rev,status:state,params:{c5:seconds,c6:ready},
      captured_at:new Date((ready+delay)*1000).toISOString(),flash_requested:flash,image_saved:true,
      image_url:'https://example.test/photo.jpg',items:Object.entries({leftover_level:2,shrimp_length_mm:85,disease_level:0})
        .filter(([code])=>!missingDisease||code!=='disease_level').map(([code,quantity])=>({code,quantity}))};
    const note=seconds===19?'Không phát hiện dấu hiệu bất thường':undefined;
    if(note)input.items.find(item=>item.code==='disease_level').text=note;
    input.items[0].text='Not a disease observation';
    // ROSA's database worker stringifies scalar bindings and acknowledges an empty result.
    const worker=(name,args)=>{
      const rows=macro(name,Object.fromEntries(Object.entries(args).map(([k,v])=>[k,String(v)])));
      return rows.length?rows:[{c1:'ok'}];
    };
    const calls=[],rosa={db:{macro:worker},iot:{command(alias,command,values){
      assert.equal(db.prepare("SELECT status FROM shrimp_trays").get().status,'ok');
      assert.equal(alias,'io');assert.equal(command,'nhan-nha');
      assert.deepEqual(Object.keys(values),['du','mm','benh']);
      const {command_template}=db.prepare('SELECT command_template FROM system_cmds WHERE cmd_id=? AND page_only=0').get(command);
      calls.push(command_template.replace(/<<(\w+)>>/g,(_,k)=>values[k]));
      return {accepted:true};
    }}};
    const allowed=expected==='ok'&&age<90&&rev===1;
    assert.equal((await deliver(input,rosa)).sent,allowed);
    assert.equal((await deliver(input,rosa)).sent,false);
    const rows=macro('shrimp-history',{device:'IO2620001',pond:1,camera:'CAM01'});
    assert.equal(rows.length,1);assert.equal(rows[0].feedSeconds,seconds);assert.equal(rows[0].status,expected);
    assert.equal(rows[0].image,input.image_url);
    assert.equal(macro('shrimp-correct',{pond:1,tray:rows[0].id,camera:'CAM01',device:'IO2620001',
      patch:'{"leftover_level":1}',expected:0,operator:'test',reason:'test'})[0].saved,1);
    assert.equal((await deliver(input,rosa)).sent,false);
    assert.equal(JSON.parse(rows[0].raw).disease_level,missingDisease?null:0);
    const binding={device:'IO2620001',pond:1,camera:'CAM01'};
    const latest=macro('shrimp-latest',{bindings:JSON.stringify([binding])})[0];
    const page=macro('shrimp-history-page',{...binding,anchor:0,skip:0})[0];
    for(const row of [rows[0],latest,page]){
      const raw=JSON.parse(row.raw);
      assert.equal(raw.disease_text,note);
      assert.equal(Object.hasOwn(raw,'disease_text'),!!note);
    }
    assert.deepEqual(calls,allowed?[missingDisease?'N6,2,85,-1':'N6,2,85,0']:[]);
  }
});
