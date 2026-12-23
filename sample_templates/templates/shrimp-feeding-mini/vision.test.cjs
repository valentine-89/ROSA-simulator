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
  parent.fetch=sandbox.fetch;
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
      image_url:'https://example.test/photo.jpg',leftover_level:2,shrimp_length_mm:85,
      disease_level:missingDisease?null:seconds===19?'Nghi ngờ đốm trắng':seconds===0?'Vỏ, "nhợt"\n#4'+ 'ố'.repeat(100):'Không thấy bất thường'};
    const note=state==='succeeded'?input.disease_level:null;
    const wire=seconds===0?'Vỏ nhợt 4'+'ố'.repeat(67):note||'';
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
    assert.equal(JSON.parse(rows[0].raw).disease_level,note);
    const binding={device:'IO2620001',pond:1,camera:'CAM01'};
    const latest=macro('shrimp-latest',{bindings:JSON.stringify([binding])})[0];
    const page=macro('shrimp-history-page',{...binding,anchor:0,skip:0})[0];
    for(const row of [rows[0],latest,page]){
      const raw=JSON.parse(row.raw);
      assert.equal(raw.disease_level,note);
      assert.equal(Object.hasOwn(raw,'disease_text'),false);
    }
    assert.deepEqual(calls,allowed?['N6,2,85,"'+wire+'"']:[]);
    if(allowed)assert(Buffer.byteLength(calls[0])<255);
  }
});

// Run the actual setup handlers with a parent that supplies the ROSA account context.
// The unbound iframe gets the same HTTP 409 as production. No live credentials or camera calls.
test('Sửa trang uses the account-bound request and saves the selected device and its camera together',async t=>{
  const vm=require('node:vm'),read=file=>fs.readFileSync(path.join(__dirname,file),'utf8');
  const source=read('setup_vi.html'),script=source.split('<script>').at(-1).split('</script>')[0];
  const devices={'IO265A@one':create(t),'IO265B@two':create(t)};
  const stored=id=>devices[id].db.prepare('SELECT api_key FROM system_ai_cameras').get().api_key;
  const calls=[];
  let failRead=false,expectedSync='farm';
  const parent={async fetch(url,options){
    if(url.startsWith('/api/backends')){
      const ioid=options.body?JSON.parse(options.body).ioid:url.split('=')[1];
      return Response.json({ioid,backends:[{name:'ket-qua-nha',config:{syncId:expectedSync,published:true,enabled:true,externalEnabled:false}}]});
    }
    const body=JSON.parse(options.body);
    const id=decodeURIComponent(url.split('/')[2]);
    calls.push([id,body.macro]);
    if(url==='/api/sample-dashboards/database')return Response.json({ok:true});
    if(failRead){failRead=false;return Response.json({error:'busy'},{status:503});}
    assert.equal(url,'/api/'+encodeURIComponent(id)+'/'+expectedSync+'/data');
    const {macro,...args}=body;
    return Response.json(devices[id].macro(macro,args));
  }};
  const element=()=>({dataset:{},value:'',textContent:'',append(){},setAttribute(){},replaceChildren(){},querySelector(){return element();}});
  const elements={};
  const document={getElementById:id=>elements[id]??=element(),createElement:element};
  const sandbox=vm.createContext({window:{parent,addEventListener(){}},document,AbortSignal,
    DashboardSetupBridge:{start({onInit}){onInit({config:{sessionId:'IO265A@one',syncId:'farm',title:'Trại',operator:'NV',
      sessions:[{title:'Ao',sessionId:'IO265A@one'}]},context:{},mode:'edit'});}},
    fetch:async()=>Response.json({code:'ACCOUNT_CONTEXT_CHANGED'},{status:409})});
  vm.runInContext(read('feeding.js'),sandbox);
  const {p,collect,addPond,sync}=vm.runInContext(script+'\n;({p:ponds[0],collect,addPond,sync})',sandbox);
  await p.ready;
  assert.equal(p.info.textContent,'');
  assert.equal(p.active.disabled,false);
  p.key.value='test-first';
  const first=await collect();
  assert.equal(stored('IO265A@one'),'test-first');
  assert(!JSON.stringify(first).includes('test-first'));
  p.device.value='IO265B@two';p.device.oninput();
  failRead=true;
  await p.device.onchange();
  assert.ok(p.info.textContent);
  p.key.value='test-second';
  const saved=await collect();
  assert.equal(saved.sessionId,'IO265B@two');
  assert.equal(saved.sessions[0].sessionId,saved.sessionId);
  assert.equal(stored('IO265A@one'),'test-first');
  assert.equal(stored('IO265B@two'),'test-second');
  assert.equal(p.key.value,'');
  assert(!JSON.stringify(saved).includes('test-second'));
  assert.deepEqual(calls.map(x=>x[1]),['shrimp-cameras','shrimp-camera-save','shrimp-cameras','shrimp-cameras','shrimp-camera-save']);
  await p.merge.onclick();
  assert.deepEqual(calls.at(-2),['sample-dashboards',undefined]);
  assert.equal(sync.value,'farm');
  const other=addPond({title:'Ao 2',sessionId:'IO265A@one'});
  await other.ready;
  sync.value=' ';sync.oninput();
  await assert.rejects(collect(),/SyncID/);
  const start=calls.length;
  expectedSync='other-farm';
  sync.value=' other-farm ';sync.oninput();sync.onchange();
  await Promise.all([p.ready,other.ready]);
  assert.equal((await collect()).syncId,expectedSync);
  assert.deepEqual(calls.slice(start),[['IO265B@two','shrimp-cameras'],['IO265A@one','shrimp-cameras']]);
  assert.equal(p.info.textContent+other.info.textContent,'');
});
test('a changed ROSA account is distinguished from an invalid device key',async()=>{
  const C=require('./feeding.js').cameras;
  const client=C.client({sessionId:'IO265A@one',syncId:'farm'},
    async()=>Response.json({code:'ACCOUNT_CONTEXT_CHANGED'},{status:409}));
  await assert.rejects(client.read(),/Phiên tài khoản/);
});

test('fresh setup binds the camera after import and publishes just the self callback once',async t=>{
  const {db,macro}=create(t);
  const vm=require('node:vm'),cfg={sessionId:'IO265Demo@demo',syncId:'farm'};
  const stored=JSON.parse(db.prepare('SELECT definition FROM system_backends').get().definition);
  const backend={...stored,config:{}},ioid='IO265Demo',calls=[];
  let selected=ioid,imported=false;
  const parent={Map,setTimeout(){},async fetch(url,o){
    const body=o.body&&JSON.parse(o.body);
    if(url==='/api/sample-dashboards/database'){
      assert.equal(body.mode,'merge');
      assert.equal(body.sessionId,cfg.sessionId);
      assert.equal(body.syncId,cfg.syncId);
      assert.equal(body.locale,'shrimp-feeding-vi');
      imported=true;
      return Response.json({ok:true});
    }
    if(body?.macro){
      assert.equal(url,'/api/IO265Demo%40demo/farm/data');
      if(!imported)return Response.json({error:'Database not found'},{status:404});
      const {macro:name,...args}=body;
      return Response.json(macro(name,args));
    }
    if(!body){
      assert.equal(url,'/api/backends?ioid='+ioid);
      return Response.json({ioid:selected,backends:[backend]});
    }
    assert.equal(url,'/api/backends');
    assert.equal(body.ioid,ioid);
    calls.push(body.action);
    if(body.action==='connect'){
      assert.equal(body.sessionId,cfg.sessionId);
      return Response.json({ioid});
    }
    assert.equal(body.name,'ket-qua-nha');
    if(body.action==='configure'){
      assert.deepEqual(body.config,{syncId:'farm',externalEnabled:false,enabled:true});
      backend.config=body.config;
    }else{
      assert.equal(body.action,'publish');
      backend.config.published=true;
    }
    return Response.json({ok:true});
  }};
  const io=JSON.parse(fs.readFileSync(path.join(__dirname,'shrimp-feeding-mini.iodata'),'utf8'));
  const obj=k=>io.io_objects.find(v=>v.ob_content===k).ob_value;
  const code=io.io_programs[0].io_n_list[0].n_content.replace(/"[^"]*"|\s+/g,m=>m.startsWith('"')?m:'');
  const requests=[],sandbox={window:{parent},TextEncoder,AbortSignal,crypto,fetch:async(url,o)=>{
    assert.equal(url,'https://iot.ioeasy.com/cmd/IO265Demo?apiKey=demo');
    const {cmd}=JSON.parse(o.body);
    requests.push(cmd);
    const reply={'P?':'CMD OK:','N1?':'AM OK: N1='+code,'#1001':obj('#1001'),'N1':'OK',
      '#801':obj('#801').replace('<<sessionid>>',cfg.sessionId).replace('<<syncid>>',cfg.syncId)};
    return Response.json({result:reply[cmd]});
  }};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'feeding.js'),'utf8'),sandbox);
  const C=sandbox.ShrimpFeeding.cameras;
  const setup={...cfg,cameraSetup:C.stageKeys(cfg,[{camera:'CAM01',key:'demo-key',enabled:1}])};
  assert.equal(macro('shrimp-cameras',{})[0].has_key,0);
  await C.finishSetup(setup);
  await C.finishSetup(setup);
  assert.equal(macro('shrimp-cameras',{})[0].has_key,1);
  assert.deepEqual(calls,['connect','configure','publish']);
  assert.equal(imported,true);
  assert.deepEqual(requests,['P?','#801','N1?','#1001','N1']);
  const client=C.client(cfg,parent.fetch);
  await client.enable(await client.read());
  assert.equal(calls.pop(),'connect');
  selected='IOother';
  await assert.rejects(client.enable(await client.read()),/kết nối/);
  selected=ioid;
  backend.config.published=false;
  backend.source+=' // customized';
  await assert.rejects(client.enable(await client.read()),/tùy chỉnh/);
  assert.equal(calls.filter(x=>x==='publish').length,1);
});
