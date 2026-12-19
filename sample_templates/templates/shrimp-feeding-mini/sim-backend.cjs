'use strict';
// ROSA Simulator localhost only. No external HTTP, no hardware keys.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const wait=t=>new Promise(resolve=>setTimeout(resolve,t));
async function connect(port,sessionId){
 let cookie='';
 const origin='http://127.0.0.1:'+Number(port);
 async function http(url,body,headers={}){
   if(!url.startsWith('/')||url.startsWith('//'))throw Error('Invalid path');
   const r=await fetch(origin+url,{method:body?'POST':'GET',redirect:'error',headers:{origin,cookie,'Content-Type':'application/json',...headers},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
   if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];
   const data=await r.json();
   if(!r.ok)throw Error(url+' '+r.status+' '+JSON.stringify(data).slice(0,400));
   return data;
 }
 const context=await http('/sim/api/context');
 if(!context.sessionId.endsWith('@simulate')||context.syncId!=='SIM_SYNC'||!process.env.SIM_STATE_DIR)throw Error('ROSA Simulator only');
 if(!sessionId.endsWith('@simulate'))throw Error('Simulator only');
 await http('/api/backends',{action:'connect',sessionId});
 const io=sessionId.split('@')[0],token=crypto.randomBytes(16).toString('hex');
 let raw;
 if(!fs.existsSync(path.join(process.env.SIM_STATE_DIR,'iodata',io+'.sqlite')))throw Error('Load the template database first.');
 const config=await http('/api/backends');
 const allowed=new Set(config.backends.map(b=>b.name));
 if(config.ioid!==io||!allowed.has('ket-qua-nha'))throw Error('Check Simulator database and IOID');
 const auth={'x-api-key':token};
 for(const name of ['ket-qua-nha']){
    await http('/api/backends',{action:'configure',name,config:{enabled:true,externalEnabled:true,authType:'api-key',apiKey:token}});
    await http('/api/backends',{action:'publish',name});
 }
 function scene(data){raw=data;}
 async function trigger(seconds){
   const now=Date.now();
   const call=await http('/bw/'+io+'/ket-qua-nha',{
     request_id:crypto.randomUUID(),camera_id:'CAM01',camera_revision:1,requested_at:now,
     status:'succeeded',leftover_level:raw.leftover_level,shrimp_length_mm:raw.shrimp_length_mm,disease_level:raw.disease_level??null,
     image_saved:true,flash_requested:true,image_url:'',error:'',captured_at:new Date(now).toISOString(),
     params:{c5:seconds,c6:Math.floor(now/1000)}
   },auth);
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
