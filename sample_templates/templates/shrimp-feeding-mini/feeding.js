// The IO owns the feeding schedule. The dashboard only interprets telemetry and requests changes.
(function(root){
  'use strict';
  const DAY=86400;
  const keys = ['leftover_level', 'shrimp_length_mm', 'disease_level'];
  const metrics = (a, b, c) => ({leftover_level:a, shrimp_length_mm:b, disease_level:c});
  const validTime=value=>typeof value==='string'&&/^(?:[01]\d|2[0-3])[0-5]\d$/.test(value);
  const time=value=>validTime(value)?value.slice(0,2)+':'+value.slice(2):'—';
  function hhmm(value){
    const digits=String(number(value)).padStart(4,'0');
    return validTime(digits)?digits:null;
  }
  // IO dates follow #914, independently of the browser's time zone.
  const unix=value=>{const n=number(value);return n>=1000000000&&n<=2147483647?n:null;};
  const seconds=clock=>Number(clock.slice(0,2))*3600+Number(clock.slice(2))*60;
  const timestamp=(midnight,clock)=>midnight!==null&&clock?midnight+seconds(clock):null;
  function clockAt(timestamp,offset){
    if(timestamp==null||offset==null)return null;
    const sec=(timestamp+offset)%DAY;
    return hhmm(Math.floor(sec/3600)*100+Math.floor(sec%3600/60));
  }
  const active = p => p.live && !p.stopped && p.cfg.seconds > 0;

  function validate(c) {
    const ints = ['min','max','seconds','step','every','period','feed','scatter','down','downMax'];
    if (!ints.every(k => Number.isInteger(c[k]))) throw Error('Nhập đủ các giá trị nguyên.');
    if (!validTime(c.start) || !validTime(c.end) || c.start>=c.end || c.period<60 || c.period>DAY || c.period%60)
      throw Error('Kiểm tra giờ bắt đầu, giờ kết thúc và chu kỳ.');
    if(c.reduceAfter!=null&&(!Number.isInteger(c.reduceAfter)||c.reduceAfter<1||c.reduceAfter>1440))throw Error('Số lần dư mức 1 phải từ 1 đến 1440.');
    if(c.down<1||c.down>c.downMax||c.downMax>999999)throw Error('Độ sâu thả nhá nằm ngoài giới hạn của IO.');
    if (c.min<0 || c.max<c.min || c.seconds<c.min || c.seconds>c.max)
      throw Error('Thời lượng phải nằm giữa mức tối thiểu và tối đa.');
    if (c.step<1 || c.every<1 || c.every>1440 || c.feed<45 || c.feed>100 || c.scatter<45 || c.scatter>100)
      throw Error('Kiểm tra bước, N và hai mức động cơ (45–100).');
  }

  function effective(r) {return {...metrics(null,null,null),...r?.raw,...r?.patch};}


  const readings=p=>p.records;
  const feedAt=(_p,r)=>r.feedSeconds;
  const fields={seconds:'T',every:'N',period:'period',start:'start',end:'end',feed:'feed',scatter:'scatter',
    min:'min',max:'max',step:'step',down:'down',downMax:'downMax',reduceAfter:'L1'};
  const actions=['SET','STOP','RESUME','READ'];
  const number=value=>{
    if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+(?:\.0+)?$/.test(value.trim())))return null;
    const n=Number(value);
    return Number.isSafeInteger(n)&&n>=0?n:null;
  };
  // N9 sends now every 40 s. A repeated snapshot or another field cannot renew its heartbeat.
  const fresh=(src,now)=>src.beat>0&&now>=src.beat-5000&&now-src.beat<120000;
  function mergeTelemetry(src,payload,stamp,now){
    const at=Number(stamp);
    if(!Number.isFinite(at)||at<=0||at>now+5000){
      if(payload.Link==='OFF')src.fields.Link='OFF';
      else if(!src.at)Object.assign(src.fields,payload);
      return;
    }
    if(at<src.at)return;
    if(unix(payload.now)!==null&&(!src.beat||Number(payload.now)!==Number(src.fields.now)))src.beat=at;
    src.at=at;
    Object.assign(src.fields,payload);
  }
  function observe(p,data,fresh){
    const read=field=>data[field];
    const c={},now=unix(read('now')),end=unix(read('end')),next=unix(read('next'));
    const tz=/^-?\d{1,2}$/.test(read('tz'))?Number(read('tz')):NaN;
    const offset=tz>=-12&&tz<=14?tz*3600:null;
    p.midnight=now!==null&&offset!==null?now-(now+offset)%DAY:null;
    for(const [key,field] of Object.entries(fields))c[key]=number(read(field));
    c.start=clockAt(unix(read('start')),offset);
    c.end=clockAt(end,offset);
    const open=timestamp(p.midnight,c.start),close=timestamp(p.midnight,c.end);
    p.inWindow=open!==null&&now>=open&&now<close;
    p.count=number(read('count'));
    p.next=read('run')==='RUNNING'&&next>now&&next<close?clockAt(next,offset):c.start;
    p.stopped=read('stop')==='ON';
    const phase=String(read('state')||'').slice(0,35);
    p.program=read('run');
    p.trayBusy=['GOHOME','CHUP','HOME TIMEOUT','HA NHA','Kéo nhá','Giữ nhá','Chưa về HOME'].includes(phase);
    p.spreading=phase==='DANG RAI'||phase==='Đang rải';
    p.phase=({'SAN SANG':'Theo lịch','DANG RAI':'Đang rải',
      GOHOME:'Kéo nhá',CHUP:'Chụp nhá','HOME TIMEOUT':'Chưa về HOME','HA NHA':'Hạ nhá',DUNG:'Tạm dừng','TAM DUNG':'Tạm dừng','KIEM TRA':'Kiểm tra thiết bị',LOI:'Lỗi cơ cấu'})[phase]||phase;
    p.live=fresh&&data.Link!=='OFF'&&c.seconds!==null;
    p.cfg=c;
    p.hasSettings=false;
    if(read('ready')==='MINI4'&&p.midnight!==null&&['ON','OFF'].includes(read('stop'))){
      try{validate(c);p.hasSettings=true;}catch{ /* Wait for a complete recipe. */ }
    }
    p.ready=p.live&&p.hasSettings;
    if(p.request&&p.ready){
      const q=p.request;
      // A delayed SET echo must not complete the STOP that replaced it.
      if(q.preemptedSet&&!p.stopped)return;
      const applied=q.action==='SET'?matches(c,q.cfg):q.action==='READ'?p.trayBusy:
        q.action==='STOP'?p.stopped&&!p.trayBusy&&!p.spreading&&p.program!=='RUNNING':!p.stopped;
      if(!applied)return;
      p.result=q.action==='READ'?'Đang đọc nhá':'IO đã áp dụng';
      p.request=null;
    }
  }
  const matches=(a,b)=>Object.keys(fields).every(k=>a[k]===b[k]);
  function canIssue(p,action){
    if(!p.live||!p.ready)return false;
    if(action==='STOP')return !p.request||['SET','READ'].includes(p.request.action);
    if(p.request)return false;
    if(action==='READ')return ['RUNNING','POLLING','IDLE'].includes(p.program)&&!p.trayBusy&&!p.spreading;
    if(action==='RESUME')return p.stopped&&!p.trayBusy&&p.cfg.seconds>0;
    return action==='SET';
  }
  function waitForIO(p,action,cfg,expired){
    const pending={action,cfg,preemptedSet:action==='STOP'&&p.request?.action==='SET'};
    p.request=pending;
    setTimeout(()=>{
      if(p.request!==pending)return;
      p.request=null;
      expired();
    },12000);
    return pending;
  }
  function checkCommandReply(httpOK,text){
    // The gateway includes an "error" key even on success. Check values only.
    let ack=text;
    try{ack=JSON.parse(text);}catch{ /* Plain IO reply. */ }
    const reply=ack&&typeof ack==='object'?ack.error||ack.result:ack;
    if(reply==='ERR_COMMAND_TIMEOUT'||(httpOK&&!String(reply??'').trim()))
      throw Error('Chưa nhận được phản hồi IO.');
    if(httpOK&&!ack?.error&&!/\b(ERROR|FAIL|REJECT|DENIED|LOCK|IGNORE|BUSY|INVALID|STALE|ERR_\w+)\b/i.test(reply))return;
    const error=Error(/\b(BUSY|ERR_IO_BUSY)\b/i.test(reply)?'IO đang bận.':
      /\bLOCK\b/i.test(reply)?'Kiểm tra động cơ và vị trí nhá.':'IO từ chối lệnh.');
    error.rejected=true;
    throw error;
  }
  function command(p,action,base,c){
    if(!canIssue(p,action)||p.stopped!==base.stopped||(action!=='STOP'&&!matches(base.cfg,p.cfg)))
      throw Error('Trạng thái IO đã đổi. Mở lại ao để kiểm tra.');
    if(!actions.includes(action)||!Number.isInteger(p.id)||p.id<1)throw Error('Lệnh không hợp lệ.');
    const parts=['N3','"'+action+'"'];
    if(action==='SET'){
      validate(c);
      for(const k of ['min','max','step','downMax'])if(c[k]!==p.cfg[k])throw Error('Giới hạn đã thay đổi.');
      if((c.reduceAfter==null)!==(p.cfg.reduceAfter==null))throw Error('Cài đặt IO đã thay đổi.');
      const start=timestamp(p.midnight,c.start),end=timestamp(p.midnight,c.end);
      parts.push(c.seconds,c.feed,c.scatter,c.period,c.every,start,end,c.down);
      if(c.reduceAfter!=null)parts.push(c.reduceAfter);
    }
    return parts.join(',');
  }
  const cameraId=()=>'CAM01';
  function keyField(i){
    const input=document.createElement('input');
    input.name='api_key';input.type='password';input.autocomplete='new-password';input.spellcheck=false;
    input.maxLength=512;input.dataset.camera=cameraId(i);
    input.setAttribute('aria-label','Khóa API '+cameraId(i));
    input.placeholder='Nhập khóa API';
    return input;
  }
  function cameraEdits(inputs,rows=[],toggles=[],names=[]){
    const edits=inputs.map(el=>({camera:el.dataset.camera,key:el.value.trim()})).filter(x=>x.key);
    if(edits.some(x=>x.key.length>512||/[\x00-\x1f\x7f]/.test(x.key)))throw Error('Khóa camera không hợp lệ.');
    if(new Set(edits.map(x=>x.key)).size!==edits.length)throw Error('Mỗi camera cần một khóa riêng.');
    return inputs.flatMap((el,i)=>{
      const key=el.value.trim(),enabled=toggles[i]?Number(toggles[i].checked):undefined;
      if(!key&&(enabled===undefined||enabled===Number(rows[i]?.enabled??1)))return [];
      return [{camera:el.dataset.camera,key,enabled,area:names[i]?.trim()||undefined}];
    });
  }
  // The backend editor cookie belongs to one IO at a time. Always send ioid
  // after connecting so a different tab cannot redirect a write to another pond.
  async function activate({sessionId,syncId},request){
    if(sessionId.endsWith('@simulate'))return; // Simulator owns its own callback fixture.
    const ioid=sessionId.split('@')[0],name='ket-qua-nha';
    const api=async body=>{
      const url='/api/backends'+(body?'':'?ioid='+encodeURIComponent(ioid));
      const response=await request(url,{method:body?'POST':'GET',credentials:'same-origin',redirect:'error',
        cache:'no-store',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(10000),
        body:body?JSON.stringify({...body,ioid}):undefined});
      const data=await response.json();
      if(!response.ok||(!body||body.action==='connect')&&data.ioid!==ioid)
        throw Error('Không kết nối được backend của '+ioid+'. Mở lại Sửa trang và lưu lại.');
      return data;
    };
    await api({action:'connect',sessionId});
    const backend=(await api()).backends?.find(b=>b.name===name);
    if(!backend)throw Error('Thiếu ket-qua-nha. Gộp database mẫu cho '+ioid+'.');
    const ready=c=>c?.enabled&&c.published&&!c.externalEnabled&&c.syncId===syncId;
    if(ready(backend.config))return;
    // Never enable or publish a user's modified draft under the same name.
    const d=backend,bytes=new TextEncoder().encode(JSON.stringify([d.source,d.inputSchema,d.outputSchema,d.permissions,d.contractVersion]));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!=='e2b860aa35e2859487694b9594d7252e852af9175a948a29770de9d5e8c39a1d'||d.config?.externalEnabled)
      throw Error('Backend ket-qua-nha đã được tùy chỉnh. Kiểm tra trong Backend của '+ioid+'.');
    await api({action:'configure',name,config:{enabled:true,externalEnabled:false,syncId}});
    await api({action:'publish',name});
    if(!ready((await api()).backends?.find(b=>b.name===name)?.config))
      throw Error('Chưa kích hoạt được ket-qua-nha trên '+ioid+'.');
  }
  function cameraClient(cfg,request=(url,options)=>fetch(url,options)){
    const {sessionId,syncId}=cfg;
    const url='/api/'+encodeURIComponent(sessionId)+'/'+encodeURIComponent(syncId)+'/data';
    async function call(body){
      if(!sessionId||!syncId||sessionId.includes('<<')||syncId.includes('<<'))throw Error('Chọn thiết bị và SyncID của ao.');
      let res,data;
      try{
        res=await request(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
          body:JSON.stringify(body),signal:AbortSignal.timeout(8000)});
        data=await res.json();
      }catch(e){
        if(e.message?.includes('Tài khoản đã thay đổi'))throw e;
        throw Error('Chưa nhận được phản hồi. Mở lại Thiết lập để kiểm tra.');
      }
      if(!res.ok){
        if(data?.code==='ACCOUNT_CONTEXT_CHANGED')throw Error('Phiên tài khoản đã thay đổi. Tải lại ROSA rồi mở lại Sửa trang.');
        if(/macro ["']?shrimp-camera[s-].*not found|no such table: system_macros|database(?: for [\w-]+ was)? not found/i.test(String(data?.error||data?.message||''))){
          const err=Error('Chưa có dữ liệu camera. Chọn Database mẫu → Gộp.');err.missing=true;throw err;
        }
        if(res.status===402)throw Error('Kiểm tra số dư SyncID.');
        if(res.status===429)throw Error('Quá nhiều yêu cầu. Thử lại sau.');
        throw Error('Không truy cập được cài đặt camera. Kiểm tra thiết bị và SyncID.');
      }
      const rows=Array.isArray(data)?data:data?.rows||data?.c2;
      if(!Array.isArray(rows)||rows.length!==1||rows.some((r,i)=>r.camera_id!==cameraId(i)||!(Number(r.revision)>0))){
        throw Error('Cần một CAM01 cho IO Mini. Kiểm tra database và SyncID của ao.');
      }
      return rows;
    }
    async function save(rows,edits){
      if(!edits.length)return rows;
      const changes=edits.map(x=>{
        const state=rows.find(r=>r.camera_id===x.camera);
        if(!state)throw Error('Không tìm thấy camera của ao.');
        return {...x,revision:Number(state.revision)};
      });
      const result=await call({macro:'shrimp-camera-save',updates:JSON.stringify(changes)});
      if(Number(result[0].saved)!==changes.length)throw Error('Khóa đã dùng hoặc camera vừa thay đổi. Mở lại và kiểm tra.');
      return result;
    }
    async function merge(){
      const res=await request('/api/sample-dashboards/database',{method:'POST',redirect:'error',
        headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),
        body:JSON.stringify({sessionId,syncId,mode:'merge',templateId:'monitoring-aquaculture-ponds',
          locale:'shrimp-feeding-vi'})});
      if(!res.ok||!(await res.json()).ok)throw Error('Không gộp được database mẫu. Kiểm tra thiết bị và SyncID.');
    }
    async function enable(rows){
      if(Number(rows[0]?.has_key)&&Number(rows[0]?.enabled))await activate(cfg,request);
    }
    return {read:()=>call({macro:'shrimp-cameras'}),save,merge,enable};
  }
  function showCameraStatus(inputs,rows,toggles){
    inputs.forEach((el,i)=>{
      const row=rows[i];
      el.placeholder=Number(row.has_key)?'Đã cài · nhập để đổi':'Chưa có khóa';
      toggles[i].checked=!!Number(row.enabled);
    });
  }
  // ROSA installs the selected database after collecting the setup form. Only
  // a nonce goes into the config. Keep keys in RAM until that dashboard opens.
  const handoff=Symbol.for('rosa.shrimp.setup');
  function stageKeys(cfg,edits){
    const host=window.parent,nonce=crypto.randomUUID();
    // Both the map and its expiry callback must outlive the setup iframe.
    if(!host[handoff])Object.defineProperty(host,handoff,{value:new host.Map()});
    const pending=host[handoff];
    pending.set(nonce,{sessionId:cfg.sessionId,syncId:cfg.syncId,edits,until:Date.now()+600000});
    host.setTimeout(pending.delete.bind(pending),600000,nonce);
    return nonce;
  }
  // A fresh restore writes the programs but does not simulate a power-on.
  // Only start the unmodified, paused sample. Never restart an existing schedule.
  async function startTelemetry({sessionId,syncId}){
    if(sessionId.endsWith('@simulate'))return;
    const [id,key]=sessionId.split('@');
    const cmd=async cmd=>{
      const r=await fetch('https://iot.ioeasy.com/cmd/'+encodeURIComponent(id)+'?apiKey='+encodeURIComponent(key),
        {method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},body:JSON.stringify({cmd}),signal:AbortSignal.timeout(10000)});
      const a=await r.json();
      if(!r.ok||a.error||!a.result)throw Error('Kiểm tra kết nối IO và chương trình N1.');
      return a.result;
    };
    if(/=N1-/.test(await cmd('P?')))return;
    if(await cmd('#801')!=='rosa.technology/api/'+sessionId+'/'+syncId)
      throw Error('Kiểm tra Device key và SyncID đã nạp vào #801.');
    const expected='I99-1W5D4#101,"TAM DUNG,0,0,0,"#1001.6D4#102,0[#1001.9="OFF"](D1O101.1\'0\'O101.2\'0\'D1O102\'T\'D4#101.1,"SAN SANG"D5N4)L(D5N9W40)';
    if((await cmd('N1?')).replace(/^AM OK:\s*N1=/,'')!==expected)
      throw Error('Kiểm tra chương trình mẫu IO Mini.');
    if(await cmd('#1001')==='17,60,70,300,4,1780268400,1780311600,2000,ON')await cmd('N1');
  }
  // Consume only the handoff created by this editor, after the selected
  // sample database has been installed. Reloading a saved page has no side effects.
  async function finishSetup(cfg){
    if(!cfg.cameraSetup)return;
    let pending;
    try{pending=window.parent[handoff];}catch{return;}
    const data=pending?.get(cfg.cameraSetup);
    if(!data||data.sessionId!==cfg.sessionId||data.syncId!==cfg.syncId)return;
    pending.delete(cfg.cameraSetup);
    if(data.until<=Date.now())throw Error('Mở lại Sửa trang và nhập khóa camera.');
    const edits=data.edits;
    const db=cameraClient(cfg,(url,options)=>window.parent.fetch(url,options));
    let rows;
    try{rows=await db.read();}
    catch(error){
      if(!error.missing||!edits.some(edit=>edit.key))throw error;
      await db.merge();
      rows=await db.read();
    }
    for(const edit of edits){
      const row=rows.find(r=>r.camera_id===edit.camera);
      if(!row||Number(row.revision)!==(edit.revision??1)||(!edit.revision&&edit.key&&Number(row.has_key))){
        throw Error('Dữ liệu camera đã thay đổi. Mở lại Thiết lập để kiểm tra.');
      }
    }
    await db.enable(await db.save(rows,edits));
    if(!Number(rows[0]?.has_key)&&edits.some(edit=>edit.key))await startTelemetry(cfg);
  }
  const cameras={cameraId,keyField,edits:cameraEdits,client:cameraClient,show:showCameraStatus,stageKeys,finishSetup};
  function devices(cfg){
    if(cfg.sessions?.length)return cfg.sessions;
    const demo=cfg.sessionId==='IO2620001@simulate';
    return Array.from({length:demo?4:1},(_,i)=>({title:'Ao 0'+(i+1),sessionId:i?'IO262000'+(i+1)+'@simulate':cfg.sessionId}));
  }
  function checkDevices(sessions){
    const ids=new Set(),names=new Set();
    for(const {title,sessionId} of sessions){
      if(!title||/[<>]/.test(title)||names.has(title))throw Error('Tên ao thiếu, trùng hoặc chứa ký tự không hợp lệ.');
      if(!/^IO[a-z0-9_-]+@[^\s<>@]+$/i.test(sessionId))throw Error(title+' · Kiểm tra Device key.');
      const io=sessionId.split('@')[0].toUpperCase();
      if(ids.has(io))throw Error('Mỗi ao cần một IO riêng.');
      ids.add(io);names.add(title);
    }
  }
  const api={devices,checkDevices,cameras,keys,fields,active,validate,time,hhmm,effective,readings,feedAt,fresh,mergeTelemetry,observe,canIssue,waitForIO,command,checkCommandReply,matches};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.ShrimpFeeding=api;
})(globalThis);
