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

test('waterline and winding scale convert depth to the absolute STEP1 position once',()=>{
  const cal={water:1000,scale:20};
  assert.equal(f.depthCm(2456,cal),72.8);
  assert.equal(f.downPulses(72.8,cal,6000),2456);
  assert.equal(f.downPulses(0,cal,6000),1000);
  assert.equal(f.downPulses(251,cal,6000),null);
  assert.equal(f.downPulses(-1,cal,6000),null);
  assert.equal(f.depthCm(2000,null),null);
  const {p,base}=sample(3);
  assert.match(f.command(p,'SET',base,{...p.cfg,down:f.downPulses(65,cal,6000)}),/,2300$/);
});
