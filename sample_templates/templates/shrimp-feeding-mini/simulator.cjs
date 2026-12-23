// One-shot IO and camera fixture, used outside of the ROSA dashboard. Loopback only.
'use strict';
const lab=require('./simulation.js');
const feeding=require('./feeding.js');
function tray(p,r=p.last) {
  const label='Ao '+p.id;
  if(!r||r.offline)return '';
  const count=[0,7,25,51][r.photo?.residue??r.raw?.leftover_level??1];
  let pellets='',scale='',shrimp='';
  const f=(n,m)=>Math.abs(Math.floor(Math.sin(n*37+p.id+r.id*53)*1e5))%m;
  for(let k=0;k<count;k++)pellets+='<ellipse cx="'+(f(k,254)+22)+'" cy="'+(f(k+101,161)+22)+'" rx="3.2" ry="1.9" fill="#d99141" stroke="#79461e" stroke-width=".7"/>';
  for(let k=0;k<=20;k++)scale+='<path d="M'+(72+k*8)+' 201v'+(k%2?5:9)+'" stroke="#274649" stroke-width="1.6"/>';
  for(const [x,y,angle] of [[42,47,8],[257,112,168],[145,133,158]]){
    const offset=f(x+1,13)-6;
    shrimp+='<g transform="translate('+(x+offset)+' '+(y+offset)+') rotate('+(angle+offset)+') scale(.92)" stroke="#233d3f" stroke-width="1.4" fill="#b7c5ab"><path d="M0 0Q56 -24 97 10Q110 22 112 29L123 26L120 41L104 35Q81 5 32 13Z"/><path d="M15 2 Q-15 -22 -38 1 M15 5 Q-23 -5 -43 12 M35 -7l-4 19m20-19l-3 19m19-16l-4 18m19-13l-8 15m20-8l-8 12m18-2l-10 8M32 12l-14 12m25-12L31 27m22-14L42 27" fill="none"/><circle cx="13" cy="1" r="2.8" fill="#173331"/></g>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" class="tray" viewBox="0 0 304 228" role="img" aria-label="'+label+'"><rect width="304" height="228" rx="9" fill="#3a6765"/><rect x="7" y="7" width="290" height="214" rx="9" fill="#234948" stroke="#88a7a0" stroke-width="4"/>'+pellets+shrimp+
    '<rect x="65" y="199" width="175" height="16" rx="2" fill="#e9e7d8"/>'+scale+
    ((r.photo?r.photo.obscured:r.status==='unclear')?'<path fill="#5e887e" d="M170 190l100-17 9 44H154z"/>':'')+'</svg>';
}

function samplePicture(p,r){
  return r.offline||(r.ready&&!r.photo)?'':'data:image/svg+xml;base64,'+Buffer.from(tray(p,r)).toString('base64');
}
// 2026-06-01 00:00 at UTC+7, the same day as the V-Logic host tests.
const midnight=1780246800,zone=7;
function payload(state,io){
  const result=lab.telemetry(state,io);
  for(const p of state.ponds.filter(p=>p.io===io)){
    for(const [key,name] of Object.entries(feeding.fields))result[name]=p.cfg[key];
    result.start=midnight+state.now-state.now%86400+p.cfg.start;
    result.tz=zone;
    result.now=midnight+state.now;
    result.end=result.now-state.now%86400+p.cfg.end;
    result.next=midnight+p.next;
    result['stop']=p.stopped?'ON':'OFF';
    result.run=p.stopped?'IDLE':'RUNNING';
    result['ready']='MINI4';
  }
  return result;
}
function accept(state,entry){
  const p=state.ponds.find(x=>x.ioid===entry.ioid);
  if(!p)return false;
  const survey=/^N6,([0-3]),(\d+),"([A-Za-z0-9À-ÖØ-öø-ÿĂăĐđĨĩŨũƠơƯưẠ-ỹ .!?·-]{0,76})"$/.exec(entry.command);
  if(survey){
    if(p.stopped||p.manual)return true;
    const next=lab.dose(p,lab.metrics(+survey[1],+survey[2],survey[3]||null));
    if(!next)return true;
    const {seconds,streak}=next;
    p.streak=streak;
    if(seconds!==null){
      p.cfg.seconds=seconds;
      if(!seconds)p.count=0;
    }
    return true;
  }
  const [fn,verb,...args]=String(entry.command).split(',');
  if(fn!=='N3')return false;
  if(verb==='"STOP"'&&!args.length&&!p.stopped){lab.stop(state,p);return true;}
  if(p.pending)return false;
  if(verb==='"READ"'&&!args.length)return lab.lift(state,p,true);
  if(verb==='"SET"'&&(args.length===8||args.length===9)){
    const [seconds,feed,scatter,period,every,,,down,reduceAfter=p.cfg.reduceAfter]=args.map(Number);
    if(!args.slice(5,7).every(x=>/^[1-9]\d{9}$/.test(x)&&Number(x)<=2147483647))return false;
    const [start,end]=args.slice(5,7).map(x=>(Number(x)+zone*3600)%86400);
    if(end<=start||start%60||end%60)return false;
    const previousPeriod=p.cfg.period,previousStart=p.cfg.start;
    lab.queue(state,p,{...p.cfg,seconds,feed,scatter,period,every,start,end,down,reduceAfter});
    if(state.live){
      commit(p);
      const day=state.now-state.now%86400;
      if(period!==previousPeriod||start!==previousStart||p.next>=day+end){
        p.next=state.now<day+start?day+start:state.now+period;
        if(p.next>=day+end)p.next=day+86400+start;
      }
    }
  }else if(verb===(p.stopped?'"RESUME"':'"STOP"')&&!args.length)lab.stop(state,p);
  else return false;
  return true;
}
function commit(p){
  // Running motors keep the captured run.seconds. Only future starts use this setting.
  const change=p.pending;
  if(!change)return;
  p.cfg=change.cfg;
  if(!p.cfg.seconds)p.count=0;
  if(p.last)p.last.used=true;
  p.pending=null;
}
async function fixture(port=4177,live=false){
  const base='http://127.0.0.1:'+Number(port);
  async function call(path,body){
    const resp=await fetch(base+path,{redirect:'error',signal:AbortSignal.timeout(6000),
      ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
    if(!resp.ok)throw Error(path.split('/').pop()+' '+resp.status+' '+(await resp.text()).slice(0,150));
    return resp.json();
  }
  const context=await call('/sim/api/context');
  if(!context.sessionId.endsWith('@simulate'))throw Error('Chỉ chạy với ROSA Simulator.');
  const path=id=>'/api/'+encodeURIComponent(id)+'/'+encodeURIComponent(context.syncId);
  const state=lab.seed();
  if(context.sessionId!==state.ponds[0].ioid+'@simulate')throw Error('Use preview.cjs with the IO Mini fixture.');
  const session=p=>p.ioid+'@simulate';
  const db=(p,body)=>call(path(session(p))+'/data',body);
  const send=(p,values)=>call(path(session(p))+'/iotelemetry',{payload:values});
  const boot=Math.floor(Date.now()/1000)-state.now;
  const bridge={};
  if(live)for(const p of state.ponds)bridge[p.io]=await require('./sim-backend.cjs').connect(port,session(p));
  const received=[];
  if(live){
    state.live=true;
    // Fixed examples for each channel. Start all four so slow/missing/unclear outcomes recur.
    const fourth=state.ponds[3];
    fourth.cfg.seconds=17; fourth.count=1; fourth.completed=1; fourth.lastEnd=22817;
    fourth.example=lab.metrics(0,88,null);
    state.ponds[0].last.patch={};state.ponds[0].last.edited=false;
    state.onResult=(p,r)=>received.push({p,r});
    for(const p of state.ponds){
      // A complete morning with distinct histories on the four independent controllers.
      const at=Math.floor(Date.now()/1000)-300;
      for(let k=12;k>0;k--){
        const record={id:1000+k,at:at-1200*k,raw:lab.metrics((p.id+k)%4,85-k*2,k===3?"Nghi ngờ đốm trắng":null),status:'ok',feedSeconds:17};
        await db(p,{macro:'shrimp-observe',device:p.ioid,camera:'CAM01',pond:1,capture:'history-'+p.id+'-'+k,
          taken:record.at,status:'ok',observation:JSON.stringify({seconds:record.feedSeconds,image:samplePicture(p,record),raw:record.raw})});
      }
    }
  }
  let cursor=(await call('/sim/api/commands'))[0]?.id||0;
  const known=new Map(),last=new Map();
  const beat={};
  async function sync(){
    for(const p of state.ponds){
      const io=p.io;
      const values=payload(state,io),prev=last.get(io)||{};
      const delta=Object.fromEntries(Object.entries(values).filter(([k,v])=>prev[k]!==v));
      if(Date.now()-(beat[io]||0)>30000){await send(p,values);beat[io]=Date.now();}
      else if(Object.keys(delta).length)await send(p,delta);
      last.set(io,values);
    }
    for(const p of state.ponds){
      const r=p.last;
      if(!r)continue;
      if(live&&r.id>1&&r.status!=='lost')continue;
      if(live&&p.id===4&&r.status!=='lost')continue;
      const key=p.id+':'+r.id;
      if(known.get(key)===r.status)continue;
      const target={device:p.ioid,camera:'CAM01',pond:1};
      await db(p,{macro:'shrimp-observe',...target,capture:'sample-'+boot+'-'+p.id+'-'+r.id,
        taken:r.stamp??=(live?Math.min(boot+r.at,Math.floor(Date.now()/1000)):boot+r.at),status:r.offline?'offline':r.status,
        observation:JSON.stringify({seconds:r.feedSeconds,image:samplePicture(p,r),raw:r.raw||{}})});
      known.set(key,r.status);
    }
  }
  async function step(seconds){
    for(const entry of (await call('/sim/api/commands')).reverse()){
      if(entry.id<=cursor)continue;
      cursor=entry.id;
      try{accept(state,entry);}catch(e){console.warn('Lệnh mô phỏng bị từ chối',e.message);}
    }
    for(const p of state.ponds){
      if(!p.last)continue;
      const [latest]=await db(p,{macro:'shrimp-history',device:p.ioid,pond:1,camera:'CAM01'});
      if(latest?.revision&&latest.patch&&p.last.status!=='waiting'){
        const patch=JSON.parse(latest.patch);
        if(JSON.stringify(patch)!==JSON.stringify(p.last.patch))lab.override(state,p,patch,'Đã sửa trên ROSA','ROSA');
      }
    }
    lab.advance(state,seconds);
    for(const {p,r} of received.splice(0)){
      if(r.status==='lost'||r.edited||p.last!==r)continue;
      bridge[p.io].scene(r.raw);
      // The simulator returns one synchronous callback. The lab supplies the delay before this call.
      bridge[p.io].trigger(r.feedSeconds).then(async ()=>{
        const scope={device:p.ioid,pond:1,camera:'CAM01'};
        const [row]=await db(p,{macro:'shrimp-history',...scope});
        if(row?.id&&p.last===r)await db(p,{macro:'shrimp-sim-photo',...scope,tray:row.id,image:samplePicture(p,r)});
      }).catch(e=>{console.error(e.message);});
    }
    await sync();
  }
  await sync();
  return {state,step,db,send};
}
async function run(port,live){
  const f=await fixture(port,live);
  if(live){
    console.log('4 ao · 4 IO Mini · ROSA Simulator');
    const wait=ms=>new Promise(r=>setTimeout(r,ms));
    for(;;){
      await wait(500);
      try{await f.step(4);}catch(error){console.warn(error.message);await wait(2500);}
    }
  }
  console.log('Đã phát dữ liệu 4 ao. Nhập số giây cần chạy rồi Enter. Enter trống để kết thúc.');
  const input=require('node:readline').createInterface({input:process.stdin,output:process.stdout});
  for await(const line of input){
    if(!line.trim())break;
    const seconds=Number(line);
    if(!Number.isInteger(seconds)||seconds<1||seconds>86400)continue;
    for(let i=0;i<seconds;i+=300)await f.step(Math.min(300,seconds-i));
    console.log(lab.time(f.state.now,true));
  }
}
module.exports={fixture,payload,accept,run};
if(require.main===module)run(process.argv[2]||4177,process.argv.includes('--live')).catch(e=>{console.error(e.message);process.exitCode=1;});
