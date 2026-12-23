const test=require('node:test');
const assert=require('node:assert/strict');
const L=require('./simulation.js');
function setup(scenario='fast'){
  const s=L.seed(),p=s.ponds[0];
  p.scenario=scenario;
  p.count=p.cfg.every;
  return [s,p];
}
for(const [mode,atFirst,atSecond] of [
  ['fast',16,16],['slow',17,16],['lost',17,17],['unclear',17,17],['offline',17,17]
]){
  test(mode+' preserves both schedule boundaries',()=>{
    const [s,p]=setup(mode);
    L.advance(s,180);assert.equal(L.phase(s,p),'Kéo nhá');
    L.advance(s,10);assert.equal(p.last.status,'waiting');
    L.advance(s,45);assert.equal(p.hoist,null);
    L.advance(s,5);assert.equal(p.run.seconds,atFirst);
    L.advance(s,300);assert.equal(p.run.seconds,atSecond);
    assert.equal(s.ponds[1].cfg.seconds,17);
    assert.equal(s.ponds[3].completed,0);
    assert.equal(p.checks,mode==='offline'?1:2);
  });
}
test('manual override before callback protects zero and does not drive a motor',()=>{
  const [s,p]=setup('slow');L.advance(s,231);
  L.override(s,p,{leftover_level:0},'','A');
  assert.equal(p.last.edits.at(-1).reason,'');
  L.advance(s,60);
  assert.equal(p.last.raw.leftover_level,2);
  assert.equal(L.effective(p.last).leftover_level,0);
  assert.equal(p.pending,null);assert.equal(p.cfg.seconds,17);
  L.override(s,p,{},'Khôi phục','B');
  assert.equal(L.effective(p.last).leftover_level,2);
  assert.equal(p.last.edits.length,2);
});
test('an edited observation cancels its pending decision, never reverses a committed slot',()=>{
  for(const applied of [false,true]){
    const [s,p]=setup();L.advance(s,applied?241:236);
    L.override(s,p,{leftover_level:1},'Đã xem','A');
    L.advance(s,10);
    assert.equal(p.run.seconds,applied?16:17);
    assert.equal(L.propose(s,p),null);
  }
});
test('clamp at upper and lower limits including zero',()=>{
  for(const [t,lo,hi,level,expected] of [[21,0,22,0,22],[11,10,22,3,10],[1,0,22,2,0],[17,0,22,1,17]]){
    const [s,p]=setup();Object.assign(p.cfg,{seconds:t,min:lo,max:hi,step:2});p.example.leftover_level=level;if(level===0)p.streak=1;
    L.advance(s,270);assert.equal(p.cfg.seconds,expected);
    if(!expected){L.advance(s,600);assert.equal(p.count,0);assert.equal(p.run,null);assert.equal(p.checks,2);}
  }
});
test('N counts completed feeds, links do not block scheduling, stop never credits a partial run',()=>{
  const s=L.seed(),[a,b,c,d]=s.ponds;
  s.links.A=false;
  assert.throws(()=>L.queue(s,a,{...a.cfg,seconds:18}));
  L.advance(s,242);assert.equal(a.count,1);assert.equal(L.telemetry(s,'A')['O101.1'],'ON');
  assert.throws(()=>L.stop(s,a));L.stop(s,c);assert.equal(c.run,null);assert.equal(c.count,1);
  L.advance(s,900);assert.equal(a.checks,1);assert.equal(a.cfg.seconds,17);
  assert.equal(b.completed,8);assert.equal(d.completed,0);
});
test('N7 keeps its running dose while N8 records the current IO setting after SET and STOP',()=>{
  const [s,p]=setup();s.live=true;
  const send=command=>require('./simulator.cjs').accept(s,{ioid:p.ioid,command});
  assert.equal(p.feedSeconds,17);
  L.seek(s,'run'); // The first AI reading reduces the next feed to 16 seconds.
  assert.equal(p.feedSeconds,16);
  assert.ok(send('N3,"SET",15,60,70,300,4,1780268400,1780311600,2000'));
  assert.equal(p.cfg.seconds,15);assert.equal(p.run.seconds,16);
  assert.ok(send('N3,"STOP"'));assert.equal(p.run,null);
  assert.ok(send('N3,"READ"'));L.advance(s,11);
  assert.equal(p.feedSeconds,16);
  assert.equal(p.last.feedSeconds,15);
});
test('N8 snapshots the setting before the first feed, independently of a later SET and slow AI',()=>{
  const s=L.seed(),p=s.ponds[3];s.live=true;
  const send=command=>require('./simulator.cjs').accept(s,{ioid:p.ioid,command});
  assert.ok(send('N3,"STOP"'));
  assert.ok(send('N3,"SET",19,60,70,300,4,1780268400,1780311600,2000'));
  assert.ok(send('N3,"READ"'));L.advance(s,11);
  assert.equal(p.feedSeconds,0);
  assert.equal(p.last.feedSeconds,19);
  assert.ok(send('N3,"SET",13,60,70,300,4,1780268400,1780311600,2000'));
  L.advance(s,70);
  assert.equal(p.cfg.seconds,13);assert.equal(p.completed,0);
  assert.equal(p.last.status,'ok');assert.equal(L.feedAt(p,p.last),19);
});
test('new configuration waits until next slot and preserves original duration',()=>{
  const [s,p]=setup('slow');L.advance(s,245);
  L.queue(s,p,{...p.cfg,seconds:21,feed:50,scatter:63});
  assert.equal(p.run.seconds,17);L.advance(s,50);
  assert.equal(p.pending.cfg.seconds,21);assert.equal(p.cfg.feed,60);
  L.advance(s,245);assert.equal(p.cfg.seconds,21);assert.equal(p.cfg.scatter,63);
});
test('disease is display-only and a missing size reference still prevents a decision',()=>{
  for(const v of [L.metrics(2,75,'Nghi ngờ đốm trắng'),L.metrics(2,75,null),L.metrics(2,null,null)]){
    const [s,p]=setup();p.example=v;L.advance(s,245);
    assert.equal(p.cfg.seconds,v.shrimp_length_mm==null?17:16);assert.deepEqual(L.effective(p.last),v);
  }
});
test('one simulated day includes 144 slots and 35 reads for N=4',()=>{
  const s=L.seed(),p=s.ponds[0];p.example.leftover_level=1;p.cfg.min=1;
  L.advance(s,86400-s.now);L.advance(s,64800);
  assert.equal(p.completed,144);assert.equal(p.checks,35);
});
test('rejected schedule, impossible bounds and fractional seconds',()=>{
  const p=L.seed().ponds[0];L.validate(p.cfg);
  for(const x of [{seconds:23},{period:0},{every:0},{seconds:1.5},{min:-1},{start:65000}]){
    assert.throws(()=>L.validate({...p.cfg,...x}));
  }
});
test('shortcuts stop at feeding, lift and capture with no skipped events',()=>{
  const s=L.seed(),p=s.ponds[0];
  L.seek(s,'run');assert.equal(L.phase(s,p),'Đang rải');assert.equal(L.time(s.now),'06:25');
  L.seek(s,'tray');assert.equal(L.phase(s,p),'Kéo nhá');assert.equal(L.time(s.now,true),'06:39:00');
  L.advance(s,10);assert.equal(p.last.status,'waiting');
  L.advance(s,9);assert.equal(p.last.status,'ok');assert.equal(p.count,0);
  L.advance(s,41);assert.equal(p.run.seconds,16);assert.equal(p.count,0);
});
test('time limits stay fixed while an operator changes the motor settings',()=>{
  const s=L.seed(),p=s.ponds[0];
  for(const change of [{min:2},{max:30}])assert.throws(()=>L.queue(s,p,{...p.cfg,...change}));
  L.queue(s,p,{...p.cfg,feed:45,scatter:100});
  assert.equal(p.cfg.feed,60);
  L.seek(s,'run');
  assert.equal(p.cfg.feed,45);assert.equal(p.cfg.scatter,100);
  assert.equal(p.cfg.min,0);assert.equal(p.cfg.max,22);
  assert.equal(p.cfg.seconds,17);
});
test('a manual change takes priority, then the next valid survey adjusts automatically',()=>{
  const s=L.seed(),p=s.ponds[0];
  L.queue(s,p,{...p.cfg,seconds:20});
  L.seek(s,'run');assert.equal(p.cfg.seconds,20);
  L.seek(s,'tray');L.advance(s,19);
  assert.equal(p.pending.cfg.seconds,19);assert.equal(p.cfg.seconds,20);
  L.advance(s,41);assert.equal(p.cfg.seconds,19);
});
test('tray history preserves the feed dose and scene at capture, newest first',()=>{
  const s=L.seed(),p=s.ponds[0];
  assert.deepEqual(L.readings(s.ponds[3]),[]);
  L.seek(s,'tray');L.advance(s,10);
  const reading=p.last;
  assert.equal(reading.status,'waiting');
  assert.equal(reading.photo,undefined);
  L.advance(s,4);
  assert.deepEqual(reading.photo,{residue:2,obscured:false,flash:true});
  L.advance(s,46);
  assert.equal(p.cfg.seconds,16);
  p.example.leftover_level=1;
  L.seek(s,'tray');L.advance(s,10);
  assert.deepEqual(L.readings(p).map(r=>[r.id,L.feedAt(p,r)]),[[3,16],[2,17],[1,17]]);
  assert.equal(reading.photo.residue,2);
  assert.equal(L.effective(p.history[1]).leftover_level,1);
  assert.equal(p.history[1].raw.leftover_level,2);
  assert.equal(L.feedAt(p,{feedSeconds:0}),0);
  assert.equal(L.feedAt(p,{id:7}),null);
  L.advance(s,40000);
  assert.equal(L.readings(p).length,13);
  assert.equal(L.readings(s.ponds[3]).length,0);
});
test('manual zero, missing camera and missing AI remain distinct in tray history',()=>{
  for(const mode of ['lost','offline','unclear']){
    const [s,p]=setup(mode);
    L.advance(s,360);
    const r=p.last;
    assert.equal(Boolean(r.photo),mode!=='offline');
    if(r.photo)assert.equal(r.photo.obscured,mode==='unclear');
    const photo=JSON.stringify(r.photo);
    L.override(s,p,{leftover_level:0},'Đã xem nhá','A');
    assert.equal(L.effective(r).leftover_level,0);
    assert.equal(JSON.stringify(r.photo),photo);
    assert.equal(L.feedAt(p,r),17);
  }
});

test('the tray stays still through a late exposure and lowers before the next feed',()=>{
  const [s,p]=setup('slow');p.cameraDelay=15;
  L.advance(s,204);
  assert.equal(L.phase(s,p),'Giữ nhá');
  assert.equal(p.last.photo,undefined);
  L.advance(s,1);
  assert.equal(p.last.photo.flash,true);
  assert.equal(p.last.at-p.last.ready,15);
  L.advance(s,5);assert.equal(L.phase(s,p),'Theo lịch');
  assert.equal(p.hoist,null);assert.equal(L.telemetry(s,'A').O102,2000);
  L.advance(s,30);assert.equal(p.run.seconds,17);
  L.advance(s,300);assert.equal(p.run.seconds,16);
});
test('N5 lowers once to the updated depth after SET during lift even if the result is lost',()=>{
  const [s,p]=setup('lost');s.live=true;
  L.advance(s,181);
  const {accept}=require('./simulator.cjs');
  assert.ok(accept(s,{ioid:'IO2620001',command:'N3,"SET",17,60,70,300,4,1780268400,1780311600,2755'}));
  L.advance(s,28);assert.equal(p.cfg.down,2755);assert.equal(p.manual,true);
  assert.equal(L.telemetry(s,'A').O102,'GOHOME');
  L.advance(s,1);assert.equal(L.telemetry(s,'A').O102,2755);
  L.advance(s,30);assert.equal(p.run.seconds,17);
  assert.equal(s.log.filter(x=>x.id===1&&x.text.startsWith('Gửi lệnh hạ nhá')).length,1);
  L.advance(s,1190);assert.equal(L.telemetry(s,'A').O102,2755);
});
test('N5 uses the final depth even when the change comes after HOME timeout',()=>{
  const [s,p]=setup('lost');s.live=true;p.homeTimeout=true;
  L.advance(s,229);
  assert.equal(L.telemetry(s,'A').O102,'SETHOME');
  assert.equal(L.phase(s,p),'Chưa về HOME');
  assert.ok(require('./simulator.cjs').accept(s,{ioid:'IO2620001',command:'N3,"SET",17,60,70,300,4,1780268400,1780311600,2789'}));
  L.advance(s,1);
  assert.equal(L.telemetry(s,'A').O102,2789);
  assert.equal(s.log.filter(x=>x.id===1&&x.text.startsWith('Gửi lệnh hạ nhá')).length,1);
});
test('after 30 s without HOME, capture, wait 20 s and lower to the saved depth before feeding',()=>{
  const [s,p]=setup();p.homeTimeout=true;p.cfg.every=1;
  const checks=p.checks;p.cfg.down=2647;
  L.advance(s,209);assert.equal(p.checks,checks);assert.equal(L.phase(s,p),'Kéo nhá');
  L.advance(s,1);assert.equal(p.checks,checks+1);assert.equal(p.last.ready-p.hoist,30);
  assert.equal(L.phase(s,p),'Chưa về HOME');
  assert.equal(L.telemetry(s,'A').O102,'SETHOME');
  L.advance(s,19);assert.equal(L.telemetry(s,'A').O102,'SETHOME');
  assert.equal(p.stopped,false);assert.equal(p.checks,checks+1);
  assert.equal(p.last.photo.flash,true);
  L.advance(s,1);assert.equal(p.hoist,null);assert.equal(p.stopped,false);
  assert.equal(L.telemetry(s,'A').O102,2647);
  assert.equal(s.log.filter(x=>x.id===1&&x.text==='Gửi lệnh hạ nhá · 2647').length,1);
  L.advance(s,10);assert.equal(p.run.seconds,16);
  p.homeTimeout=false;
  L.advance(s,240);assert.equal(L.telemetry(s,'A').O102,'GOHOME');
  L.advance(s,30);assert.equal(L.telemetry(s,'A').O102,2647);
  assert.equal(s.log.filter(x=>x.id===1&&x.text.startsWith('SETHOME')).length,1);
});
test('manual stop cancels the run, leaves other ponds active and allows the next slot',()=>{
  const s=L.seed(),p=s.ponds[0];
  L.advance(s,245);const count=p.count;
  L.stop(s,p);
  const v=L.telemetry(s,'A');
  assert.equal(v['O101.1'],'OFF');assert.equal(v['O101.2'],'OFF');
  assert.equal(L.telemetry(s,'B')['O101.1'],'ON');assert.equal(L.telemetry(s,'B')['O101.2'],'ON');
  L.advance(s,60);assert.equal(p.count,count);
  L.stop(s,p);L.advance(s,299);assert.equal(p.run,null);L.advance(s,1);assert.equal(p.run.seconds,17);
});
test('OFF cancels the wait and lowers immediately without a new exposure',()=>{
  const [s,p]=setup(),checks=p.checks;
  L.advance(s,185);L.stop(s,p);assert.equal(p.hoist,null);L.advance(s,5);
  assert.equal(p.checks,checks);assert.equal(p.hoist,null);
  assert.equal(L.telemetry(s,'A').O102,2000);
  L.advance(s,30);assert.equal(p.run,null);
});
test('missing flash or a missed capture window skips the reading but never blocks the motors',()=>{
  for(const options of [{hasFlash:false},{cameraDelay:20}]){
    const [s,p]=setup();Object.assign(p,options);
    L.advance(s,240);
    assert.equal(p.last.photo,undefined);assert.equal(p.last.status,'lost');
    assert.equal(p.hoist,null);assert.equal(p.run.seconds,17);assert.equal(p.pending,null);
  }
});

test('N6 routes a sequential stream to four ponds without replay checks in IO',()=>{
  const {accept}=require('./simulator.cjs'),state=L.seed();
  state.live=true;
  const send=(id,command)=>accept(state,{ioid:'IO262000'+id,command});
  for(const p of state.ponds)p.cfg.seconds=17;
  state.ponds[0].run={seconds:17};
  for(const [i,cmd] of ['N6,2,85,""','N6,0,87,""','N6,0,84,"Nghi ngờ đốm trắng"','N6,1,86,""'].entries())assert(send(i+1,cmd));
  assert.deepEqual(state.ponds.map(p=>p.cfg.seconds),[16,17,17,17]);
  assert(send(2,'N6,0,85,""'));assert(send(3,'N6,0,85,"Nghi ngờ đốm trắng"'));
  assert.deepEqual(state.ponds.map(p=>p.cfg.seconds),[16,18,18,17]);
  assert.equal(state.ponds[0].run.seconds,17);
  state.now+=110;
  assert(send(1,'N6,2,85,""'));
  assert.equal(state.ponds[0].cfg.seconds,15);
  assert(!send(5,'N6,0,85,""'));
  assert(!send(2,'N6,2,85'));
  assert(send(2,'N3,"SET",20,60,70,300,4,1780268400,1780311600,2100'));
  assert(send(2,'N6,3,85,""'));
  assert.equal(state.ponds[1].cfg.seconds,20);
});

test('N6 counts equal levels per IO and resets after a change or manual SET',()=>{
  const {accept}=require('./simulator.cjs'),s=L.seed(),p=s.ponds[0];s.live=true;
  const send=command=>accept(s,{ioid:p.ioid,command});
  const levels=[0,0,0,1,1,1,1,0,1,2,3,0,0];
  const seconds=levels.map((x,i)=>{assert(send('N6,'+x+',83,'+(i%2?'"Có đốm"':'""')));return p.cfg.seconds;});
  assert.deepEqual(seconds,[17,18,18,18,18,17,17,17,17,16,14,14,15]);
  assert(send('N6,0,85,"Nghi ngờ đốm trắng"'));assert.equal(p.streak,1);
  assert(send('N3,"SET",16,60,70,300,4,1780268400,1780311600,2000'));
  assert.equal(p.streak,0);assert.equal(p.cfg.seconds,16);
  assert(!send('N6,4,88,""'));assert(!send('N6,,88,""'));
});
test('both U267 outputs have the same on and off boundaries',()=>{
  for(const seconds of [1,17,22]){
    const s=L.seed(),p=s.ponds[0];
    p.cfg.seconds=seconds;
    const levels=()=>{const v=L.telemetry(s,'A');return [v['O101.1'],v['O101.2']];};
    L.advance(s,239);
    assert.deepEqual(levels(),['OFF','OFF']);
    for(let n=0;n<seconds;n++){
      L.advance(s,1);
      assert.deepEqual(levels(),['ON','ON']);
      assert.equal(L.phase(s,p),'Đang rải');
    }
    L.advance(s,1);
    assert.deepEqual(levels(),['OFF','OFF']);
    assert.equal(p.lastEnd,23100+seconds);
    assert.equal(p.count,2);
  }
});
test('a short interval skips tray checks and still feeds on time',()=>{
  const s=L.seed(),p=s.ponds[0];
  p.cfg.period=60;p.cfg.every=1;p.next=L.slot(p.cfg,s.now);
  L.validate(p.cfg);
  const before=p.checks;
  L.advance(s,120);
  assert.equal(p.checks,before);assert.equal(p.hoist,null);
  assert.equal(p.run.at,s.now);
  L.stop(s,p);
  assert.equal(L.telemetry(s,'A')['O101.2'],'OFF');
  assert.equal(L.telemetry(s,'A')['O101.1'],'OFF');
});
