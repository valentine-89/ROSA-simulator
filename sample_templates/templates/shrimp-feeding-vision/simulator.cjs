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
  for(let k=0;k<count;k++)pellets+='<ellipse cx="'+(f(k,254)+22)+'" cy="'+(f(k+101,102)+22)+'" rx="3.2" ry="1.9" fill="#d99141" stroke="#79461e" stroke-width=".7"/>';
  for(let k=0;k<=20;k++)scale+='<path d="M'+(72+k*8)+' 143v'+(k%2?5:9)+'" stroke="#274649" stroke-width="1.6"/>';
  for(const [x,y,angle] of [[32,48,8],[263,92,168],[132,83,160]]){
    const offset=f(x+1,13)-6;
    shrimp+='<g transform="translate('+(x+offset)+' '+(y+offset)+') rotate('+(angle+offset)+') scale(.92)" stroke="#233d3f" stroke-width="1.4" fill="#b7c5ab"><path d="M0 0Q56 -24 97 10Q110 22 112 29L123 26L120 41L104 35Q81 5 32 13Z"/><path d="M15 2 Q-15 -22 -38 1 M15 5 Q-23 -5 -43 12 M35 -7l-4 19m20-19l-3 19m19-16l-4 18m19-13l-8 15m20-8l-8 12m18-2l-10 8M32 12l-14 12m25-12L31 27m22-14L42 27" fill="none"/><circle cx="13" cy="1" r="2.8" fill="#173331"/></g>';
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" class="tray" viewBox="0 0 304 170" role="img" aria-label="'+label+'"><rect width="304" height="170" rx="9" fill="#3a6765"/><rect x="7" y="7" width="290" height="156" rx="9" fill="#234948" stroke="#88a7a0" stroke-width="4"/>'+pellets+shrimp+
    '<rect x="65" y="141" width="175" height="16" rx="2" fill="#e9e7d8"/>'+scale+
    ((r.photo?r.photo.obscured:r.status==='unclear')?'<path fill="#5e887e" d="M170 132l100-17 9 44H154z"/>':'')+'</svg>';
}

function samplePicture(p,r){
  return r.offline?'':'data:image/svg+xml;base64,'+Buffer.from(tray(p,r)).toString('base64');
}
function payload(state,io){
  const result=lab.telemetry(state,io);
  for(const p of state.ponds.filter(p=>p.io===io)){
    const prefix='P'+p.id+'_';
    for(const [key,name] of Object.entries(feeding.fields))result[prefix+name]=p.cfg[key];
    result[prefix+'next']=p.next%86400;
    result[prefix+'rev']=p.pending?p.pending.version-1:p.rev;
    result[prefix+'stop']=p.stopped?'ON':'OFF';
    result[prefix+'ready']='FEED1';
  }
  return result;
}
function accept(state,entry){
  const match=/^IOPRO([AB])$/.exec(entry.ioid);
  if(!match)return false;
  const [fn,slot,verb,rev,...args]=String(entry.command).split(',');
  if(fn!=='N63'||!['1','2'].includes(slot))return false;
  const p=state.ponds[(match[1]==='A'?0:2)+Number(slot)-1];
  if(Number(rev)!==p.rev||p.pending)return false;
  if(verb==='"SET"'&&args.length===7){
    const [seconds,feed,scatter,period,every,start,end]=args.map(Number);
    lab.queue(state,p,{...p.cfg,seconds,feed,scatter,period,every,start,end});
  }else if(verb===(p.stopped?'"RESUME"':'"STOP"')&&!args.length)lab.stop(state,p);
  else return false;
  return true;
}
async function fixture(port=4177){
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
  const db=body=>call(path(context.sessionId)+'/data',body);
  const send=(io,values)=>call(path('IOPRO'+io+'@simulate')+'/iotelemetry',{payload:values});
  const state=lab.seed();
  const boot=Math.floor(Date.now()/1000)-state.now;
  let cursor=(await call('/sim/api/commands'))[0]?.id||0;
  const known=new Map(),last=new Map();
  async function sync(){
    for(const io of ['A','B']){
      const values=payload(state,io),prev=last.get(io)||{};
      const delta=Object.fromEntries(Object.entries(values).filter(([k,v])=>prev[k]!==v));
      if(Object.keys(delta).length)await send(io,delta);
      last.set(io,values);
    }
    for(const p of state.ponds){
      const r=p.last;
      if(!r)continue;
      const key=p.id+':'+r.id;
      if(known.get(key)===r.status)continue;
      const target={device:'IOPRO'+p.io,camera:'CAM0'+p.id,pond:p.id};
      await db({macro:'shrimp-observe',...target,capture:'sample-'+p.id+'-'+r.id,
        taken:boot+r.at,status:r.offline?'offline':r.status,
        observation:JSON.stringify({seconds:r.feedSeconds,image:samplePicture(p,r),raw:r.raw||{}})});
      known.set(key,r.status);
    }
  }
  async function step(seconds){
    for(const entry of (await call('/sim/api/commands')).reverse()){
      if(entry.id<=cursor)continue;
      cursor=entry.id;
      accept(state,entry);
    }
    for(const p of state.ponds){
      if(!p.last)continue;
      const [latest]=await db({macro:'shrimp-history',device:'IOPRO'+p.io,pond:p.id,camera:'CAM0'+p.id});
      if(latest?.revision&&latest.patch){
        const patch=JSON.parse(latest.patch);
        if(JSON.stringify(patch)!==JSON.stringify(p.last.patch))lab.override(state,p,patch,'Đã sửa trên ROSA','ROSA');
      }
    }
    lab.advance(state,seconds);
    await sync();
  }
  await sync();
  return {state,step,db,send};
}
module.exports={fixture,payload,accept};
if(require.main===module)fixture(process.argv[2]||4177).then(async f=>{
  console.log('Đã phát dữ liệu 4 ao. Nhập số giây cần chạy rồi Enter. Enter trống để kết thúc.');
  const input=require('node:readline').createInterface({input:process.stdin,output:process.stdout});
  for await(const line of input){
    if(!line.trim())break;
    const seconds=Number(line);
    if(!Number.isInteger(seconds)||seconds<1||seconds>86400)continue;
    for(let i=0;i<seconds;i+=300)await f.step(Math.min(300,seconds-i));
    console.log(lab.time(f.state.now,true));
  }
}).catch(e=>{console.error(e.message);process.exitCode=1;});
