(() => {
'use strict';
const $=id=>document.getElementById(id), L=window.ShrimpFeeding;
const cfg=JSON.parse($('shrimp-config').textContent);
const esc=x=>String(x??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const pondName=id=>esc(cfg.names[id-1]);
const path={
 shrimp:'M4 7 Q11 1 18 6 Q25 12 18 19 Q13 23 9 18 L6 21 L6 16 L10 15 Q14 19 17 14 Q19 10 14 10 L7 11 Z M5 7 Q2 3 1 5 M7 11 L4 15 M11 11 L9 14 M15 5 L14 10 M19 8 L17 11 M21 13 L17 13 M9 7h.3',
 close:'M5 5L19 19 M5 19L19 5',
 settings:'M3 6H9 M14 6H21 M3 17H14 M19 17H21 M14 6a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0 M19 17a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0',
 edit:'M15 5l4 4 M4 20l5-1L21 7l-4-4L5 15Z M14 20h7',
 camera:'M3 7h4l2-3h6l2 3h4v13H3Z M16 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
 clock:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M12 6v6l4 2',
 chip:'M5 5h14v14H5z M9 9h6v6H9z M9 2v3 M15 2v3 M9 19v3 M15 19v3 M2 9h3 M2 15h3 M19 9h3 M19 15h3',
 back:'M14 6l-6 6 6 6',
 expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',check:'M4 13l5 5L20 6',
 list:'M8 5h13 M8 12h13 M8 19h13 M3 5h.2 M3 12h.2 M3 19h.2'
};
const icon=k=>'<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="'+path[k]+'"/></svg>';
const btn=(a,label,cls='',more='')=>'<button type="button" class="'+cls+'" data-do="'+a+'" '+more+'>'+label+'</button>';
const option=(k,v,current)=>'<option value="'+esc(k)+'"'+(String(current)===String(k)?' selected':'')+'>'+esc(v)+'</option>';
const pill=(v,tone='')=>'<span class="pill '+tone+'">'+v+'</span>';
const diseaseText=n=>typeof n==='string'?n.trim():'';
const value=(k,n)=>k==='disease_level'?esc(diseaseText(n)||'—'):n==null?'—':k===L.keys[1]?'≈ '+n+' mm':n+'<small> / 3</small>';
const names=['Cám dư','Cỡ tôm (mm)','Tình trạng'];
const dateAt=t=>new Date(t*1000);
const dayLabel=r=>dateAt(r.at).toLocaleDateString('vi-VN');
const hour=t=>dateAt(t).toLocaleTimeString('vi-VN',{hour12:false});
const dt=t=>dayLabel({at:t})+' · '+hour(t);
cfg.sessions=L.devices(cfg);
cfg.names=cfg.sessions.map(s=>s.title);
const sessions=Object.fromEntries(cfg.sessions.map(s=>[s.sessionId.split('@')[0],s.sessionId]));
const apiFor=s=>'/api/'+encodeURIComponent(s)+'/'+encodeURIComponent(cfg.syncId);
const state={ponds:cfg.names.map((name,i)=>({
  id:i+1,io:cfg.sessions[i].sessionId.split('@')[0],camera:'CAM01',enabled:true,
  cfg:{},live:false,ready:false,records:[],last:null,request:null,historyError:false
})),log:[],links:{}};
const ponds=state.ponds.filter(p=>p.enabled);
const sources=[...new Set(ponds.map(p=>p.io))];
let focusId=1,busy=false,base,selected,toastTimer,historyRequest;
const current=()=>state.ponds[focusId-1];
const scope=p=>({pond:1,device:sessions[p.io].split('@')[0],camera:p.camera});
function message(text){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3300);
}
function fail(e){
  const el=$('drawer').open?$('error'):$('notice');
  el.textContent=e.message;el.hidden=false;
}
function note(p,text){
  state.log.unshift({id:p.id,text,at:Math.floor(Date.now()/1000),source:'IO Mini'});
  state.log.length=Math.min(state.log.length,80);
}
async function macro(p,payload){
  const response=await fetch(apiFor(sessions[p.io])+'/data',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(payload),signal:AbortSignal.timeout(8000)});
  if(!response.ok)throw Error('Chưa đọc được dữ liệu nhá.');
  const data=await response.json();
  const rows=Array.isArray(data)?data:data?.rows||data?.c2;
  if(!Array.isArray(rows))throw Error('Kiểm tra cơ sở dữ liệu nhá.');
  return rows;
}
function imageUrl(value){
  if(!value)return '';
  if(window.ROSA_SIMULATOR_CONTEXT&&window.__rosaSimulatorShimInstalled&&/^data:image\/svg\+xml;base64,[a-zA-Z0-9+/=]+$/.test(value))return value;
  if(/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(value))return value;
  try{
    const u=new URL(value,window.origin);
    if(u.username||u.password)return '';
    if(u.protocol==='https:'||u.origin===window.origin&&u.protocol==='http:')return u.href;
  }catch{}
  return '';
}
function record(row){
  const parse=(v)=>typeof v==='string'?JSON.parse(v):v;
  const image=imageUrl(row.image),raw=parse(row.raw),patch=parse(row.patch);
  if(raw)raw.disease_level=diseaseText(raw.disease_level)||null;
  if(!diseaseText(patch.disease_level))delete patch.disease_level;
  return {id:Number(row.id),revision:Number(row.revision),at:Number(row.at),status:row.status,
    feedSeconds:row.feedSeconds==null||row.feedSeconds===''?null:Number(row.feedSeconds),
    image,offline:row.status==='offline',raw,patch,edits:parse(row.edits),edited:!!Object.keys(patch).length};
}
const pageSize=10;
function olderThan(row,current){
  if(!current)return false;
  if(!row||row.at!==current.at)return !row||row.at<current.at;
  return row.id===current.id?row.revision<current.revision:row.id<current.id;
}
function setLatest(p,row){
  p.last=row;
  p.historyError=false;
  if(p.watch&&row&&row.id!==p.watch.previous)clearWatch(p);
}
function clearWatch(p){
  if(p.watch)clearTimeout(p.watch.timer);
  p.watch=null;
}
// Only recheck the stored result during a tray cycle, if the stream missed the callback.
function watchTray(p){
  if(p.watch||cache[p.io]?.poll)return;
  const watch=p.watch={previous:p.last?.id,remaining:7};
  const check=async()=>{
    if(p.watch!==watch)return;
    if(!document.hidden)await refreshHistory(p.io);
    if(p.watch!==watch)return;
    if(--watch.remaining)watch.timer=setTimeout(check,15000);
    else clearWatch(p);
  };
  watch.timer=setTimeout(check,12000);
}
async function openHistory(p,page=1,anchor=0,quiet=false){
  if(!quiet)modal('readings',p.id,null,true);
  const request=historyRequest={page,anchor},previous=p.last;
  const active=()=>historyRequest===request&&$('drawer').open;
  try{
    const rows=await macro(p,{macro:'shrimp-history-page',...scope(p),anchor,skip:(page-1)*pageSize});
    if(!active())return;
    const records=rows.filter(row=>row.id!=null).map(record);
    if(!records.length&&page>1)throw Error('Trang này không còn dữ liệu.');
    if(page===1&&!anchor){
      const first=records[0]||null;
      // A callback may have arrived while this page was in flight.
      if(p.last!==previous&&olderThan(first,p.last))
        return openHistory(p,1,0,true);
      setLatest(p,first);
      render();
    }
    p.records=records;
    p.page=page;
    p.total=Number(rows[0]?.total)||records.length;
    p.anchor=Number(rows[0]?.anchorId)||0;
    const scroll=$('panel').scrollTop;
    modal('readings',p.id);
    if(quiet)$('panel').scrollTop=scroll;
  }catch(error){
    if(!active())return;
    if(!quiet)$('panel').innerHTML='';
    fail(Error(error.name==='TimeoutError'?'Tải lịch sử quá lâu.':'Không tải được lịch sử đọc nhá.'));
    footer(btn('history-retry','Thử lại','primary'));
    $('actions').hidden=false;
  }
}
function historyFooter(p){
  const pages=Math.ceil(p.total/pageSize);
  if(pages<=1)return;
  const move=(n,label)=>btn('history-page',label,'','data-value="'+n+'"'+(n<1||n>pages?' disabled':''));
  footer(move(p.page-1,'‹ Trước')+'<span aria-live="polite">Trang '+p.page+' / '+pages+'</span>'+move(p.page+1,'Sau ›'));
}
async function refreshHistory(only){
  await Promise.all(ponds.filter(p=>!only||only===p.io).map(async p=>{
    const token=p.latestToken=Symbol(),previous=p.last;
    try{
      const rows=await macro(p,{macro:'shrimp-latest',bindings:JSON.stringify([scope(p)])});
      if(token!==p.latestToken)return;
      const row=rows[0]?.id!=null?record(rows[0]):null;
      if(p.last!==previous&&olderThan(row,p.last))return;
      setLatest(p,row);
      const first=p.records[0],dlg=$('drawer');
      if(dlg.open&&dlg.classList.contains('reading-history')&&p===current()&&p.page===1&&!historyRequest&&
          (first?.id!==p.last?.id||first?.revision!==p.last?.revision||first?.status!==p.last?.status))
        void openHistory(p,1,0,true);
    }catch{if(token===p.latestToken)p.historyError=true;}
  }));
  render();
}
const cache={};
let serverOffset=0;
const serverNow=()=>Date.now()+serverOffset;
function expireLinks(){
  for(const [io,src] of Object.entries(cache)){
    if(state.links[io]&&!L.fresh(src,serverNow()))updatePond(io,src);
  }
}
function applyTelemetry(io,payload,stamp){
  const src=cache[io];
  if(!src||!payload||typeof payload!=='object')return;
  L.mergeTelemetry(src,payload,stamp,serverNow());
  updatePond(io,src);
}
function updatePond(io,src){
  for(const p of ponds.filter(p=>p.io===io)){
    const wasBusy=p.trayBusy;
    L.observe(p,src.fields,L.fresh(src,serverNow()));
    if(!wasBusy&&p.trayBusy&&p.live)watchTray(p);
    if(p.result){
      note(p,p.result);message(cfg.names[p.id-1]+' · '+p.result);
      delete p.result;
    }
  }
  state.links[io]=ponds.some(p=>p.io===io&&p.live);
  render();
}
async function snapshot(io){
  const src=cache[io];
  try{
    const r=await fetch(apiFor(src.session)+'/iotelemetry',{cache:'no-store',signal:AbortSignal.timeout(6000)});
    if(!r.ok)return;
    const date=Date.parse(r.headers.get('Date'));
    if(Number.isFinite(date))serverOffset=date-Date.now();
    const {c2}=await r.json();
    if(c2?.payload)applyTelemetry(io,c2.payload,c2.serverTime);
  }catch{ /* The stream retries independently of the history connection. */ }
}
function subscribe(session,io){
  let historyTimer;
  const stream=new EventSource('/api/'+encodeURIComponent(session)+'/stream?historyMs=0');
  stream.onmessage=e=>{
    let event;
    try{event=JSON.parse(e.data);}catch{return;}
    if(io&&event.type==='telemetry')applyTelemetry(io,event.payload,event.serverTime);
    if(event.type==='iodata_changed'&&(!event.macro||event.macro.startsWith('shrimp-'))){
      clearTimeout(historyTimer);historyTimer=setTimeout(()=>refreshHistory(io),220);
    }
  };
  let connected=false;
  stream.onopen=()=>{
    if(connected){if(io)snapshot(io);refreshHistory(io);}
    connected=true;
  };
  window.addEventListener('pagehide',()=>stream.close(),{once:true});
}
function commandUrl(session){
  const sep=session.indexOf('@');
  if(sep<1||sep>=session.length-1||session.includes('<<'))throw Error('Kiểm tra Device key trong cài đặt.');
  if((session.endsWith('@simulate')||window.ROSA_SIMULATOR_CONTEXT)&&!window.__rosaSimulatorShimInstalled)
    throw Error('Chỉ dùng thiết bị thử trong khung xem của Simulator.');
  return 'https://iot.ioeasy.com/cmd/'+encodeURIComponent(session.slice(0,sep))+'?apiKey='+encodeURIComponent(session.slice(sep+1));
}
async function issue(action,settings){
  expireLinks();
  const p=current(),target=commandUrl(sessions[p.io]);
  const cmd=L.command(p,action,base,settings);
  const resolved=await window.AIBridgeCommandTemplate.resolveCommandTemplate(cmd);
  if(L.command(p,action,base,settings)!==cmd)throw Error('Kiểm tra lại lệnh.');
  const pending=L.waitForIO(p,action,settings,()=>{
    report(p,'Chưa có phản hồi từ IO');
    render();
    void snapshot(p.io);
  });
  close();render();
  // Leave the other ponds and the pause button available while HTTP is in flight.
  void dispatch(p,pending,target,resolved);
}
function report(p,text){
  note(p,text);message(cfg.names[p.id-1]+' · '+text);
}
async function sendCommand(target,cmd){
  const r=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({cmd}),signal:AbortSignal.timeout(7000)});
  L.checkCommandReply(r.ok,await r.text());
}
async function dispatch(p,pending,target,resolved){
  const {action}=pending;
  try{
    await sendCommand(target,resolved);
    if(p.request!==pending)return;
    if(action==='READ')watchTray(p);
    note(p,'Gửi '+({STOP:'tắt cho ăn',RESUME:'bật cho ăn',SET:'cấu hình',READ:'đọc nhá'})[action]);
  }catch(error){
    if(p.request!==pending)return;
    if(error.rejected){p.request=null;render();report(p,error.message);return;}
    report(p,'Chưa rõ kết quả · Kiểm tra lại IO');
  }
  await snapshot(p.io);
  if(cache[p.io].poll)for(const delay of [1500,4000,8500]){
    setTimeout(()=>{if(p.request===pending)void snapshot(p.io);},delay);
  }
}
const unclear=r=>L.keys.every(k=>r.raw?.[k]==null)?'Chưa có chỉ số':'Thiếu chỉ số';
function status(p,r=p.last){
  if(!r)return pill('Chưa có ảnh','gray');
  if(Object.keys(r.patch).length)return pill('Đã sửa tay','blue');
  if(r.status==='waiting')return pill('Đang đọc','blue');
  if(r.offline)return pill('Mất camera','warn');
  if(r.status==='lost')return pill('AI thất bại','warn');
  if(r.status==='unclear')return pill(unclear(r),'warn');
  return pill('Đã đọc');
}
function tray(p,r=p.last){
  if(!r?.image)return '<span class="noimage">'+icon('camera')+'</span>';
  return '<img class="tray" referrerpolicy="no-referrer" loading="lazy" src="'+esc(r.image)+'" alt="Nhá '+pondName(p.id)+'">';
}
const twoDigits=n=>String(n).padStart(2,'0');
function readingTime(p,r){
  if(!(r?.at>0))return '';
  const date=dateAt(r.at);
  if(!Number.isFinite(date.getTime()))return '';
  return '<time class="reading-time" id="reading-time-'+p.id+'" datetime="'+date.toISOString()+'" title="'+dt(r.at)+'">'+
    twoDigits(date.getDate())+'/'+twoDigits(date.getMonth()+1)+' · '+hour(r.at)+'</time>';
}
function measurements({leftover_level:food,shrimp_length_mm:size}) {
  const amount=['Hết','Ít','Vừa','Nhiều'][food];
  const residue=amount?amount+' <small>'+food+'/3</small>':'—';
  return '<span class="residue"><small>Cám dư</small><b class="'+(food>=2?'hot':'')+'">'+residue+'</b></span>'+
    '<span><small>Cỡ tôm</small><b>'+value('shrimp_length_mm',size)+'</b></span>';
}
function diseaseNote(v) {
  return '<span class="ai-note"><b>'+names[2]+'</b> '+value('disease_level',v.disease_level)+'</span>';
}
function card(p) {
  const {cfg:c,last:r}=p, v=L.effective(r), live=p.live;
  const phase=!sessions[p.io]?'Chưa gán IO':!live?'Ngoại tuyến':p.request?'Chờ IO':
    p.trayBusy?p.phase:p.stopped?'':p.spreading?'Đang rải':c.seconds===0?'Đang nghỉ':
    p.program==='IDLE'?'Lịch đã dừng':!p.inWindow?'Chờ giờ ăn':p.phase||'Theo lịch';
  const scheduled=live&&!p.request&&!p.stopped&&c.seconds>0&&p.next!=null&&phase==='Theo lịch';
  const on=p.ready&&!p.stopped;
  const switchLabel=(on?'Tắt':'Bật')+' cho ăn · '+pondName(p.id);
  const toggle=btn('toggle','<span>'+(p.ready?(on?'ON':'OFF'):'—')+'</span><i></i>','feed-switch',
    'role="switch" aria-checked="'+!!on+'" aria-label="'+switchLabel+'" title="'+switchLabel+'" '+
    (L.canIssue(p,on?'STOP':'RESUME')?'':'disabled'));
  const period=c.period!=null?' / '+c.period/60+' phút':'';
  const stamp=readingTime(p,r);
  const result=r?(r.edited||r.status!=='ok'?status(p):''):p.historyError?'Chưa có dữ liệu nhá':'Chưa đọc nhá';
  const trayLabel=r?.status==='lost' && !r.edited?'Nhập tay':'Xem và sửa';
  return '<div class="card-top"><button data-do="details" class="pond-name" title="Nhật ký '+pondName(p.id)+'">'+pondName(p.id)+'</button>'+
      '<span class="io" title="'+(live?'Trực tuyến':'Ngoại tuyến')+'"><i class="dot '+(live?'':'off')+'"></i>'+esc(p.io)+'</span>'+
      toggle+'</div>'+
    '<div class="dose-line"><div class="dose"><b>'+(c.seconds??'—')+'</b> s / lượt'+period+'</div>'+
    (phase?'<div class="schedule">'+(scheduled?'<small>Lượt kế</small><b>'+L.time(p.next)+'</b>':
        '<span class="phase '+(L.active(p)?'moving':'')+'">'+esc(phase)+'</span>')+'</div>':'')+'</div>'+
    '<div class="tray-box">'+btn('camera-settings',icon('settings')+'Camera','camera-settings',
      'title="Cài đặt camera" aria-label="Cài đặt camera '+pondName(p.id)+'"')+
    '<button class="tray-reading" data-do="vision" aria-label="'+trayLabel+' nhá '+pondName(p.id)+'" aria-describedby="'+(stamp?'reading-time-'+p.id+' ':'')+'metrics-'+p.id+'" title="'+trayLabel+'" '+(!r?'disabled':'')+'>'+
      '<span class="photo">'+tray(p)+stamp+'</span>'+
      '<span class="measurements" id="metrics-'+p.id+'">'+measurements(v)+(r?icon('edit'):'')+'</span>'+diseaseNote(v)+
      (result?'<span class="reading-state">'+result+'</span>':'')+'</button></div>';
}
function pondShell(p){
  return '<article class="pond" data-id="'+p.id+'" aria-label="'+pondName(p.id)+'">'+
    '<div class="pond-body" style="display:contents"></div>'+
    '<div class="ops">'+btn('read-tray',icon('camera')+'Đọc nhá','read-tray','aria-label="Đọc nhá ngay '+pondName(p.id)+'"')+
    btn('readings',icon('clock')+'Lịch sử<span class="tray-suffix">đọc nhá</span>','open-readings','title="Lịch sử đọc nhá" aria-label="Lịch sử đọc nhá '+pondName(p.id)+'"')+
    btn('config',icon('settings')+'Chỉnh cho ăn','primary')+'</div></article>';
}
function events(rows,details=false) {
  return rows.map(e=>'<div class="event" data-id="'+e.id+'"><time>'+dt(e.at)+'</time><span class="node"></span>'+
    '<b>'+pondName(e.id)+'</b><span class="desc">'+esc(e.text)+'</span><small>'+esc(e.source)+'</small></div>'+
    (details&&e.details?.before?'<div class="diff">'+diff(e.details.before,e.details.after)+'</div>':'')).join('')||'<p class="empty">Chưa có hoạt động.</p>';
}
function diff(a,b) {
  const labels={seconds:'Thời lượng',min:'Sàn',max:'Trần',step:'Bước',every:'Đọc nhá sau',start:'Mở',end:'Kết thúc',period:'Chu kỳ',feed:'Đẩy cám',scatter:'Đĩa rải',down:'Độ sâu thả nhá',reduceAfter:'Dư mức 1 liên tiếp'};
  const val=(k,v)=>['start','end'].includes(k)?L.time(v):k==='period'?v/60+' phút':k==='seconds'?v+' s':k==='every'?v+' lượt':k==='reduceAfter'?v+' lần':v??'—';
  return Object.keys(b).filter(k=>k!=='mode' && (labels[k]||L.keys.includes(k)) && (k!=='disease_level'||diseaseText(b[k])) && a[k]!==b[k]).map(k=>esc(labels[k]||names[L.keys.indexOf(k)])+' <b>'+esc(val(k,a[k]))+' → '+esc(val(k,b[k]))+'</b>').join(' · ');
}
function showHistory(){
  const id=Number($('logpond').value);
  $('all-events').innerHTML=events(state.log.filter(e=>!id||id===e.id),true);
}
function render(){
  $('work').hidden=false;
  $('farm').textContent=cfg.title+' · '+ponds.filter(p=>p.live).length+'/'+ponds.length+' IO Mini';
  // Keep the action buttons mounted between pointerdown and click during telemetry updates.
  const list=$('ponds');
  if(!list.childElementCount)list.innerHTML=ponds.map(pondShell).join('')||'<div class="empty">Chưa có ao.</div>';
  ponds.forEach((p,i)=>{
    const el=list.children[i],html=card(p);
    if(p.html!==html){el.querySelector('.pond-body').innerHTML=html;p.html=html;}
    el.querySelector('.read-tray').disabled=!L.canIssue(p,'READ');
  });
  if($('drawer').open&&$('settings-state'))syncSettings(current());
}
const field=(label,name,v,min=0,max=86400,unit='',step=1)=>
  '<label>'+label+'<span class="field"><input type="number" inputmode="decimal" name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'" required>'+unit+'</span></label>';
const select=(label,name,choices,active)=>'<label>'+label+'<select name="'+name+'">'+Object.entries(choices).map(([k,v])=>option(k,v,active)).join('')+'</select></label>';
const when=(label,name,t)=>'<label>'+label+'<input type="time" name="'+name+'" value="'+(t==null?'':L.time(t))+'" required></label>';
const visionConfig='https://vision.ioeasy.com/config';
async function savedCameraKey(p,signal){
  // The editor session is shared between tabs. Pin both calls to this pond.
  const ioid=p.io,options={credentials:'same-origin',cache:'no-store',redirect:'error',signal};
  const auth=await fetch('/api/backends',{...options,method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'connect',ioid,sessionId:sessions[ioid]})});
  if(!auth.ok||(await auth.json()).ioid!==ioid)throw Error('Phiên thiết bị không khớp.');
  const query=new URLSearchParams({ioid,syncId:cfg.syncId,name:'ket-qua-nha'});
  const res=await fetch('/api/ai-cameras/'+encodeURIComponent(p.camera)+'/events?'+query,options);
  if(!res.ok)throw Error('Không tải được cấu hình Vision.');
  const url=new URL((await res.json()).config_url),key=url.searchParams.get('apikey');
  if(url.origin+url.pathname!==visionConfig||!key)throw Error('Liên kết Vision không hợp lệ.');
  return key;
}
async function cameraSettings(p){
  const C=L.cameras,sessionId=sessions[p.io],client=C.client({sessionId,syncId:cfg.syncId});
  const demo=sessionId.endsWith('@simulate')||!!window.ROSA_SIMULATOR_CONTEXT;
  $('panel').innerHTML='<div id="camera-form"><label id="camera-key">Khóa API camera</label>'+
    '<div class="line"><label class="camera-check"><input type="checkbox" disabled>Bật camera</label>'+
    '<button type="button" id="camera-config" disabled>Cấu hình Vision ↗</button></div></div>';
  footer(btn('close','Hủy')+'<button type="button" class="primary" id="camera-save" disabled>Lưu</button>');
  const form=$('camera-form'),key=C.keyField(0),enabled=form.querySelector('input'),link=$('camera-config'),save=$('camera-save');
  const active=()=>form.isConnected&&$('drawer').open;
  key.disabled=true;key.placeholder='Đang tải…';$('camera-key').append(key);
  let rows,savedKey='';
  try{rows=await client.read();}
  catch(e){if(active()){key.placeholder='Chưa tải được';fail(e);}return;}
  if(!active())return;
  C.show([key],rows,[enabled]);
  key.disabled=enabled.disabled=save.disabled=false;
  const update=()=>{link.disabled=demo||!(key.value.trim()||savedKey);};
  key.oninput=update;
  link.onclick=()=>{
    const value=key.value.trim()||savedKey;
    if(value&&!demo)window.open(visionConfig+'?apikey='+encodeURIComponent(value),'_blank','noopener,noreferrer');
  };
  save.onclick=async()=>{
    $('error').hidden=true;
    key.disabled=enabled.disabled=save.disabled=true;
    try{
      const edits=C.edits([key],rows,[enabled]);
      if(edits.length){
        rows=await client.save(rows,edits);
        if(key.value.trim())savedKey=key.value.trim();
        key.value='';C.show([key],rows,[enabled]);
      }
      if(!demo)await client.enable(rows);
      if(active()){close();message('Đã lưu camera · '+cfg.names[p.id-1]);}
    }catch(e){
      if(active()){key.disabled=enabled.disabled=save.disabled=false;update();fail(e);}
    }
  };
  if(demo||!Number(rows[0].has_key))return;
  const revision=rows[0].revision;
  link.textContent='Đang tải Vision…';
  try{
    const value=await savedCameraKey(p,AbortSignal.timeout(20000));
    if(active()&&rows[0].revision===revision)savedKey=value;
  }catch{
    if(active()&&rows[0].revision===revision&&!key.value.trim())fail(Error('Chưa mở được Vision. Kiểm tra khóa camera và mở lại.'));
  }finally{
    if(active()){link.textContent='Cấu hình Vision ↗';update();}
  }
}
function close(){ historyRequest=null;$('drawer').close(); }
function footer(html){$('actions').innerHTML=html;}
function modal(view,id=focusId,recordId=null,loading=false){
  historyRequest=null;
  focusId=id;$('error').hidden=true;
  const p=current(),dlg=$('drawer'),panel=$('panel');
  const titles={camera:'Cài đặt camera',all:'Nhật ký',readings:'Lịch sử đọc nhá',config:'Chỉnh cho ăn',vision:'Đọc nhá',log:'Nhật ký'};
  $('heading').textContent=view==='all'?titles.all:(titles[view]?titles[view]+' · ':'')+cfg.names[id-1];
  dlg.classList.toggle('reading-history',view==='readings');
  footer('');
  if(view==='readings'){
    if(loading)panel.innerHTML='<p class="empty" role="status">Đang tải lịch sử…</p>';
    else{panel.innerHTML=trayLog(p);historyFooter(p);}
  }
  if(view==='camera')void cameraSettings(p);
  if(view==='config'){
    base=null;
    panel.innerHTML='<div id="settings-state" role="status" hidden></div><div id="settings-form"></div>';
    footer(btn('close','Hủy')+btn('save','Lưu thay đổi','primary'));
    syncSettings(p);
    if(!p.ready)void snapshot(p.io);
  }
  if(view==='vision')vision(recordId);
  if(view==='log')panel.innerHTML=events(state.log.filter(e=>e.id===p.id),true);
  if(view==='all'){
    panel.innerHTML=select('Ao nuôi','logpond',Object.fromEntries([['','Tất cả ao'],...ponds.map(a=>[a.id,cfg.names[a.id-1]])]),'')+'<div id="all-events"></div>';
    const picker=panel.querySelector('select');
    picker.id='logpond';picker.onchange=showHistory;showHistory();
  }
  panel.scrollTop=0;
  $('actions').hidden=!$('actions').childElementCount;
  if(!dlg.open)dlg.showModal();
}
function fillSettings(p){
  const c=p.hasSettings?p.cfg:{};
  base={cfg:{...c},stopped:p.stopped,loaded:!!p.hasSettings,dirty:false};
  $('settings-form').innerHTML='<form id="edit"><div class="seconds"><label for="seconds">Thời gian rải mỗi lượt</label>'+
      '<div class="stepper">'+btn('less','−','square','aria-label="Giảm một giây"')+
      '<input id="seconds" name="seconds" aria-label="Thời gian rải mỗi lượt" type="number" inputmode="numeric" min="'+(c.min??'')+'" max="'+(c.max??'')+'" value="'+(c.seconds??'')+'" required><span>giây</span>'+
      btn('more','+','square','aria-label="Tăng một giây"')+'</div></div>'+
      slider('Đẩy cám','feed',c.feed)+slider('Đĩa rải','scatter',c.scatter)+
      '<label>Độ sâu thả nhá<input type="text" inputmode="numeric" pattern="[0-9]+" name="down" value="'+esc(c.down)+'" required></label>'+
      '<details class="timing"><summary>Lịch rải và đọc nhá</summary><div class="fields">'+
        when('Bắt đầu','start',c.start)+when('Kết thúc','end',c.end)+
        field('Rải mỗi','period',c.period==null?'':c.period/60,1,1440,'phút')+field('Đọc nhá sau','every',c.every,1,1440,'lượt')+
        (c.reduceAfter==null?'':field('Giảm khi dư mức 1 liên tiếp','reduceAfter',c.reduceAfter,1,1440,'lần'))+
      '</div><small id="estimate"></small></details></form>';
  const form=$('edit');
  form.oninput=updateControls;
  form.addEventListener('invalid',e=>{
    const section=e.target.closest('details');
    if(section)section.open=true;
  },true);
  if(base.loaded)refreshControls();
  else for(const field of form.elements)field.disabled=true;
}
function syncSettings(p){
  const changed=base&&p.hasSettings&&(!base.loaded||base.stopped!==p.stopped||!L.matches(base.cfg,p.cfg));
  if(!base||(changed&&!base.dirty))fillSettings(p);
  const conflict=changed&&base.dirty;
  const status=$('settings-state');
  status.textContent=!p.ready?(base.loaded?'Thông số gần nhất · Chờ IO kết nối':'Đang chờ thông số IO'):
    p.request?'Chờ IO phản hồi':conflict?'Thông số IO đã đổi. Mở lại để kiểm tra.':'';
  status.hidden=!status.textContent;
  $('actions').querySelector('[data-do="save"]').disabled=!!conflict||!L.canIssue(p,'SET');
}
function formData(){
  const el=$('edit');if(!el.reportValidity())return null;
  return Object.fromEntries(new FormData(el));
}
function slider(label,key,n){
  return '<div class="motor"><label for="'+key+'">'+label+'</label>'+
    '<output for="'+key+'" id="'+key+'-out">'+(n??'—')+'</output>'+
    '<input name="'+key+'" id="'+key+'" type="range" min="45" max="100" value="'+(n??'')+'" step="1" '+(n==null?'hidden':'')+'></div>';
}
function updateControls(){
  base.dirty=true;
  refreshControls();
}
function refreshControls(){
  const input=$('seconds');
  for(const [action,limit] of [['less','min'],['more','max']]){
    $('edit').querySelector('[data-do="'+action+'"]').disabled=input.valueAsNumber===Number(input[limit]);
  }
  for(const name of ['feed','scatter']){
    const range=$(name);
    $(name+'-out').value=range.value;
    range.style.setProperty('--level',100*(range.valueAsNumber-45)/55+'%');
  }
  estimate();
}
function estimate(){
  const e=$('edit').elements;
  const n=Number(e.every.value);
  const min=t=>t.valueAsNumber/60000;
  const total=Math.ceil((min(e.end)-min(e.start))/Number(e.period.value));
  const calls=Number(e.seconds.value)>0?Math.floor(Math.max(0,total-1)/n):0;
  $('estimate').textContent=Number.isFinite(calls)?'Dự kiến '+calls+' lần đọc nhá / ngày':'';
}
function saveSettings(){
  const data=formData();if(!data)return;
  const c={...base.cfg};
  if(data.reduceAfter!=null)c.reduceAfter=Number(data.reduceAfter);
  for(const k of ['seconds','start','end','period','every','feed','scatter','down']){
    const v=data[k];
    c[k]=['start','end'].includes(k)?v.replace(':',''):k==='period'?Number(v)*60:Number(v);
  }
  L.validate(c);
  if(!diff(base.cfg,c))throw Error('Chưa thay đổi tham số.');
  return issue('SET',c);
}
function feedText(p,r) {
  const seconds=L.feedAt(p,r);
  return Number.isFinite(seconds)?seconds+' s':'—';
}
function photoButton(p,r,large=false){
  if(!r.image)return '<span class="noimage" aria-label="Không có ảnh">'+icon('camera')+'</span>';
  return btn('enlarge',tray(p,r)+icon('expand'),large?'zoom':'thumb',
    'data-value="'+r.id+'" aria-label="Phóng to ảnh '+pondName(p.id)+' '+dayLabel(r)+' '+hour(r.at)+'"');
}
function enlargePhoto(p,id){
  const r=L.readings(p).find(item=>item.id===Number(id))||(p.last?.id===Number(id)?p.last:null);
  if(!r?.image)return;
  $('photo-heading').textContent=cfg.names[p.id-1]+' · '+dayLabel(r)+' · '+hour(r.at);
  $('photo-time').textContent='Thước 10 cm · '+feedText(p,r)+'/lượt';
  $('photo-frame').innerHTML=tray(p,r);
  $('photo-viewer').showModal();
}
function trayLog(p){
  const records=L.readings(p);
  if(!sessions[p.io])return '<p class="empty">Chưa gán IO cho ao.</p>';
  if(p.historyError&&!records.length)return '<p class="empty">Chưa kết nối được dữ liệu nhá.</p>';
  if(!records.length)return '<p class="empty">Chưa có lần đọc nhá.</p>';
  const rows=records.map(r=>{
    const v=L.effective(r);
    const source=Object.keys(r.patch).length?'Sửa tay':r.offline?'Mất camera':
      r.status==='lost'?'Lỗi AI':r.status==='waiting'?'Chờ AI':r.status==='unclear'?unclear(r):'';
    const t=dayLabel(r)+' · '+hour(r.at);
    const timeCell=btn('reading-detail','<small>'+dayLabel(r)+'</small><time>'+hour(r.at)+'</time>'+
      (source?'<small class="origin">'+source+'</small>':''),'record-time',
      'data-value="'+r.id+'" aria-label="Chi tiết '+t+'"');
    const size=v.shrimp_length_mm==null?'—':'≈'+v.shrimp_length_mm, note=diseaseNote(v);
    return '<tr data-survey="'+r.id+'"><td>'+timeCell+'</td><td>'+photoButton(p,r)+'</td>'+
      '<td class="'+(v.leftover_level>=2?'hot':'')+'">'+(v.leftover_level??'—')+'</td>'+
      '<td>'+size+'</td><td><b>'+feedText(p,r)+'</b></td></tr>'+
      '<tr class="reading-note"><td colspan="5">'+note+'</td></tr>';
  });
  return '<table class="readings" aria-label="Lịch sử đọc nhá '+pondName(p.id)+'"><thead><tr>'+
    ['Thời gian','Ảnh','Cám dư','Cỡ tôm <span>(mm)</span>','Mức rải'].map(s=>'<th scope="col">'+s+'</th>').join('')+
    '</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
}
function vision(recordId){
  const p=current(),panel=$('panel');
  const r=recordId==null?p.last:L.readings(p).find(x=>x.id===recordId);
  if(!r){panel.innerHTML='<p class="empty">Chưa có lần đọc nhá.</p>';footer(btn('close','Đóng'));return;}
  selected=r;
  const v=L.effective(r),editable=!p.historyError;
  const revised=Object.keys(r.patch).length>0;
  const controls=L.keys.map((k,i)=>{
    const val=r.patch[k]??'';
    const editor=i===2?'<input type="text" aria-label="'+names[i]+'" maxlength="240" name="'+k+'" value="'+esc(val)+'" placeholder="Theo AI">':
      i===1?'<input aria-label="'+names[i]+'" type="number" step="0.1" min="0.1" max="999" name="'+k+'" value="'+esc(val)+'" placeholder="Theo AI">':
      '<select name="'+k+'" aria-label="'+names[i]+'">'+option('','Theo AI',val)+
        [0,1,2,3].map(n=>option(n,n,val)).join('')+'</select>';
    return '<span>'+names[i]+'</span><span>'+value(k,r.raw?.[k])+'</span>'+
      (editable?editor:'<b>'+value(k,v[k])+'</b>');
  }).join('');
  panel.innerHTML='<div class="line"><b>'+dayLabel(r)+' · '+hour(r.at)+'</b>'+status(p,r)+'</div>'+
    (!r.image?'':'<div class="detail-photo">'+photoButton(p,r,true)+'<span>Thước 10 cm</span></div>')+
    (recordId!==null?'<div class="line">Mức rải <b>'+feedText(p,r)+'/lượt</b></div>':'')+
    '<form id="edit"><div class="matrix"><b>Chỉ số</b><b>AI gốc</b><b>'+(editable?'Sửa tay':'Đã dùng')+'</b>'+controls+'</div>'+
    (editable?'<label>Ghi chú (tùy chọn)<input name="reason" maxlength="150"></label>':'')+'</form>'+
    (r.edits.length?'<details><summary>Lịch sử chỉnh sửa</summary>'+r.edits.slice().reverse().map(e=>'<div class="audit"><b>'+esc(e.by)+'</b> · '+dt(e.at)+(e.reason?'<br>'+esc(e.reason):'')+'<div>'+diff(e.before,e.after)+'</div></div>').join('')+'</details>':'');
  const back=recordId!==null?btn('history-back',icon('back')+'Lịch sử'):btn('close','Hủy');
  footer(editable?back+(revised?btn('undo','Bỏ ghi đè'):'')+btn('override','Lưu kết quả','primary'):back);
}
async function setOverride(undo){
  const p=current(),r=selected;
  if(undo)for(const k of L.keys)$('edit').elements[k].value='';
  const d=formData();if(!d)return;
  const patch={};
  for(const k of L.keys)if(d[k].trim()!=='')patch[k]=k==='disease_level'?d[k].trim():Number(d[k]);
  if(JSON.stringify(patch)===JSON.stringify(r.patch))throw Error('Chưa thay đổi chỉ số nào.');
  const [saved]=await macro(p,{macro:'shrimp-correct',...scope(p),tray:r.id,expected:r.revision,
    patch:JSON.stringify(patch),operator:cfg.operator,reason:d.reason.trim()});
  await refreshHistory(p.io);
  if(Number(saved?.saved)!==1)throw Error('Lần đọc đã thay đổi. Mở lại để kiểm tra.');
  close();message('Đã lưu kết quả · '+cfg.names[p.id-1]);
}
async function handle(a,v,id){
  $('error').hidden=true;
  switch(a){
    case 'close':return close();
    case 'camera-settings':return modal('camera',id);
    case 'details':return modal('log',id);
    case 'reading-detail':return modal('vision',focusId,Number(v));
    case 'enlarge':return enlargePhoto(current(),v);
    case 'override':case 'undo':return setOverride(a==='undo');
    case 'more':case 'less':{
      const number=$('seconds');if(a==='more')number.stepUp();else number.stepDown();
      return updateControls();
    }
    case 'save':return saveSettings();
    case 'read-tray':case 'toggle':{
      const p=state.ponds[id-1];
      focusId=id;base={cfg:{...p.cfg},stopped:p.stopped};
      return issue(a==='read-tray'?'READ':p.stopped?'RESUME':'STOP');
    }
    case 'readings':return void openHistory(state.ponds[id-1]);
    case 'history-retry':return void openHistory(current(),historyRequest.page,historyRequest.anchor);
    case 'history-back':return modal('readings',id);
    case 'history-page':{
      const p=state.ponds[id-1],page=Number(v);
      if(!Number.isInteger(page)||page<1||page>Math.ceil(p.total/pageSize))return;
      return void openHistory(p,page,page===1?0:p.anchor);
    }
  }
  modal(a,id);
}
function initThemePicker(){
  const toggle=$('theme-picker-toggle'),menu=$('theme-picker-menu');
  const options=Array.from(menu.querySelectorAll('[data-theme-option]'));
  const key='sample-dashboard-theme';
  const selectTheme=(id,persist)=>{
    if(!options.some(o=>o.dataset.themeOption===id))id='neumorphism';
    document.documentElement.setAttribute('data-theme',id);
    for(const button of options){
      const active=button.dataset.themeOption===id;
      button.setAttribute('aria-checked',String(active));
      button.setAttribute('aria-pressed',String(active));
    }
    if(persist)try{localStorage.setItem(key,id);}catch{}
  };
  const open=value=>{
    menu.classList.toggle('is-open',value);
    toggle.setAttribute('aria-expanded',String(value));
    if(value)menu.querySelector('[aria-checked=true]').focus({preventScroll:true});
  };
  toggle.onclick=()=>open(!menu.classList.contains('is-open'));
  menu.onclick=event=>{
    const option=event.target.closest('[data-theme-option]');
    if(!option)return;
    selectTheme(option.dataset.themeOption,true);open(false);toggle.focus();
  };
  document.addEventListener('click',e=>{if(!e.target.closest('#theme-picker'))open(false);});
  document.addEventListener('keydown',e=>{
    if(!menu.classList.contains('is-open'))return;
    if(e.key==='Escape'){open(false);toggle.focus();}
    if(['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();
      options[(options.indexOf(document.activeElement)+(e.key==='ArrowUp'?-1:1)+options.length)%options.length].focus();
    }
  });
  window.addEventListener('storage',e=>{if(e.key===key)selectTheme(e.newValue,false);});
  selectTheme(document.documentElement.getAttribute('data-theme'),false);
}
function init(){
  initThemePicker();
  $('filters')?.closest('.toolbar')?.remove();
  $('logo').innerHTML=icon('shrimp');
  $('close').innerHTML=icon('close');
  $('history').innerHTML=icon('list')+'<span>Nhật ký</span>';
  $('history').onclick=()=>modal('all');
  $('close').onclick=close;
  $('drawer').addEventListener('close',()=>{
    if(!$('drawer').open&&$('camera-form')){$('panel').replaceChildren();footer('');}
  });
  const viewer=$('photo-viewer');
  $('close-photo').innerHTML=icon('close');
  $('close-photo').onclick=()=>viewer.close();
  viewer.onclick=e=>{if(e.target===viewer)viewer.close();};
  document.addEventListener('submit',e=>e.preventDefault());
  document.addEventListener('click',async e=>{
    const b=e.target.closest('button[data-do]');
    if(!b)return;
    const id=Number(b.dataset.target||b.closest('[data-id]')?.dataset.id)||focusId;
    if(busy)return;
    busy=true;
    try{await handle(b.dataset.do,b.dataset.value,id);}catch(error){fail(error);}finally{busy=false;}
  });
  document.addEventListener('error',e=>{
    if(e.target.matches?.('img.tray'))e.target.replaceWith(document.createTextNode('Ảnh lỗi'));
  },true);
  if(!cfg.sessionId||cfg.sessionId.includes('<<')||!cfg.syncId||cfg.syncId.includes('<<'))
    throw Error('Mở mẫu bằng ROSA hoặc khung Xem thử của ROSA Simulator.');

  L.checkDevices(cfg.sessions);
  render();
  // Serialize IO sessions because ROSA uses one backend cookie per browser.
  void (async()=>{
    const errors=[];
    for(const s of cfg.sessions)if(s.cameraSetup){
      try{await L.cameras.finishSetup({...s,syncId:cfg.syncId});}
      catch(error){errors.push(s.title+' · '+error.message);}
    }
    if(errors.length){
      $('notice').textContent=errors.join(' · ');
      $('notice').hidden=false;
    }
  })();
  for(const io of sources){
    const session=sessions[io];
    if(!session)continue;
    cache[io]={session,fields:{},at:0,beat:0,poll:sources.indexOf(io)>=4};
    snapshot(io);
    // Leave connections free for commands, history and other tabs on HTTP/1.
    if(!cache[io].poll)subscribe(session,io);
    else setInterval(()=>{if(!document.hidden){snapshot(io);refreshHistory(io);}},15000);
  }
  refreshHistory();
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden){expireLinks();Object.keys(cache).forEach(snapshot);refreshHistory();}
  });
  setInterval(()=>{
    expireLinks();
    for(const io of Object.keys(cache)){
      if(!document.hidden&&$('drawer').open&&$('settings-state')&&current().io===io&&!current().ready)
        void snapshot(io);
    }
  },5000);
}
try{init();}catch(e){fail(e);}
})();
