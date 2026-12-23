'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const f=require('./feeding.js'),lab=require('./simulation.js'),sim=require('./simulator.cjs');
test('IO262 returns D9 results for the dashboard and ROSA callback only',()=>{
  const template=JSON.parse(fs.readFileSync(path.join(__dirname,'shrimp-feeding-mini.iodata'),'utf8'));
  const programs=template.io_programs.flatMap(group=>group.io_n_list);
  assert.deepEqual(programs.filter(p=>p.n_returncm).map(p=>Number(p.n_id)),[3,6]);
  for(const p of programs)assert.equal(p.n_returncm,/\bD9\b/.test(p.n_content),'N'+p.n_id);
});
test('a null gateway error never cancels the pending READ before IO telemetry arrives',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {p,data}=sample();
  f.observe(p,{...data,state:'TAM DUNG',stop:'ON',run:'POLLING'},true);
  const request=f.waitForIO(p,'READ',null,assert.fail);
  f.checkCommandReply(true,'{"result":"OK","error":null}');
  assert.equal(p.request,request);
  f.observe(p,{...data,state:'GOHOME',stop:'ON',run:'POLLING'},true);
  assert.equal(p.request,null);assert.equal(p.result,'Đang đọc nhá');
  assert.equal(p.stopped,true);
  t.mock.timers.tick(12000);
});
test('command replies distinguish IO refusal from an unconfirmed command',()=>{
  for(const text of ['OK','{"result":"OK"}','{"result":"AM OK: N1 started","error":null}'])
    assert.doesNotThrow(()=>f.checkCommandReply(true,text));
  for(const text of ['{"result":"BUSY","error":null}','{"error":"ERR_IO_BUSY"}'])
    assert.throws(()=>f.checkCommandReply(true,text),{rejected:true,message:'IO đang bận.'});
  for(const text of ['{"result":"INVALID","error":null}','{"result":"OK","error":"ERR_AUTHENTICATION_FAILED"}','AM FAIL: #21','LOCK'])
    assert.throws(()=>f.checkCommandReply(true,text),{rejected:true});
  assert.throws(()=>f.checkCommandReply(false,'{"result":"OK","error":null}'),{rejected:true});
  for(const text of ['{"error":"ERR_COMMAND_TIMEOUT"}','{"result":null,"error":null}',''])
    assert.throws(()=>f.checkCommandReply(true,text),error=>!error.rejected);
});
function sample(id=1){
  const s=lab.seed(),p={id},data=sim.payload(s,s.ponds[id-1].io);
  f.observe(p,data,true);
  return {s,p,data,base:{cfg:p.cfg,stopped:p.stopped}};
}
test('four Mini controllers report independent channels, including zero',()=>{
  const {p,data}=sample();
  assert.ok(p.ready);assert.equal(p.cfg.seconds,17);
  f.observe(p,{...data,T:'21.0'},true);
  assert.equal(p.cfg.seconds,21);
  assert.equal(sample(3).data.T,19);assert.equal(sample(4).data.T,0);
  f.observe(p,{...data,T:undefined},true);
  assert.equal(p.cfg.seconds,null);assert.ok(!p.ready);
  const zero=sample(4).p;
  assert.equal(zero.cfg.seconds,0);assert.ok(zero.ready);
});
test('each card expires after three missed N9 reports and ignores cached or unrelated updates',()=>{
  const {data,p}=sample(),at=Date.now();
  const a={fields:{},at:0,beat:0},b={fields:{},at:0,beat:0};
  const receive=(src,value,stamp,now)=>{
    f.mergeTelemetry(src,value,stamp,now);
    f.observe(p,src.fields,f.fresh(src,now));
    return p.live;
  };
  assert.equal(receive(a,data,undefined,at),false);
  assert.equal(receive(a,data,at,at),true);
  assert.equal(receive(a,{feed:77},at+90000,at+90000),true);
  assert.equal(receive(b,data,at+90000,at+90000),true);
  assert.equal(f.fresh(a,at+119999),true);
  assert.equal(receive(a,data,at+120000,at+120000),false);
  assert.equal(f.fresh(b,at+120000),true);
  assert.equal(p.ready,false);
  assert.equal(p.hasSettings,true);
  for(const op of ['READ','STOP','RESUME','SET'])assert.equal(f.canIssue(p,op),false);
  assert.equal(receive(a,{now:data.now+1},at+10,at+120001),false);
  assert.equal(receive(a,{now:data.now+1},at+120001,at+120001),true);
  assert.equal(receive(a,{Link:'OFF'},at+120002,at+120002),false);
  assert.equal(receive(a,{Link:'ON',now:data.now+2},at+120003,at+120003),true);
  assert.equal(receive(a,data,at+9999999,at+300000),false);
});
test('settings remain available for inspection when a Mini stops sending telemetry',()=>{
  const {p,data,base}=sample();
  f.observe(p,data,false);
  assert.equal(p.hasSettings,true);assert.equal(p.ready,false);
  assert.equal(p.cfg.seconds,17);assert.equal(p.cfg.down,base.cfg.down);
  assert.throws(()=>f.command(p,'SET',base,{...p.cfg,down:2640}));
  f.observe(p,{T:17},true);
  assert.equal(p.hasSettings,false);assert.equal(f.canIssue(p,'SET'),false);
  f.observe(p,data,true);
  assert.equal(p.hasSettings,true);assert.equal(f.canIssue(p,'SET'),true);
  assert.match(f.command(p,'SET',base,{...p.cfg,down:2640}),/^N3,"SET",.*?,2640,3$/);
});
test('stale, incomplete, uncommissioned or changed device cannot accept a draft',()=>{
  const {p,data,base}=sample();
  for(const changes of [{ready:''},{feed:undefined},{Link:'OFF'},{T:'2.7'},{T:23}]){
    f.observe(p,{...data,...changes},true);
    assert.equal(p.ready,false);
    assert.throws(()=>f.command(p,'STOP',base));
  }
  f.observe(p,data,false);assert.ok(!p.ready);
  f.observe(p,{...data,T:19},true);
  assert.throws(()=>f.command(p,'SET',base,{...p.cfg,seconds:18}));
});
test('missing acknowledgement releases only its own request and never applies a draft',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {p,data,base}=sample(),cfg={...p.cfg,down:2777};
  let expired=0;
  f.waitForIO(p,'SET',cfg,()=>expired++);
  f.observe(p,data,true);
  assert.throws(()=>f.command(p,'SET',base,cfg));
  t.mock.timers.tick(12000);
  assert.equal(expired,1);assert.equal(p.request,null);assert.equal(p.cfg.down,base.cfg.down);
  assert.equal(p.result,undefined);assert.match(f.command(p,'SET',base,cfg),/,2777,3$/);
});
test('pause can preempt SET, even if the original timeout or acknowledgement arrives later',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {p,data,base}=sample(),cfg={...p.cfg,down:2777};
  f.waitForIO(p,'SET',cfg,assert.fail);
  t.mock.timers.tick(1000);
  assert.equal(f.command(p,'STOP',base),'N3,"STOP"');
  const pause=f.waitForIO(p,'STOP',null,assert.fail);
  assert.throws(()=>f.command(p,'STOP',base));
  f.observe(p,{...data,down:2777},true);
  t.mock.timers.tick(11000);
  assert.equal(p.request,pause);assert.equal(p.result,undefined);
  f.observe(p,{...data,stop:'ON',run:'POLLING',state:'TAM DUNG',down:2777},true);
  t.mock.timers.tick(1000);
  assert.equal(p.request,null);assert.equal(p.result,'IO đã áp dụng');
});
test('camera edits skip empty fields and preserve a stored key on disable',()=>{
  const inputs=['  demo-one  ','',''].map((value,i)=>({value,dataset:{camera:f.cameras.cameraId(i)}}));
  const edits=f.cameras.edits(inputs,[{enabled:1},{enabled:1},{enabled:0}],
    [{checked:true},{checked:false},{checked:false}],['A','B','C']);
  assert.deepEqual(edits,[{camera:'CAM01',key:'demo-one',enabled:1,area:'A'},{camera:'CAM01',key:'',enabled:0,area:'B'}]);
  inputs[2].value='demo-one';
  assert.throws(()=>f.cameras.edits(inputs),/khóa riêng/);
});
test('threshold travels through SET and L1, independently of tray frequency and other ponds',()=>{
  const {s,p,base,data}=sample();
  assert.equal(data.L1,3);
  const cfg={...p.cfg,reduceAfter:5};
  const command=f.command(p,'SET',base,cfg);
  assert.equal(command,'N3,"SET",17,60,70,300,4,1780268400,1780311600,2000,5');
  for(const reduceAfter of [null,0,-1,1.5,1441])assert.throws(()=>f.command(p,'SET',base,{...cfg,reduceAfter}));
  p.request={action:'SET',cfg};
  f.observe(p,data,true);
  assert.ok(p.request);
  s.live=true;
  assert.ok(sim.accept(s,{ioid:s.ponds[0].ioid,command}));
  f.observe(p,sim.payload(s,'A'),true);
  assert.equal(p.request,null);
  assert.equal(p.cfg.reduceAfter,5);
  assert.equal(p.cfg.every,4);
  assert.equal(sim.payload(s,'B').L1,3);
});
test('a Mini without L1 still uses the previous SET and cannot edit the threshold',()=>{
  const {p,data}=sample();
  delete data.L1;
  f.observe(p,data,true);
  const base={cfg:p.cfg,stopped:p.stopped};
  assert.equal(p.cfg.reduceAfter,null);
  assert.equal(f.command(p,'SET',base,p.cfg),'N3,"SET",17,60,70,300,4,1780268400,1780311600,2000');
  assert.throws(()=>f.command(p,'SET',base,{...p.cfg,reduceAfter:5}));
});
test('only consecutive level 1 readings use the configured threshold, without a disease report',()=>{
  for(const limit of [1,2,3,5,1440]){
    const {s}=sample(),pond=s.ponds[0];
    pond.cfg.reduceAfter=limit;
    const send=level=>assert.ok(sim.accept(s,{ioid:pond.ioid,command:'N6,'+level+',85,""'}));
    const repeat=n=>{for(let i=0;i<n;i++)send(1);};
    repeat(limit-1);send(0);repeat(limit-1);
    assert.equal(pond.cfg.seconds,17);
    send(1);
    assert.equal(pond.cfg.seconds,16);
    assert.equal(pond.streak,0);
    repeat(limit);send(2);send(3);
    assert.equal(pond.cfg.seconds,12);
    send(0);send(0);
    assert.equal(pond.cfg.seconds,13);
  }
});
test('Unix start and end go through SET, simulator and telemetry',()=>{
  const {s,p,base,data}=sample();
  assert.equal(data.ready,'MINI4');
  assert.equal(data.start,1780268400);
  s.live=true;
  const cfg={...p.cfg,start:'0605',end:'1830'};
  const command=f.command(p,'SET',base,cfg);
  assert.equal(command,'N3,"SET",17,60,70,300,4,1780268700,1780313400,2000,3');
  assert.ok(sim.accept(s,{ioid:s.ponds[0].ioid,command}));
  const result=sim.payload(s,'A');
  assert.equal(result.start,1780268700);assert.equal(result.end,1780313400);
  p.request={action:'SET',cfg};
  f.observe(p,{...result,start:'1780268700',end:'1780313400',next:1780282920},true);
  assert.equal(p.request,null);assert.equal(f.time(p.next),'10:02');
  assert.equal(f.time(p.cfg.start),'06:05');assert.equal(f.time(p.cfg.end),'18:30');
  assert.equal(f.hhmm('0000'),'0000');
  for(const start of ['0600',605,'0660',21600,null]){
    f.observe(p,{...result,start},true);assert.equal(p.ready,false);
  }
});
test('one clock per IO across local midnights, the last slot and different time zones',()=>{
  const {p,data,base}=sample();
  for(const tz of [-5,0,7,9]){
    const start=1780272000-tz*3600; // 00:00 local on 1 June
    const row={...data,tz:String(tz),now:start+28800,start:start+21600,end:start+64800,next:start+64800};
    f.observe(p,row,true);
    assert.equal(p.next,'0600');
    assert.equal(f.command(p,'SET',base,p.cfg).split(',')[7],String(start+21600));
    assert.equal(p.cfg.end,'1800');
    assert.equal(f.command(p,'SET',base,{...p.cfg,end:'1815'}).split(',')[8],String(start+65700));
    f.observe(p,{...row,now:start+86400,run:'POLLING'},true);
    assert.equal(f.command(p,'SET',base,p.cfg).split(',')[8],String(start+86400+64800));
  }
});
test('older devices and incomplete timestamp telemetry cannot receive a new schedule',()=>{
  const {p,data,base}=sample();
  for(const bad of [{ready:'MINI3',end:'1800'},{end:1800},{now:0},{tz:null},{end:1780311600000}]){
    f.observe(p,{...data,...bad},true);
    assert.equal(p.ready,false);
    assert.throws(()=>f.command(p,'SET',base,base.cfg));
  }
  f.observe(p,{...data,ready:'MINI2',start:21600,end:64800},true);
  assert.equal(p.ready,false);
  assert.throws(()=>f.command(p,'SET',base,base.cfg));
});
test('a SET requires matching IO telemetry before being shown as applied',()=>{
  const {p,s,base,data}=sample(3),cfg={...p.cfg,seconds:18};
  const command=f.command(p,'SET',base,cfg);
  assert.equal(command,'N3,"SET",18,60,70,300,8,1780267200,1780311600,2200,3');
  assert.equal(sim.accept(s,{ioid:s.ponds[p.id-1].ioid,command}),true);
  assert.equal(sim.accept(s,{ioid:s.ponds[p.id-1].ioid,command}),false);
  p.request={action:'SET',cfg};
  f.observe(p,data,true);assert.ok(p.request);assert.equal(p.cfg.seconds,19);
  lab.advance(s,300);f.observe(p,sim.payload(s,'C'),true);
  assert.equal(p.cfg.seconds,18);assert.equal(p.request,null);
  assert.equal(s.ponds[0].cfg.seconds,17);
});
test('camera observations, correction, late AI, scoped history and non-destructive SQL install',()=>{
  const db=new DatabaseSync(':memory:');
  const sql=fs.readFileSync(path.join(__dirname,'install.sql'),'utf8');
  db.exec(sql);
  const scope={sync_id:'farm',pond:1,device:'IO2620001',camera:'CAM01'};
  function run(name,args={}){
    const {source}=db.prepare('SELECT source FROM system_macros WHERE name=?').get(name);
    const params={...scope,...args};
    let rows;
    for(const statement of source.split(';').filter(x=>x.trim())){
      const query=db.prepare(statement);
      query.setAllowUnknownNamedParameters(true);
      rows=query.all(params);
    }
    return rows;
  }
  const first={capture:'abc',taken:1200,status:'lost',observation:'{"seconds":17,"raw":{}}'};
  assert.equal(run('shrimp-observe',first)[0].saved,1);
  assert.equal(run('shrimp-observe',first)[0].saved,0);
  const edit={tray:1,expected:0,patch:'{"leftover_level":0}',operator:'A',reason:'Đã kiểm'};
  assert.equal(run('shrimp-correct',{...edit,patch:'{"disease_level":5}'})[0].saved,0);
  assert.equal(run('shrimp-correct',edit)[0].saved,1);
  assert.equal(run('shrimp-correct',{...edit,patch:'{}'})[0].saved,0);
  const late={...first,status:'ok',observation:'{"seconds":15,"raw":{"leftover_level":3,"shrimp_length_mm":85,"disease_level":"Nghi ngờ đốm trắng"}}'};
  assert.equal(run('shrimp-observe',late)[0].saved,1);
  db.exec(sql);
  const [r]=run('shrimp-history');
  assert.equal(r.revision,2);assert.equal(r.feedSeconds,17);
  assert.equal(JSON.parse(r.raw).leftover_level,3);
  assert.equal(JSON.parse(r.patch).leftover_level,0);assert.equal(JSON.parse(r.edits).length,1);
  for(const other of [{pond:2},{sync_id:'other'},{camera:'CAM03'},{device:'IO2620002'}])assert.equal(run('shrimp-history',other).length,0);
  for(let i=1;i<=15;i++)run('shrimp-observe',{...first,taken:1200+i,capture:String(i)});
  assert.equal(run('shrimp-history').length,13);
  const page=(skip,anchor=0,params={})=>run('shrimp-history-page',{skip,anchor,...params});
  const firstPage=page(0),anchor=firstPage[0].anchorId;
  assert.equal(firstPage.length,10);assert.equal(firstPage[0].total,16);
  assert.equal(anchor,16);assert.equal(firstPage[9].id,7);
  assert.equal(page(10,anchor).at(-1).id,1);
  assert.equal(page(20,anchor).length,0);
  for(const params of [{device:'IO2620002'},{camera:'CAM02'},{sync_id:'other'},{pond:2}])
    assert.equal(page(0,0,params).length,0);
  run('shrimp-observe',{...first,capture:'concurrent',taken:1215});
  assert.deepEqual(page(10,anchor).map(x=>x.id),[6,5,4,3,2,1]);
  assert.equal(page(0)[0].id,17);
  assert.equal(page(0)[0].total,17);
  db.exec('DELETE FROM shrimp_trays WHERE id=17');
  const previous={...edit,expected:2,patch:'{}',reason:''};
  assert.equal(run('shrimp-correct',{...previous,reason:'a'.repeat(151)})[0].saved,0);
  assert.equal(run('shrimp-correct',{...previous,device:'IO2620002'})[0].saved,0);
  assert.equal(run('shrimp-correct',previous)[0].saved,1);
  assert.equal(run('shrimp-correct',previous)[0].saved,0);
  const earlier=run('shrimp-history')[1];
  assert.equal(run('shrimp-correct',{...edit,tray:earlier.id,expected:earlier.revision,reason:'  '})[0].saved,1);
  const [recent,changed]=run('shrimp-history');
  assert.equal(recent.revision,0);assert.equal(changed.revision,1);
  assert.equal(JSON.parse(changed.patch).leftover_level,0);
  assert.equal(JSON.parse(changed.edits)[0].reason,'');
  assert.equal(JSON.parse(r.edits)[0].reason,'Đã kiểm');
  assert.equal(run('shrimp-latest',{bindings:JSON.stringify([scope])})[0].at,1215);
  db.close();
});

test('a single depth value passes unchanged through N3 and the IO echo for each pond',()=>{
  for(const id of [1,2,3,4]){
    const {p,base,s}=sample(id);
    const down=2450+id;
    const command=f.command(p,'SET',base,{...p.cfg,down});
    assert.equal(command.split(',')[9],String(down));
    s.live=true;
    assert.equal(sim.accept(s,{ioid:s.ponds[p.id-1].ioid,command}),true);
    assert.equal(sim.payload(s,s.ponds[id-1].io).down,down);
    for(const other of s.ponds.filter(q=>q.id!==id))assert.notEqual(other.cfg.down,down);
    for(const invalid of [0,1.25,-1,p.cfg.downMax+1]){
      assert.throws(()=>f.command(p,'SET',base,{...p.cfg,down:invalid}));
    }
  }
});

test('HOME timeout shows a warning without locking manual settings or stop',()=>{
  const {p,data}=sample();
  f.observe(p,{...data,state:'HOME TIMEOUT'},true);
  assert.equal(p.phase,'Chưa về HOME');assert.equal(p.stopped,false);
  assert.ok(f.canIssue(p,'SET'));assert.ok(f.canIssue(p,'STOP'));
});

test('one feeding state and short schedules reach the dashboard',()=>{
  const {p,data}=sample();
  f.observe(p,{...data,period:60,state:'DANG RAI'},true);
  assert.equal(p.phase,'Đang rải');
  assert.ok(p.ready);
});

test('each pond has its own device, with no dashboard slot encoded in the IO command',()=>{
  assert.equal(f.devices({sessionId:'IO262abcd@abc'}).length,1);
  const sessions=Array.from({length:8},(_,i)=>({title:'Ao '+i,sessionId:'IO262000'+i+'@test'}));
  f.checkDevices(sessions);
  assert.throws(()=>f.checkDevices([...sessions,{title:'Ao X',sessionId:'io2620001@other'}]),/IO riêng/);
  const {p,base}=sample();p.id=8;
  assert.equal(f.command(p,'STOP',base),'N3,"STOP"');
});

test('setup offers a per-device merge only for a missing simulator database or missing macro',async t=>{
  const client=f.cameras.client({sessionId:'IO262test@simulate',syncId:'SIM_SYNC'});
  for(const [error,missing] of [['IoData database for IO262test was not found.',true],['Macro "shrimp-cameras" not found.',true],['Invalid credentials',false]]){
    t.mock.method(globalThis,'fetch',async()=>({ok:false,status:400,json:async()=>({error})}));
    await assert.rejects(client.read(),e=>Boolean(e.missing)===missing);
    t.mock.restoreAll();
  }
});

test('manual tray read while OFF waits for real IO activity, saves an observation and preserves the schedule switch',()=>{
  const {s,p}=sample();
  const pond=s.ponds[0],send=command=>sim.accept(s,{ioid:pond.ioid,command});
  assert(send('N3,"STOP"'));
  const sync=()=>f.observe(p,sim.payload(s,'A'),true);
  sync();
  const initial={...pond.cfg},cfg={...p.cfg},base={cfg,stopped:true},count=pond.count;
  assert.equal(p.stopped,true);assert.equal(p.program,'IDLE');
  const read=f.command(p,'READ',base);
  assert.equal(read,'N3,"READ"');
  p.request={action:'READ'};
  sync();assert(p.request);
  assert(send(read));assert(!send(read));
  sync();assert(!p.request);assert(p.trayBusy);assert(!f.canIssue(p,'RESUME'));
  lab.advance(s,31);sync();
  assert(pond.last.photo.flash);assert.equal(pond.count,count);
  assert.equal(p.stopped,true);assert(!p.trayBusy);assert(!pond.run);
  assert(send('N6,2,85,"Nghi ngờ đốm trắng"'));assert.deepEqual(pond.cfg,initial);sync();assert.deepEqual(p.cfg,cfg);
  assert(f.canIssue(p,'RESUME'));assert(f.canIssue(p,'READ'));
  assert.equal(lab.telemetry(s,'A').O102,cfg.down);
});
test('manual read never overlaps feeding or blocks OFF',()=>{
  const {p,data}=sample();
  f.observe(p,{...data,state:'DANG RAI'},true);
  assert(!f.canIssue(p,'READ'));assert(f.canIssue(p,'STOP'));
  p.request={action:'READ'};
  assert(f.canIssue(p,'STOP'));
  p.request={action:'STOP'};f.observe(p,{...data,stop:'ON',run:'RUNNING'},true);
  assert(p.request);
  f.observe(p,{...data,stop:'ON',run:'POLLING',state:'TAM DUNG'},true);
  assert(!p.request);
});

test('time inputs stay local to the IO and stop is exclusive, even before the next daily rebase',()=>{
  const {p,base,data}=sample();
  const midnight=1780246800;
  const config={...p.cfg,start:'0015',end:'1800'};
  assert.equal(f.command(p,'SET',base,config).split(',')[7],String(midnight+900));
  for(const [at,open] of [[899,false],[900,true],[64799,true],[64800,false],[86400+900,true]]){
    f.observe(p,{...data,start:midnight+900,end:midnight+64800,now:midnight+at},true);
    assert.equal(p.inWindow,open);
    assert.equal(f.time(p.cfg.start),'00:15');
  }
});

test('daily schedule only, with both Unix times built on the dashboard and no overnight window',()=>{
  const {p,base,data}=sample(),day=1780246800,now=day+86400+7*3600;
  f.observe(p,{...data,now,next:now+300,start:day+21600,end:day+64800},true);
  assert.equal(p.inWindow,true);
  assert.equal(p.next,'0705');
  const set=(start,end)=>f.command(p,'SET',base,{...p.cfg,start,end});
  assert.deepEqual(set('0600','1800').split(',').slice(7,9),['1780354800','1780398000']);
  assert.throws(()=>set('1800','0600'),/giờ/);
  assert.throws(()=>set('0600','0600'),/giờ/);
});
