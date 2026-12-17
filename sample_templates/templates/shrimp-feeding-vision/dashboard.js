(() => {
'use strict';
const $=id=>document.getElementById(id), L=window.ShrimpFeeding;
const cfg=JSON.parse($('shrimp-config').textContent);
const esc=x=>String(x??'').replace(/[<>&"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const pondName=id=>esc(cfg.names[id-1]);
const path={
 shrimp:'M4 7 Q11 1 18 6 Q25 12 18 19 Q13 23 9 18 L6 21 L6 16 L10 15 Q14 19 17 14 Q19 10 14 10 L7 11 Z M5 7 Q2 3 1 5 M7 11 L4 15 M11 11 L9 14 M15 5 L14 10 M19 8 L17 11 M21 13 L17 13 M9 7h.3',
 play:'M7 4 L20 12 L7 20 Z',pause:'M8 5V19 M16 5V19',close:'M5 5L19 19 M5 19L19 5',
 settings:'M3 6H9 M14 6H21 M3 17H14 M19 17H21 M14 6a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0 M19 17a2.5 2.5 0 1 1-5 0a2.5 2.5 0 1 1 5 0',
 edit:'M15 5l4 4 M4 20l5-1L21 7l-4-4L5 15Z M14 20h7',
 camera:'M3 7h4l2-3h6l2 3h4v13H3Z M16 13a4 4 0 1 1-8 0a4 4 0 1 1 8 0',
 clock:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0 M12 6v6l4 2',
 chip:'M5 5h14v14H5z M9 9h6v6H9z M9 2v3 M15 2v3 M9 19v3 M15 19v3 M2 9h3 M2 15h3 M19 9h3 M19 15h3',
 back:'M14 6l-6 6 6 6', arrow:'M5 12H19 M13 6l6 6-6 6',
 expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',check:'M4 13l5 5L20 6',
 list:'M8 5h13 M8 12h13 M8 19h13 M3 5h.2 M3 12h.2 M3 19h.2'
};
const icon=k=>'<svg class="ic" aria-hidden="true" viewBox="0 0 24 24"><path d="'+path[k]+'"/></svg>';
const btn=(a,label,cls='',more='')=>'<button type="button" class="'+cls+'" data-do="'+a+'" '+more+'>'+label+'</button>';
const option=(k,v,current)=>'<option value="'+esc(k)+'"'+(String(current)===String(k)?' selected':'')+'>'+esc(v)+'</option>';
const pill=(v,tone='')=>'<span class="pill '+tone+'">'+v+'</span>';
const value=(k,n)=>n==null?'—':k===L.keys[1]?'≈ '+n+' mm':n+'<small> / 3</small>';
const names=['Cám dư','Cỡ tôm (mm)','Mức bệnh'];
const dateAt=t=>new Date(t*1000);
const dayLabel=r=>dateAt(r.at).toLocaleDateString('vi-VN');
const hour=t=>dateAt(t).toLocaleTimeString('vi-VN',{hour12:false});
const dt=t=>dayLabel({at:t})+' · '+hour(t);
const sessions={A:cfg.sessionId};
const apiFor=s=>'/api/'+encodeURIComponent(s)+'/'+encodeURIComponent(cfg.syncId);
const state={ponds:cfg.names.map((name,i)=>({
  id:i+1,io:'A',camera:cfg.cameras[i],enabled:cfg.enabled[i],
  cfg:{},live:false,ready:false,records:[],last:null,request:null,historyError:false
})),log:[],links:{}};
const ponds=state.ponds.filter(p=>p.enabled);
const sources=[...new Set(ponds.map(p=>p.io))];
let filter='all',focusId=1,busy=false,draft,base,selected,toastTimer;
const current=()=>state.ponds[focusId-1];
const scope=p=>({pond:p.id,device:sessions[p.io].split('@')[0],camera:p.camera});
function message(text){
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3300);
}
function fail(e){
  const el=$('drawer').open?$('error'):$('notice');
  el.textContent=e.message;el.hidden=false;
}
function note(p,text){
  state.log.unshift({id:p.id,text,at:Math.floor(Date.now()/1000),source:'IO Pro'});
  state.log.length=Math.min(state.log.length,80);
}
async function macro(payload){
  const response=await fetch(apiFor(cfg.sessionId)+'/data',{method:'POST',headers:{'Content-Type':'application/json'},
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
  return {id:Number(row.id),revision:Number(row.revision),at:Number(row.at),status:row.status,
    feedSeconds:row.feedSeconds==null||row.feedSeconds===''?null:Number(row.feedSeconds),
    image,offline:row.status==='offline',raw,patch,edits:parse(row.edits),edited:!!Object.keys(patch).length};
}
async function fetchHistory(p){
  if(!sessions[p.io])return;
  const n=p.loadId=(p.loadId||0)+1;
  try{
    const rows=await macro({macro:'shrimp-history',...scope(p)});
    if(n!==p.loadId)return;
    p.records=rows.filter(row=>row.id!=null).map(record);
    p.last=p.records[0]||null;
    p.historyError=false;
  }catch{if(n===p.loadId)p.historyError=true;}
}
let latestRequest=0;
async function refreshHistory(){
  const bound=ponds.filter(p=>sessions[p.io]);
  if(!bound.length)return;
  const token=++latestRequest;
  const versions=bound.map(p=>p.loadId);
  try{
    const rows=await macro({macro:'shrimp-latest',bindings:JSON.stringify(bound.map(scope))});
    if(token!==latestRequest)return;
    bound.forEach((p,i)=>{
      if(p.loadId!==versions[i])return;
      const row=rows.find(r=>Number(r.pond)===p.id);
      p.last=row?record(row):null;
      p.historyError=false;
      if(p.last)p.records=[p.last,...p.records.filter(r=>r.id!==p.last.id)].slice(0,13);
      else p.records=[];
    });
  }catch{if(token===latestRequest)bound.forEach(p=>p.historyError=true);}
  render();
}
const cache={};
function applyTelemetry(io,payload,stamp){
  const src=cache[io];
  if(!src||!payload||typeof payload!=='object')return;
  const at=Number(stamp)||Date.now();
  if(at<src.at)return;
  src.at=at;
  Object.assign(src.fields,payload);
  for(const p of ponds.filter(p=>p.io===io)){
    L.observe(p,src.fields,Date.now()-at<120000);
    if(p.result){
      note(p,p.result+' · '+p.cfg.seconds+' s');message(cfg.names[p.id-1]+' · '+p.result);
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
    const {c2}=await r.json();
    if(c2?.payload)applyTelemetry(io,c2.payload,c2.serverTime);
  }catch{ /* The stream retries independently of the history connection. */ }
  finally{if(!src.checked){src.checked=true;render();}}
}
let historyTimer;
function subscribe(session,io){
  const stream=new EventSource('/api/'+encodeURIComponent(session)+'/stream?historyMs=0');
  stream.onmessage=e=>{
    let event;
    try{event=JSON.parse(e.data);}catch{return;}
    if(io&&event.type==='telemetry')applyTelemetry(io,event.payload,event.serverTime);
    if(session===cfg.sessionId&&event.type==='iodata_changed'&&(!event.macro||event.macro.startsWith('shrimp-'))){
      clearTimeout(historyTimer);historyTimer=setTimeout(refreshHistory,220);
    }
  };
  let connected=false;
  stream.onopen=()=>{
    if(connected){if(io)snapshot(io);if(session===cfg.sessionId)refreshHistory();}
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
const canStartIO=()=>!state.links.A&&cache.A?.checked&&!sessions.A.endsWith('@simulate')&&!window.ROSA_SIMULATOR_CONTEXT;
async function startIO(){
  if(!canStartIO()){close();return;}
  const url=commandUrl(sessions.A);
  const cmd=await window.AIBridgeCommandTemplate.resolveCommandTemplate('N61');
  if(cmd!=='N61'||!canStartIO()){close();return;}
  close();
  await sendCommand(url,cmd);
  message('Đã gửi khởi tạo · Chờ dữ liệu IO');
  setTimeout(()=>snapshot('A'),1800);
}
async function issue(action){
  const p=current(),target=commandUrl(sessions[p.io]);
  const cmd=L.command(p,action,base,draft?.cfg);
  const resolved=await window.AIBridgeCommandTemplate.resolveCommandTemplate(cmd);
  if(L.command(p,action,base,draft?.cfg)!==cmd)throw Error('Kiểm tra lại lệnh.');
  const pending=L.waitForIO(p,action,draft?.cfg,()=>{
    report(p,'Chưa nhận xác nhận từ IO · Kiểm tra lại');
    render();
    void snapshot(p.io);
  });
  close();render();
  message(cfg.names[p.id-1]+' · Chờ IO xác nhận');
  // Leave the other ponds and the pause button available while HTTP is in flight.
  void dispatch(p,pending,target,resolved);
}
function report(p,text){
  note(p,text);message(cfg.names[p.id-1]+' · '+text);
}
async function sendCommand(target,cmd){
  const r=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({cmd}),signal:AbortSignal.timeout(7000)});
  const text=await r.text();
  let ack;try{ack=JSON.parse(text);}catch{}
  if(!r.ok||ack?.error||/\b(ERROR|FAIL|REJECT|DENIED|LOCK|IGNORE|BUSY|INVALID|STALE|ERR_\w+)\b/i.test(text)){
    const error=Error(/\bLOCK\b/i.test(text)?'Kiểm tra động cơ và vị trí nhá.':'IO từ chối lệnh.');
    error.rejected=true;
    throw error;
  }
}
async function dispatch(p,pending,target,resolved){
  const {action}=pending;
  try{
    await sendCommand(target,resolved);
    if(p.request!==pending)return;
    note(p,'Gửi '+({STOP:'tạm dừng',RESUME:'tiếp tục',SET:'cấu hình'})[action]);
  }catch(error){
    if(p.request!==pending)return;
    if(error.rejected){p.request=null;render();report(p,error.message);return;}
    report(p,'Chưa rõ kết quả · Kiểm tra lại IO');
  }
  await snapshot(p.io);
}
function status(p,r=p.last){
  if(!r)return pill('Chưa có ảnh','gray');
  if(Object.keys(r.patch).length)return pill('Đã sửa tay','blue');
  if(r.status==='waiting')return pill('Đang đọc','blue');
  if(r.offline)return pill('Mất camera','warn');
  if(r.status==='lost')return pill('AI thất bại','warn');
  if(r.status==='unclear')return pill('Chưa rõ','warn');
  if(r.raw?.disease_level>0)return pill('Cần kiểm tra','warn');
  if(r.raw?.leftover_level===3)return pill('Dư nhiều','warn');
  return pill('Đã đọc');
}
function tray(p,r=p.last){
  if(!r?.image)return '<span class="noimage">'+icon('camera')+'</span>';
  return '<img class="tray" referrerpolicy="no-referrer" loading="lazy" src="'+esc(r.image)+'" alt="Nhá '+pondName(p.id)+'">';
}
function card(p) {
  const {cfg:c,last:r}=p, v=L.effective(r), live=p.live;
  const phase=!sessions[p.io]?'Chưa gán IO':!live?'Chờ dữ liệu':p.request?'Chờ xác nhận':
    p.phase==='Lỗi cơ cấu'||p.phase==='Kiểm tra thiết bị'?p.phase:p.stopped?'Tạm dừng':c.seconds===0?'Đang nghỉ':p.phase||'Theo lịch';
  const scheduled=live&&!p.request&&!p.stopped&&c.seconds>0&&p.next!=null&&(!p.phase||p.phase==='Theo lịch');
  const stopLabel=(p.stopped?'Tiếp tục ':'Tạm dừng ')+pondName(p.id);
  const progress=c.every?Math.min(100,p.count*100/c.every):0;
  const result=v.leftover_level==null?'':['Hết cám','Dư ít','Còn cám','Dư nhiều'][v.leftover_level];
  const warning=v.disease_level>0?'Nghi bệnh · mức '+v.disease_level:'';
  const note=(!r&&p.historyError?'Chưa có dữ liệu nhá':'') || warning || (r?.status==='waiting'&&!r.edited?'Đang đọc nhá':
    r?.offline&&!r.edited?'Camera mất kết nối':result || (r?'Chưa rõ lượng dư':'Chưa đọc nhá'));
  const trayLabel=r?.status==='lost' && !r.edited?'Nhập tay':'Xem và sửa';
  return '<article class="pond" data-id="'+p.id+'" aria-label="'+pondName(p.id)+'">'+
    '<div class="card-top"><button data-do="details" class="pond-name" title="Nhật ký '+pondName(p.id)+'">'+pondName(p.id)+'</button>'+
      '<span class="io"><i class="dot '+(live?'':'off')+'"></i>'+'Kênh '+p.id+'</span>'+
      btn('quick',icon(p.stopped?'play':'pause'),'square pause','title="'+stopLabel+'" aria-label="'+stopLabel+'" '+(!L.canIssue(p,p.stopped?'RESUME':'STOP')||!c.seconds&&!p.stopped&&!p.request?'disabled':''))+'</div>'+
    '<div class="dose-line"><div class="dose"><b>'+(c.seconds??'—')+'</b> s / lượt</div>'+
    '<div class="schedule">'+(scheduled?'<small>Lượt kế</small><b>'+L.time(p.next)+'</b>':
        '<span class="phase '+(L.active(p)?'moving':'')+'">'+esc(phase)+'</span>')+'</div></div>'+
    '<div class="progress"><span>Lượt rải</span><div class="track" style="--n:'+Math.min(c.every||1,14)+'"><div style="width:'+progress+'%"></div></div><b>'+(p.count??'—')+'/'+(c.every??'—')+'</b></div>'+
    '<button class="reading" data-do="vision" aria-label="'+trayLabel+' nhá '+pondName(p.id)+'" title="'+trayLabel+'" '+(!r?'disabled':'')+'>'+
      '<span class="photo">'+tray(p)+'</span><span class="reading-info"><b class="'+(warning?'hot':'')+'">'+note+'</b>'+
        (r && !(r.status==='waiting'&&!r.edited) && !(r.offline&&!r.edited)?status(p):'')+'</span>'+(r?icon('edit'):'')+'</button>'+
    '<div class="ops">'+btn('readings',icon('clock')+'Lịch sử đọc nhá','open-readings','aria-label="Lịch sử đọc nhá '+pondName(p.id)+'"')+
    btn('config',icon('settings')+'Chỉnh cho ăn','primary',p.ready&&!p.request?'':'disabled')+'</div></article>';
}
function events(rows,details=false) {
  return rows.map(e=>'<div class="event" data-id="'+e.id+'"><time>'+dt(e.at)+'</time><span class="node"></span>'+
    '<b>'+pondName(e.id)+'</b><span class="desc">'+esc(e.text)+'</span><small>'+esc(e.source)+'</small></div>'+
    (details&&e.details?.before?'<div class="diff">'+diff(e.details.before,e.details.after)+'</div>':'')).join('')||'<p class="empty">Chưa có hoạt động.</p>';
}
function diff(a,b) {
  const labels={seconds:'Thời lượng',min:'Sàn',max:'Trần',step:'Bước',every:'Đọc nhá sau',start:'Mở',end:'Kết thúc',period:'Chu kỳ',rest:'Chờ ăn',feed:'Đẩy cám',scatter:'Đĩa rải',down:'Độ sâu thả nhá'};
  const val=(k,v)=>['start','end'].includes(k)?L.time(v):k==='period'?v/60+' phút':k==='seconds'?v+' s':k==='every'?v+' lượt':v??'—';
  return Object.keys(b).filter(k=>k!=='mode' && a[k]!==b[k]).map(k=>esc(labels[k]||names[L.keys.indexOf(k)])+' <b>'+esc(val(k,a[k]))+' → '+esc(val(k,b[k]))+'</b>').join(' · ');
}
function showHistory(){
  const id=Number($('logpond').value);
  $('all-events').innerHTML=events(state.log.filter(e=>!id||id===e.id),true);
}
function render(){
  $('work').hidden=false;
  const list=ponds;
  const filters={all:()=>true,review:p=>L.needsReview(p)&&p.last?.status!=='waiting',off:p=>p.live&&!L.active(p)};
  $('filters').innerHTML=Object.entries({all:'Tất cả',review:'Cần duyệt',off:'Đang nghỉ'}).map(([k,v])=>
    btn('filter',v+' <span>'+list.filter(filters[k]).length+'</span>',filter===k?'selected':'','data-value="'+k+'" aria-pressed="'+(filter===k)+'"')).join('');
  $('devices').innerHTML='<span class="io"><i class="dot '+(state.links.A?'':'off')+'"></i>IO Pro</span>'+
    (canStartIO()?btn('init-io','Khởi tạo IO'):'');
  $('ponds').innerHTML=list.filter(filters[filter]).map(card).join('')||'<div class="empty">Không có ao phù hợp.</div>';

}
const field=(label,name,v,min=0,max=86400,unit='',step=1)=>
  '<label>'+label+'<span class="field"><input type="number" inputmode="decimal" name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'" required>'+unit+'</span></label>';
const select=(label,name,choices,active)=>'<label>'+label+'<select name="'+name+'">'+Object.entries(choices).map(([k,v])=>option(k,v,active)).join('')+'</select></label>';
const when=(label,name,t)=>'<label>'+label+'<input type="time" name="'+name+'" value="'+L.time(t)+'" required></label>';
const h=t=>'<h3>'+t+'</h3>';
function close(){ $('drawer').close();draft=null; }
function footer(html){$('actions').innerHTML=html;}
function modal(view,id=focusId,recordId=null){
  focusId=id;$('error').hidden=true;
  const p=current(),c=p.cfg,dlg=$('drawer'),panel=$('panel');
  const titles={all:'Nhật ký',readings:'Lịch sử đọc nhá',config:'Chỉnh cho ăn',vision:'Đọc nhá',log:'Nhật ký'};
  $('heading').textContent=view==='all'?titles.all:(titles[view]?titles[view]+' · ':'')+cfg.names[id-1];
  dlg.classList.toggle('reading-history',view==='readings');
  footer('');
  if(view==='init-io'){
    $('heading').textContent='Khởi tạo IO Pro';
    panel.innerHTML=h(esc(sessions.A.split('@')[0]))+'Chỉ chạy khi đã nạp mẫu cho ăn và kiểm tra thiết bị. Các ao đang bật sẽ tiếp tục theo lịch.';
    footer(btn('close','Hủy')+btn('start-io','Khởi tạo IO','primary'));
  }
  if(view==='readings')panel.innerHTML=trayLog(p);
  if(view==='config'||view==='quick'){
    if(!L.canIssue(p,view==='config'?'SET':p.stopped?'RESUME':'STOP'))throw Error('Chưa nhận đủ dữ liệu IO.');
    if(!draft)base={rev:p.rev,cfg:{...c},stopped:p.stopped};
  }
  if(view==='config'){
    const d=draft?.id===id?draft.cfg:c;draft=null;
    panel.innerHTML='<form id="edit"><div class="seconds"><label for="seconds">Thời gian rải mỗi lượt</label>'+
      '<div class="stepper">'+btn('less','−','square','aria-label="Giảm một giây"')+
      '<input id="seconds" name="seconds" aria-label="Thời gian rải mỗi lượt" type="number" inputmode="numeric" min="'+c.min+'" max="'+c.max+'" value="'+d.seconds+'" required><span>giây</span>'+
      btn('more','+','square','aria-label="Tăng một giây"')+'</div></div>'+
      slider('Đẩy cám','feed',d.feed)+slider('Đĩa rải','scatter',d.scatter)+
      '<label>Độ sâu thả nhá<input type="text" inputmode="numeric" pattern="[0-9]+" name="down" value="'+esc(d.down)+'" required></label>'+
      '<details class="timing"><summary>Lịch rải và đọc nhá</summary><div class="fields">'+
        when('Bắt đầu','start',d.start)+when('Kết thúc','end',d.end)+
        field('Rải mỗi','period',d.period/60,1,1440,'phút')+field('Đọc nhá sau','every',d.every,1,1440,'lượt')+
      '</div><small id="estimate"></small></details></form>';
    footer(btn('close','Hủy')+btn('preview','Xem thay đổi '+icon('arrow'),'primary',state.links[p.io]?'':'disabled'));
    $('edit').oninput=updateControls;
    $('edit').addEventListener('invalid',e=>{
      if(e.target.closest('details'))e.target.closest('details').open=true;
    },true);
    updateControls();
  }
  if(view==='vision')vision(recordId);
  if(view==='log')panel.innerHTML=events(state.log.filter(e=>e.id===p.id),true);
  if(view==='all'){
    panel.innerHTML=select('Ao nuôi','logpond',Object.fromEntries([['','Tất cả ao'],...ponds.map(a=>[a.id,cfg.names[a.id-1]])]),'')+'<div id="all-events"></div>';
    const picker=panel.querySelector('select');
    picker.id='logpond';picker.onchange=showHistory;showHistory();
  }
  if(view==='quick'||view==='confirm'){
    const save=view==='confirm';
    panel.innerHTML=h(save?'Xác nhận thay đổi':p.stopped?'Tiếp tục theo lịch?':'Dừng hai động cơ ngay?')+
      '<div class="box">'+(save?diff(base.cfg,draft.cfg):pondName(p.id)+' · '+c.seconds+' s/lượt')+'</div>';
    footer(btn(save?'back':'close','Quay lại')+btn(save?'save':'toggle',save?'Xác nhận thay đổi':p.stopped?'Tiếp tục':'Dừng ngay',!save&&!p.stopped?'danger solid':'primary'));
  }
  panel.scrollTop=0;
  $('actions').hidden=!$('actions').childElementCount;
  if(!dlg.open)dlg.showModal();
}
function formData(){
  const el=$('edit');if(!el.reportValidity())return null;
  return Object.fromEntries(new FormData(el));
}
function slider(label,key,n){
  return '<div class="motor"><label for="'+key+'">'+label+'</label>'+
    '<output for="'+key+'" id="'+key+'-out">'+n+'</output>'+
    '<input name="'+key+'" id="'+key+'" type="range" min="45" max="100" value="'+n+'" step="1"></div>';
}
function updateControls(){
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
function preview(){
  const data=formData();if(!data)return;
  const c={...base.cfg};
  for(const k of ['seconds','start','end','period','every','feed','scatter','down']){
    const v=data[k];
    c[k]=['start','end'].includes(k)?Number(v.slice(0,2))*3600+Number(v.slice(3))*60:k==='period'?Number(v)*60:Number(v);
  }
  L.validate(c);
  if(!diff(base.cfg,c))throw Error('Chưa thay đổi tham số.');
  draft={id:focusId,cfg:c};modal('confirm');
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
  const r=L.readings(p).find(item=>item.id===Number(id));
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
      r.status==='lost'?'Lỗi AI':r.status==='waiting'?'Chờ AI':r.status==='unclear'?'Khuất thước':'';
    const t=dayLabel(r)+' · '+hour(r.at);
    const timeCell=btn('reading-detail','<small>'+dayLabel(r)+'</small><time>'+hour(r.at)+'</time>'+
      (source?'<small class="origin">'+source+'</small>':''),'record-time',
      'data-value="'+r.id+'" aria-label="Chi tiết '+t+'"');
    const size=v.shrimp_length_mm==null?'—':'≈'+v.shrimp_length_mm;
    return '<tr data-survey="'+r.id+'"><td>'+timeCell+'</td><td>'+photoButton(p,r)+'</td>'+
      '<td class="'+(v.leftover_level>=2?'hot':'')+'">'+(v.leftover_level??'—')+'</td>'+
      '<td>'+size+'</td><td class="'+(v.disease_level>0?'hot':'')+'">'+(v.disease_level??'—')+'</td>'+
      '<td><b>'+feedText(p,r)+'</b></td></tr>';
  });
  return '<table class="readings" aria-label="Lịch sử đọc nhá '+pondName(p.id)+'"><thead><tr>'+
    ['Thời gian','Ảnh','Cám dư','Cỡ tôm <span>(mm)</span>','Mức bệnh','Mức rải'].map(s=>'<th scope="col">'+s+'</th>').join('')+
    '</tr></thead><tbody>'+rows.join('')+'</tbody></table>';
}
function vision(recordId){
  const p=current(),panel=$('panel');
  const r=recordId==null?p.last:L.readings(p).find(x=>x.id===recordId);
  if(!r){panel.innerHTML='<p class="empty">Chưa có lần đọc nhá.</p>';footer(btn('close','Đóng'));return;}
  selected=r;
  const v=L.effective(r),editable=r===p.last&&!p.historyError;
  const revised=Object.keys(r.patch).length>0;
  const controls=L.keys.map((k,i)=>{
    const val=r.patch[k]??'';
    const editor=i===1?'<input aria-label="'+names[i]+'" type="number" step="0.1" min="0.1" max="999" name="'+k+'" value="'+esc(val)+'" placeholder="Theo AI">':
      '<select name="'+k+'" aria-label="'+names[i]+'">'+option('','Theo AI',val)+
        [0,1,2,3].map(n=>option(n,n,val)).join('')+'</select>';
    return '<span>'+names[i]+'</span><span>'+value(k,r.raw?.[k])+'</span>'+
      (editable?editor:'<b>'+value(k,v[k])+'</b>');
  }).join('');
  panel.innerHTML='<div class="line"><b>'+dayLabel(r)+' · '+hour(r.at)+'</b>'+status(p,r)+'</div>'+
    (!r.image?'':'<div class="detail-photo">'+photoButton(p,r,true)+'<span>Thước 10 cm</span></div>')+
    (recordId!==null?'<div class="line">Mức rải <b>'+feedText(p,r)+'/lượt</b></div>':'')+
    '<form id="edit"><div class="matrix"><b>Chỉ số</b><b>AI gốc</b><b>'+(editable?'Sửa tay':'Đã dùng')+'</b>'+controls+'</div>'+
    (editable?'<label>Lý do sửa<input required name="reason" maxlength="150"></label>':'')+'</form>'+
    (r.edits.length?'<details><summary>Lịch sử chỉnh sửa</summary>'+r.edits.slice().reverse().map(e=>'<div class="audit"><b>'+esc(e.by)+'</b> · '+dt(e.at)+'<br>'+esc(e.reason)+'<div>'+diff(e.before,e.after)+'</div></div>').join('')+'</details>':'');
  const back=recordId!==null?btn('readings',icon('back')+'Lịch sử'):btn('close','Hủy');
  footer(editable?back+(revised?btn('undo','Bỏ ghi đè'):'')+btn('override','Lưu kết quả','primary'):back);
}
async function setOverride(undo){
  const p=current(),r=selected;
  if(undo)for(const k of L.keys)$('edit').elements[k].value='';
  const d=formData();if(!d||!d.reason.trim())throw Error('Nhập lý do sửa.');
  const patch={};
  for(const k of L.keys)if(d[k]!=='')patch[k]=Number(d[k]);
  if(JSON.stringify(patch)===JSON.stringify(r.patch))throw Error('Chưa thay đổi chỉ số nào.');
  const [saved]=await macro({macro:'shrimp-correct',...scope(p),tray:r.id,expected:r.revision,
    patch:JSON.stringify(patch),operator:cfg.operator,reason:d.reason.trim()});
  await fetchHistory(p);render();
  if(Number(saved?.saved)!==1)throw Error('Lần đọc đã thay đổi. Mở lại để kiểm tra.');
  close();message('Đã lưu kết quả · '+cfg.names[p.id-1]);
}
async function handle(a,v,id){
  $('error').hidden=true;
  switch(a){
    case 'filter':filter=v;return render();

    case 'close':return close();
    case 'back':return modal('config');
    case 'details':return modal('log',id);
    case 'reading-detail':return modal('vision',focusId,Number(v));
    case 'enlarge':return enlargePhoto(current(),v);
    case 'override':case 'undo':return setOverride(a==='undo');
    case 'preview':return preview();
    case 'more':case 'less':{
      const number=$('seconds');if(a==='more')number.stepUp();else number.stepDown();
      return updateControls();
    }
    case 'start-io':return startIO();
    case 'save':return issue('SET');
    case 'toggle':return issue(base.stopped?'RESUME':'STOP');
    case 'readings':{
      const target=state.ponds[id-1];
      await fetchHistory(target);render();break;
    }
  }
  modal(a,id);
}
function cameraSettings(staged=[]){
  const C=L.cameras,db=C.client(cfg),dialog=$('drawer'),panel=$('panel');
  const inputs=[],toggles=[],names=state.ponds.map(p=>cfg.names[p.id-1]||'Ao 0'+p.id);
  const list=document.createElement('div');
  list.className='camera-list';
  panel.replaceChildren(list);
  $('heading').textContent='Cài đặt camera';
  dialog.classList.remove('reading-history');
  $('error').hidden=true;
  for(let i=0;i<4;i++){
    const id=C.cameraId(i),box=document.createElement('div'),key=C.keyField(i);
    const active=document.createElement('input');
    active.type='checkbox';active.setAttribute('aria-label',id+' hoạt động');
    key.value=staged.find(e=>e.camera===id)?.key||'';
    box.className='camera-slot';
    box.innerHTML='<div class="line"><strong>'+esc(names[i])+' <small>'+id+'</small></strong>'+
      '<label>Hoạt động</label></div><label class="camera-key"><span>API key</span></label>';
    box.querySelector('.line label').prepend(active);
    box.lastChild.append(key);list.append(box);
    inputs.push(key);toggles.push(active);
  }
  footer('<button type="button" id="save-camera" class="primary">Lưu camera</button>');
  $('actions').hidden=false;
  const save=$('save-camera');
  const visible=()=>dialog.open&&list.isConnected;
  let rows=[],working=false,merging=false;
  function lock(next){
    working=next;
    for(const control of [...inputs,...toggles])control.disabled=working||!rows.length;
    save.disabled=working;
  }
  function failed(err){
    if(!visible())return;
    merging=!!err.missing;
    save.textContent=merging?'Gộp database mẫu':rows.length?'Lưu camera':'Thử lại';
    $('error').textContent=err.message;$('error').hidden=false;
  }
  async function load(){
    rows=await db.read();
    if(!visible())return;
    C.show(inputs,rows);
    rows.forEach((r,i)=>{toggles[i].checked=!!Number(r.enabled);});
    merging=false;save.textContent='Lưu camera';
    if(staged.length){
      const initial=staged;
      staged=[];
      if(initial.some(edit=>rows.some(r=>r.camera_id===edit.camera&&Number(r.has_key)))){
        throw Error('Camera đã có khóa. Chọn Lưu camera để đổi.');
      }
      await persist();
    }
  }
  async function persist(){
    const edits=C.edits(inputs,rows,toggles,names);
    if(!edits.length)throw Error('Chưa có thay đổi.');
    rows=await db.save(rows,edits);
    if(!visible())return;
    inputs.forEach(el=>{el.value='';});
    close();message('Đã lưu camera');
  }
  async function run(fn){
    if(working)return;
    lock(true);$('error').hidden=true;
    try{await fn();}
    catch(error){failed(error);}
    finally{lock(false);}
  }
  save.onclick=()=>run(async()=>{
    if(merging){
      if(!confirm('Gộp database mẫu cho tôm ăn vào '+cfg.sessionId.split('@')[0]+'?'))return failed(Object.assign(Error('Chưa có dữ liệu cài đặt camera.'),{missing:true}));
      await db.merge();
      void refreshHistory();
    }
    if(!rows.length)return load();
    await persist();
  });
  dialog.addEventListener('close',()=>{
    inputs.forEach(el=>{el.value='';});staged=[];
    if(list.isConnected){panel.replaceChildren();footer('');}
  },{once:true});
  dialog.showModal();
  void run(load);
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
  $('farm').textContent=cfg.title;
  $('logo').innerHTML=icon('shrimp');
  $('close').innerHTML=icon('close');
  $('history').innerHTML=icon('list')+'<span>Nhật ký</span>';
  $('history').onclick=()=>modal('all');
  const actions=document.createElement('div');
  actions.className='mast-actions';
  const cameras=document.createElement('button');
  cameras.type='button';cameras.id='cameras';cameras.title='Cài đặt camera';
  cameras.innerHTML=icon('camera')+'<span>Camera</span>';
  cameras.onclick=()=>cameraSettings();
  $('history').before(actions);
  actions.append(cameras,$('history'));
  $('close').onclick=close;
  const viewer=$('photo-viewer');
  $('close-photo').innerHTML=icon('close');
  $('close-photo').onclick=()=>viewer.close();
  viewer.onclick=e=>{if(e.target===viewer)viewer.close();};
  $('drawer').onclose=()=>{draft=null;};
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

  render();
  const edits=L.cameras.takeKeys(cfg);
  if(edits.length)cameraSettings(edits);
  for(const io of sources){
    const session=sessions[io];
    if(!session)continue;
    cache[io]={session,fields:{},at:0};
    snapshot(io);subscribe(session,io);
  }
  if(!sources.some(io=>sessions[io]===cfg.sessionId))subscribe(cfg.sessionId);
  refreshHistory();
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden){Object.keys(cache).forEach(snapshot);refreshHistory();}
  });
  setInterval(()=>{
    for(const [io,src] of Object.entries(cache)){
      if(state.links[io]&&Date.now()-src.at>=120000)applyTelemetry(io,{},src.at);
    }
  },5000);
}
try{init();}catch(e){fail(e);}
})();
