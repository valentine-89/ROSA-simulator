// Run from the source checkout of ROSA Simulator. Uses only its public local routes.
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const dir=path.resolve(__dirname,'../../..');
const port=Number(process.argv[2]||4177);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid port');
const origin='http://127.0.0.1:'+port;
const parent=path.join(process.env.LOCALAPPDATA||os.homedir(),'ROSA-simulator');
const state=path.join(parent,'shrimp-mini-four'+(port===4177?'':'-'+port));
const server=path.join(dir,'server.js');
if(!fs.existsSync(server)||!fs.existsSync(path.join(dir,'simulator_ui','app.js')))throw Error('Run in ROSA-simulator');
Object.assign(process.env,{PORT:String(port),SIM_SESSION_ID:'IO2620001@simulate',SIM_SYNC_ID:'SIM_SYNC',SIM_STATE_DIR:state});
// Reuse only a matching native dependency cache from the Windows ROSA launcher.
const cache=path.join(parent,'dependencies');
if(!process.env.ROSA_SIMULATOR_NODE_MODULES&&fs.existsSync(cache)){
  const deps=root=>JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).dependencies;
  const matches=fs.readdirSync(cache).filter(name=>name.startsWith('node-'+process.version+'-'))
    .map(name=>path.join(cache,name))
    .filter(folder=>fs.existsSync(path.join(folder,'backend-native-ready'))&&
      require('node:util').isDeepStrictEqual(deps(folder),deps(dir)));
  if(matches.length===1)process.env.ROSA_SIMULATOR_NODE_MODULES=path.join(matches[0],'node_modules');
}
process.chdir(dir);
require(server);
async function start(){
  const r=await fetch(origin+'/sim/api/context',{redirect:'error'});
  const ctx=await r.json();
  if(ctx.sessionId!==process.env.SIM_SESSION_ID||ctx.syncId!=='SIM_SYNC')throw Error('Wrong session');
  for(const {sessionId} of require('./feeding.js').devices(ctx)){
    if(fs.existsSync(path.join(state,'iodata',sessionId.split('@')[0]+'.sqlite')))continue;
    const init=await fetch(origin+'/api/sample-dashboards/database',{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json',origin},body:JSON.stringify({sessionId,syncId:ctx.syncId,templateId:'monitoring-aquaculture-ponds',locale:'shrimp-feeding-vi',mode:'replace'})});
    if(!init.ok)throw Error('Không nạp được mẫu vào phiên thử mới. HTTP '+init.status);
  }
  console.log(origin+'  →  Cho tôm ăn · IO Mini');
  await require('./simulator.cjs').run(port,true);
}
setImmediate(()=>start().catch(e=>{console.error(e);process.exit(1)}));
