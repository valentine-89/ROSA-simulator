'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
const f=require('./feeding.js'),lab=require('./simulation.js'),sim=require('./simulator.cjs');
function sample(id=1){
  const s=lab.seed(),p={id},data=sim.payload(s,'A');
  f.observe(p,data,true);
  return {s,p,data,base:{cfg:p.cfg,rev:p.rev,stopped:p.stopped}};
}
test('a single IO reports four independent channels, including zero',()=>{
  const {p,data}=sample();
  assert.ok(p.ready);assert.equal(p.cfg.seconds,17);
  f.observe(p,{...data,P1_T:'21.0'},true);
  assert.equal(p.cfg.seconds,21);
  assert.equal(data.P3_T,19);assert.equal(data.P4_T,0);
  f.observe(p,{...data,P1_T:undefined},true);
  assert.equal(p.cfg.seconds,null);assert.ok(!p.ready);
  const zero=sample(4).p;
  assert.equal(zero.cfg.seconds,0);assert.ok(zero.ready);
});
test('stale, incomplete, uncommissioned or changed device cannot accept a draft',()=>{
  const {p,data,base}=sample();
  for(const changes of [{P1_ready:''},{P1_feed:undefined},{Link:'OFF'},{P1_T:'2.7'},{P1_rev:'foo'},{P1_T:23}]){
    f.observe(p,{...data,...changes},true);
    assert.equal(p.ready,false);
    assert.throws(()=>f.command(p,'STOP',base));
  }
  f.observe(p,data,false);assert.ok(!p.ready);
  f.observe(p,{...data,P1_T:19},true);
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
  assert.equal(p.result,undefined);assert.match(f.command(p,'SET',base,cfg),/,2777$/);
});
test('pause can preempt SET, even if the original timeout or acknowledgement arrives later',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {p,data,base}=sample(),cfg={...p.cfg,down:2777};
  f.waitForIO(p,'SET',cfg,assert.fail);
  t.mock.timers.tick(1000);
  assert.equal(f.command(p,'STOP',base),'N63,1,"STOP",1');
  const pause=f.waitForIO(p,'STOP',null,assert.fail);
  assert.throws(()=>f.command(p,'STOP',base));
  f.observe(p,{...data,P1_rev:2,P1_down:2777},true);
  t.mock.timers.tick(11000);
  assert.equal(p.request,pause);assert.equal(p.result,undefined);
  f.observe(p,{...data,P1_rev:3,P1_stop:'ON',P1_down:2777},true);
  t.mock.timers.tick(1000);
  assert.equal(p.request,null);assert.equal(p.result,'IO đã áp dụng');
});
test('camera edits skip empty fields and preserve a stored key on disable',()=>{
  const inputs=['  demo-one  ','',''].map((value,i)=>({value,dataset:{camera:f.cameras.cameraId(i)}}));
  const edits=f.cameras.edits(inputs,[{enabled:1},{enabled:1},{enabled:0}],
    [{checked:true},{checked:false},{checked:false}],['A','B','C']);
  assert.deepEqual(edits,[{camera:'CAM01',key:'demo-one',enabled:1,area:'A'},{camera:'CAM02',key:'',enabled:0,area:'B'}]);
  inputs[2].value='demo-one';
  assert.throws(()=>f.cameras.edits(inputs),/khóa riêng/);
});
test('a SET requires newer matching IO telemetry before being shown as applied',()=>{
  const {p,s,base,data}=sample(3),cfg={...p.cfg,seconds:18};
  const command=f.command(p,'SET',base,cfg);
  assert.equal(command,'N63,3,"SET",1,18,60,70,300,8,20400,64800,2200');
  assert.equal(sim.accept(s,{ioid:'IOPROA',command}),true);
  assert.equal(sim.accept(s,{ioid:'IOPROA',command}),false);
  p.request={rev:1,action:'SET',cfg};
  f.observe(p,data,true);assert.ok(p.request);assert.equal(p.cfg.seconds,19);
  lab.advance(s,300);f.observe(p,sim.payload(s,'A'),true);
  assert.equal(p.cfg.seconds,18);assert.equal(p.request,null);
  assert.equal(s.ponds[0].cfg.seconds,17);
});
test('camera observations, correction, late AI, scoped history and non-destructive SQL install',()=>{
  const db=new DatabaseSync(':memory:');
  const sql=fs.readFileSync(path.join(__dirname,'install.sql'),'utf8');
  db.exec(sql);
  const scope={sync_id:'farm',pond:2,device:'IOPROA',camera:'CAM02'};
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
  const late={...first,status:'ok',observation:'{"seconds":15,"raw":{"leftover_level":3,"shrimp_length_mm":85,"disease_level":0}}'};
  assert.equal(run('shrimp-observe',late)[0].saved,1);
  db.exec(sql);
  const [r]=run('shrimp-history');
  assert.equal(r.revision,2);assert.equal(r.feedSeconds,17);
  assert.equal(JSON.parse(r.raw).leftover_level,3);
  assert.equal(JSON.parse(r.patch).leftover_level,0);assert.equal(JSON.parse(r.edits).length,1);
  for(const other of [{pond:1},{sync_id:'other'},{camera:'CAM03'},{device:'IOPROB'}])assert.equal(run('shrimp-history',other).length,0);
  for(let i=1;i<=15;i++)run('shrimp-observe',{...first,taken:1200+i,capture:String(i)});
  assert.equal(run('shrimp-history').length,13);
  assert.equal(run('shrimp-correct',{...edit,expected:2,patch:'{}'})[0].saved,0);
  assert.equal(run('shrimp-latest',{bindings:JSON.stringify([scope])})[0].at,1215);
  db.close();
});

test('a single depth value passes unchanged through N63 and the IO echo for each pond',()=>{
  for(const id of [1,2,3,4]){
    const {p,base,s}=sample(id);
    const down=2450+id;
    const command=f.command(p,'SET',base,{...p.cfg,down});
    assert.equal(command.split(',').at(-1),String(down));
    s.live=true;
    assert.equal(sim.accept(s,{ioid:'IOPROA',command}),true);
    assert.equal(sim.payload(s,'A')['P'+id+'_down'],down);
    for(const other of s.ponds.filter(q=>q.id!==id))assert.notEqual(other.cfg.down,down);
    for(const invalid of [0,1.25,-1,p.cfg.downMax+1]){
      assert.throws(()=>f.command(p,'SET',base,{...p.cfg,down:invalid}));
    }
  }
});

test('HOME timeout shows a warning without locking manual settings or stop',()=>{
  const {p,data}=sample();
  f.observe(p,{...data,P1_state:'HOME TIMEOUT'},true);
  assert.equal(p.phase,'Chưa về HOME');assert.equal(p.stopped,false);
  assert.ok(f.canIssue(p,'SET'));assert.ok(f.canIssue(p,'STOP'));
});

test('one feeding state and short schedules reach the dashboard',()=>{
  const {p,data}=sample();
  f.observe(p,{...data,P1_period:60,P1_state:'DANG RAI'},true);
  assert.equal(p.phase,'Đang rải');
  assert.ok(p.ready);
});
