'use strict';
// ROSA Simulator localhost only. No external HTTP, no hardware keys.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const wait=t=>new Promise(resolve=>setTimeout(resolve,t));
async function connect(port){
 const origin='http://127.0.0.1:'+Number(port);
 async function http(url,body,headers={}){
   if(!url.startsWith('/')||url.startsWith('//'))throw Error('Invalid path');
   const r=await fetch(origin+url,{method:body?'POST':'GET',redirect:'error',headers:{origin,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
   const data=await r.json();
   if(!r.ok)throw Error(url+' '+r.status+' '+JSON.stringify(data).slice(0,400));
   return data;
 }
 const context=await http('/sim/api/context');
 if(!context.sessionId.endsWith('@simulate')||context.syncId!=='SIM_SYNC'||!process.env.SIM_STATE_DIR)throw Error('ROSA Simulator only');
 const io=context.sessionId.split('@')[0],token=crypto.randomBytes(16).toString('hex');
 const mocks=path.join(process.env.SIM_STATE_DIR,'mock-camera-counts.json');
 if(!fs.existsSync(path.join(process.env.SIM_STATE_DIR,'iodata',io+'.sqlite')))throw Error('Load the template database first.');
 const config=await http('/api/backends');
 const allowed=new Set(config.backends.map(b=>b.name));
 if(config.ioid!==io||!allowed.has('gui-nha'))throw Error('Check Simulator database and IOID');
 const auth={authorization:'Basic '+Buffer.from('io:'+token).toString('base64')};
 for(const name of ['gui-nha','nha-01','nha-02','nha-03','nha-04']){
    await http('/api/backends',{action:'configure',name,config:{enabled:true,externalEnabled:name!=='gui-nha',authType:'basic',username:'io',apiKey:token}});
    await http('/api/backends',{action:'publish',name});
 }
 function scene(pond,data){
   const file=fs.existsSync(mocks)?JSON.parse(fs.readFileSync(mocks,'utf8')):{};
   (file[io]??={})['CAM0'+pond]=data;
   fs.writeFileSync(mocks,JSON.stringify(file));
 }
 async function trigger(pond,seconds){
   const call=await http('/bw/'+io+'/nha-0'+pond,{c1:Math.floor(Date.now()/1000),c2:seconds},auth);
   for(let i=0;i<100;i++){
     await wait(100);
     const job=await http(call.statusUrl,null,auth);
     if(job.status==='succeeded')return job.result;
     if(!['queued','running'].includes(job.status))throw Error(JSON.stringify(job.error||job).slice(0,500));
   }
   throw Error('Simulator timeout');
 }
 return {trigger,scene,http,io};
}
module.exports={connect};
if(require.main===module)connect(process.argv[2]||4177).then(async api=>{
  for(let i=1;i<=4;i++){
    api.scene(i,{leftover_level:i-1,shrimp_length_mm:85,disease_level:0});
    console.log(i,await api.trigger(i,17));
  }
  console.log((await api.http('/sim/api/commands')).slice(0,4).map(r=>r.command));
}).catch(e=>{console.error(e.message);process.exitCode=1});
