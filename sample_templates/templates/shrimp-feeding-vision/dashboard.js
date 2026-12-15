(() => {
'use strict';
const $=id=>document.getElementById(id), L=window.ShrimpLab;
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
const outcomes={fast:'Kết quả sau 5 s',slow:'Kết quả sau 60 s',lost:'Mất kết quả',unclear:'Thước bị che',offline:'Camera mất kết nối'};
const names=['Cám dư','Cỡ tôm (mm)','Mức bệnh'];
const dt=t=>(Math.floor(t/86400)?'Ngày '+(1+Math.floor(t/86400))+' · ':'')+L.time(t,true);
let state,context,local=false,api='',version,filter='all',device='',playing=false,busy=false,focusId=1,draft;
let toastTimer;
const current=()=>state.ponds[focusId-1];
function message(text) {
  $('toast').textContent=text;$('toast').hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3300);
}
function fail(e){
  const el=$('drawer').open?$('error'):$('notice');
  el.textContent=e.message;el.hidden=false;playing=false;playLabel();
}
async function post(url,body){
  const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(6000)});
  if(!res.ok)throw Error('ROSA chưa nhận yêu cầu ('+res.status+').');
  return res;
}
async function macro(payload) {
  const data=await (await post(api+'/data',payload)).json();
  const row=(Array.isArray(data)?data:data?.rows||data?.c2)?.[0];
  if(!row)throw Error('Chưa có cơ sở dữ liệu mô phỏng.');
  return row;
}
async function read() {
  const row=await macro({macro:'shrimp-sim-read'});
  const run=typeof row.exercise==='string'?JSON.parse(row.exercise):row.exercise;
  if(run?.ponds?.length!==4)throw Error('Chưa nạp dữ liệu bốn ao.');
  state=run; version=Number(row.version);
}
async function publish(s,command){
  // Only a verified loopback ROSA Simulator receives messages. Never call an IO gateway.
  if(!local)return;
  const tasks=['A','B'].map(io=>post('/api/IOPRO'+io+'%40simulate/'+encodeURIComponent(context.syncId)+'/iotelemetry',
    {payload:L.telemetry(s,io)}));
  if(command)tasks.push(post('/sim/api/cmd/IOPRO'+command.io,{cmd:'SIM_P'+command.id+'='+command.text}));
  await Promise.all(tasks);
}
async function change(action,info,command,keepOpen=false) {
  if(busy)return;
  busy=true;$('error').hidden=true;$('notice').hidden=true;
  try{
    const next=structuredClone(state);
    action(next,next.ponds[focusId-1]);
    const row=await macro({macro:'shrimp-sim-save',expected:version,exercise:JSON.stringify(next)});
    if(Number(row.saved)!==1){
      await read();close();render();
      throw Error('Có phiên khác vừa thay đổi. Đã tải lại dữ liệu, hãy kiểm tra trước khi lưu.');
    }
    version=Number(row.version);state=next;
    if(!keepOpen)close();
    render();
    if(info)message(info);
    try {await publish(state,command);} catch {fail(Error('Đã lưu phiên. Chưa đồng bộ được telemetry với simulator.'));}
  }catch(e){fail(e);}
  finally{busy=false;}
}
function playLabel(){
  $('run').innerHTML=icon(playing?'pause':'play')+(playing?'Dừng giờ':'Chạy');
  $('run').title=playing?'Tạm dừng đồng hồ':'Chạy đồng hồ';
}
function jump(n){return change(s=>L.advance(s,n),'',null,true);}
function status(p,r=p.last){
  if(!r)return pill('Chưa có ảnh','gray');
  if(Object.keys(r.patch).length)return pill('Đã sửa tay','blue');
  if(r.status==='waiting')return pill('Đang đọc','blue');
  if(r.offline)return pill('Mất camera','warn');
  if(r.status==='lost')return pill('AI thất bại','warn');
  if(r.status==='unclear')return pill('Khuất thước','warn');
  if(r.raw?.disease_level>0)return pill('Cần kiểm tra','warn');
  if(r.raw?.leftover_level===3)return pill('Dư nhiều','warn');
  return pill('Đã đọc');
}
function tray(p,r=p.last) {
  const label='Nhá '+pondName(p.id);
  if(!r||r.offline)return '<span class="noimage">'+icon('camera')+'</span>';
  const count=[0,7,25,51][r.photo?.residue??r.raw?.leftover_level??1];
  let pellets='',scale='',shrimp='';
  const f=(n,m)=>Math.abs(Math.floor(Math.sin(n*37+p.id+r.id*53)*1e5))%m;
  for(let k=0;k<count;k++)pellets+='<ellipse cx="'+(f(k,254)+22)+'" cy="'+(f(k+101,102)+22)+'" rx="3.2" ry="1.9" fill="#d99141" stroke="#79461e" stroke-width=".7"/>';
  for(let k=0;k<=20;k++)scale+='<path d="M'+(72+k*8)+' 143v'+(k%2?5:9)+'" stroke="#274649" stroke-width="1.6"/>';
  for(const [x,y,angle] of [[32,48,8],[263,92,168],[132,83,160]]){
    const offset=f(x+1,13)-6;
    shrimp+='<g transform="translate('+(x+offset)+' '+(y+offset)+') rotate('+(angle+offset)+') scale(.92)" stroke="#233d3f" stroke-width="1.4" fill="#b7c5ab"><path d="M0 0Q56 -24 97 10Q110 22 112 29L123 26L120 41L104 35Q81 5 32 13Z"/><path d="M15 2 Q-15 -22 -38 1 M15 5 Q-23 -5 -43 12 M35 -7l-4 19m20-19l-3 19m19-16l-4 18m19-13l-8 15m20-8l-8 12m18-2l-10 8M32 12l-14 12m25-12L31 27m22-14L42 27" fill="none"/><circle cx="13" cy="1" r="2.8" fill="#173331"/></g>';
  }
  return '<svg class="tray" viewBox="0 0 304 170" role="img" aria-label="'+label+'"><rect width="304" height="170" rx="9" fill="#3a6765"/><rect x="7" y="7" width="290" height="156" rx="9" fill="#234948" stroke="#88a7a0" stroke-width="4"/>'+pellets+shrimp+
    '<rect x="65" y="141" width="175" height="16" rx="2" fill="#e9e7d8"/>'+scale+
    ((r.photo?r.photo.obscured:r.status==='unclear')?'<path fill="#5e887e" d="M170 132l100-17 9 44H154z"/>':'')+'</svg>';
}
function card(p) {
  const {cfg:c,last:r,pending:q}=p, v=L.effective(r), live=state.links[p.io];
  const phase=L.phase(state,p),scheduled=L.active(p)&&!p.run&&!p.hoist;
  const stopLabel=(p.stopped?'Tiếp tục ':'Tạm dừng ')+pondName(p.id);
  const progress=Math.min(100,p.count*100/c.every);
  const result=v.leftover_level==null?'':['Hết cám','Dư ít','Còn cám','Dư nhiều'][v.leftover_level];
  const warning=v.disease_level>0?'Nghi bệnh · mức '+v.disease_level:'';
  const note=warning || (r?.status==='waiting'&&!r.edited?'Đang đọc nhá':
    r?.offline&&!r.edited?'Camera mất kết nối':result || (r?'Chưa rõ lượng dư':'Chưa đọc nhá'));
  const trayLabel=r?.status==='lost' && !r.edited?'Nhập tay':'Xem và sửa';
  const awaiting=q&&q.cfg.seconds!==c.seconds?' → '+q.cfg.seconds+' s':'';
  return '<article class="pond" data-id="'+p.id+'" aria-label="'+pondName(p.id)+'">'+
    '<div class="card-top"><button data-do="details" class="pond-name" title="Nhật ký '+pondName(p.id)+'">'+pondName(p.id)+'</button>'+
      '<span class="io"><i class="dot '+(live?'':'off')+'"></i>'+(live?'IO '+p.io:'Mất kết nối')+'</span>'+
      btn('quick',icon(p.stopped?'play':'pause'),'square pause','title="'+stopLabel+'" aria-label="'+stopLabel+'" '+(!live||!c.seconds&&!p.stopped?'disabled':''))+'</div>'+
    '<div class="dose-line"><div class="dose"><b>'+c.seconds+'</b> s'+(awaiting?'<strong>'+awaiting+'</strong>':' / lượt')+'</div>'+
    '<div class="schedule">'+(q?'<small>Chờ áp dụng</small><b>'+L.time(q.at)+'</b>':scheduled?'<small>Lượt kế</small><b>'+L.time(p.next)+'</b>':
        '<span class="phase '+(L.active(p)?'moving':'')+'">'+phase+'</span>')+'</div></div>'+
    '<div class="progress"><span>Lượt rải</span><div class="track" style="--n:'+Math.min(c.every,14)+'"><div style="width:'+progress+'%"></div></div><b>'+p.count+'/'+c.every+'</b></div>'+
    '<button class="reading" data-do="vision" aria-label="'+trayLabel+' nhá '+pondName(p.id)+'" title="'+trayLabel+'" '+(!r?'disabled':'')+'>'+
      '<span class="photo">'+tray(p)+'</span><span class="reading-info"><b class="'+(warning?'hot':'')+'">'+note+'</b>'+
        (r && !(r.status==='waiting'&&!r.edited) && !(r.offline&&!r.edited)?status(p):'')+'</span>'+(r?icon('edit'):'')+'</button>'+
    '<div class="ops">'+btn('readings',icon('clock')+'Lịch sử đọc nhá','open-readings','aria-label="Lịch sử đọc nhá '+pondName(p.id)+'"')+
    btn('config',icon('settings')+'Chỉnh cho ăn','primary')+'</div></article>';
}
function events(rows,details=false) {
  return rows.map(e=>'<div class="event" data-id="'+e.id+'"><time>'+dt(e.at)+'</time><span class="node"></span>'+
    '<b>'+pondName(e.id)+'</b><span class="desc">'+esc(e.text)+'</span><small>'+esc(e.source==='IO Pro'?'IO Pro '+state.ponds[e.id-1].io:e.source)+'</small></div>'+
    (details&&e.details?.before?'<div class="diff">'+diff(e.details.before,e.details.after)+'</div>':'')).join('')||'<p class="empty">Chưa có hoạt động.</p>';
}
function diff(a,b) {
  const labels={seconds:'Thời lượng',min:'Sàn',max:'Trần',step:'Bước',every:'Đọc nhá sau',start:'Mở',end:'Kết thúc',period:'Chu kỳ',rest:'Chờ ăn',feed:'Đẩy cám',scatter:'Đĩa rải'};
  const val=(k,v)=>['start','end'].includes(k)?L.time(v):k==='period'?v/60+' phút':k==='seconds'?v+' s':k==='every'?v+' lượt':v??'—';
  return Object.keys(b).filter(k=>k!=='mode' && a[k]!==b[k]).map(k=>esc(labels[k]||names[L.keys.indexOf(k)])+' <b>'+esc(val(k,a[k]))+' → '+esc(val(k,b[k]))+'</b>').join(' · ');
}
function showHistory(){
  const id=Number($('logpond').value);
  $('all-events').innerHTML=events(state.log.filter(e=>(!id||id===e.id)&&(!device||state.ponds[e.id-1].io===device)),true);
}
function render(){
  $('work').hidden=false;$('clock').textContent=dt(state.now);
  const list=state.ponds.filter(p=>!device||p.io===device);
  const filters={all:()=>true,review:p=>L.needsReview(p)&&p.last?.status!=='waiting',off:p=>!L.active(p)};
  $('filters').innerHTML=Object.entries({all:'Tất cả',review:'Cần duyệt',off:'Đang nghỉ'}).map(([k,v])=>
    btn('filter',v+' <span>'+list.filter(filters[k]).length+'</span>',filter===k?'selected':'','data-value="'+k+'" aria-pressed="'+(filter===k)+'"')).join('');
  $('devices').innerHTML=['A','B'].map(io=>btn('io','<i class="dot '+(state.links[io]?'':'off')+'"></i>IO Pro '+io+(state.links[io]?'':' · Mất kết nối'),
    device===io?'tint':'plain','data-value="'+io+'" title="Lọc theo IO Pro '+io+'" aria-pressed="'+(device===io)+'"')).join('');
  $('ponds').innerHTML=list.filter(filters[filter]).map(card).join('')||'<div class="empty">Không có ao phù hợp.</div>';
  playLabel();
}
const field=(label,name,v,min=0,max=86400,unit='',step=1)=>
  '<label>'+label+'<span class="field"><input type="number" inputmode="decimal" name="'+name+'" min="'+min+'" max="'+max+'" step="'+step+'" value="'+esc(v)+'" required>'+unit+'</span></label>';
const select=(label,name,choices,active)=>'<label>'+label+'<select name="'+name+'">'+Object.entries(choices).map(([k,v])=>option(k,v,active)).join('')+'</select></label>';
const when=(label,name,t)=>'<label>'+label+'<input type="time" name="'+name+'" value="'+L.time(t)+'" required></label>';
const h=t=>'<h3>'+t+'</h3>';
function close(){ $('drawer').close();draft=null; }
function footer(html){$('actions').innerHTML=html;}
function modal(view,id=focusId,recordId=null){
  playing=false;playLabel();focusId=id;$('error').hidden=true;
  const p=current(),c=p.cfg,dlg=$('drawer'),panel=$('panel');
  const titles={lab:'Kịch bản',all:'Nhật ký',reset:'Đặt lại mô phỏng',readings:'Lịch sử đọc nhá',
    config:'Chỉnh cho ăn',vision:'Đọc nhá',log:'Nhật ký',scenarioSetup:'Kịch bản'};
  const global=['all','lab','reset'].includes(view);
  $('heading').textContent=global?titles[view]:(titles[view]?titles[view]+' · ':'')+cfg.names[id-1];
  dlg.classList.toggle('reading-history',view==='readings');
  footer('');
  if(view==='readings'){
    panel.innerHTML=trayLog(p);
  }
  if(view==='config'){
    const q=p.pending,d=draft?.id===id?draft.cfg:q?.cfg||c;draft=null;
    panel.innerHTML=(!state.links[p.io]?'<div class="box pending">IO mất kết nối</div>':'')+
      (q?'<div class="box pending">Đang rải '+c.seconds+' s · Chờ '+L.time(q.at)+' '+btn('cancel','Hủy lệnh','link')+'</div>':'')+
      '<form id="edit"><div class="seconds"><label for="seconds">Thời gian rải mỗi lượt</label>'+
      '<div class="stepper">'+btn('less','−','square','aria-label="Giảm một giây"')+
      '<input id="seconds" name="seconds" aria-label="Thời gian rải mỗi lượt" type="number" inputmode="numeric" min="'+c.min+'" max="'+c.max+'" value="'+d.seconds+'" required><span>giây</span>'+
      btn('more','+','square','aria-label="Tăng một giây"')+'</div></div>'+
      slider('Đẩy cám','feed',d.feed)+slider('Đĩa rải','scatter',d.scatter)+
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
    panel.innerHTML=select('Ao nuôi','logpond',Object.fromEntries([['','Tất cả ao'],...state.ponds.filter(a=>!device||a.io===device).map(a=>[a.id,cfg.names[a.id-1]])]),'')+'<div id="all-events"></div>';
    const picker=panel.querySelector('select');
    picker.id='logpond';picker.onchange=showHistory;showHistory();
  }
  if(view==='scenarioSetup'){
    const v=p.example;
    panel.innerHTML='<form id="edit">'+select('Lần đọc kế tiếp','scenario',outcomes,p.scenario)+
      '<div class="fields">'+L.keys.map((k,i)=>field(names[i],k,v[k],i===1?1:0,i===1?999:3)).join('')+'</div></form>';
    footer(btn('lab','Quay lại')+btn('scenario','Lưu kịch bản','primary'));
  }
  if(view==='lab'){
    panel.innerHTML='<div class="summary"><span>Đồng hồ trại</span><b>'+dt(state.now)+'</b></div>'+h('Tua thời gian')+
      '<div class="group wrap">'+[[1,'+1 s'],[5,'+5 s'],[60,'+1 phút'],[300,'+5 phút'],[1200,'+20 phút']].map(([n,t])=>btn('skip',t,'','data-value="'+n+'"')).join('')+
      '<div class="group wrap shortcuts">'+btn('seek','Đến lượt rải kế','tint','data-value="run"')+btn('seek','Đến lúc kéo nhá','tint','data-value="tray"')+'</div>'+
      h('Kịch bản theo ao')+state.ponds.map(a=>'<div class="line">'+pondName(a.id)+' '+btn('scenarioSetup',outcomes[a.scenario]+' '+icon('arrow'),'link','data-target="'+a.id+'"')+'</div>').join('')+
      h('Kết nối hai IO Pro')+['A','B'].map(io=>'<div class="line">IO Pro '+io+btn('connection',state.links[io]?'Ngắt kết nối':'Kết nối lại',state.links[io]?'':'tint','data-value="'+io+'"')+'</div>').join('');
    footer(btn('reset','Đặt lại mô phỏng','danger')+btn('close','Xong','primary'));
  }
  if(view==='quick'||view==='reset'||view==='confirm'){
    const reset=view==='reset',save=view==='confirm';
    panel.innerHTML=h(reset?'Khôi phục bốn ao mẫu?':save?'Xác nhận thay đổi':p.stopped?'Tiếp tục theo lịch?':'Dừng hai động cơ ngay?')+
      '<div class="box">'+(reset?'Xóa thay đổi và nhật ký của phiên mô phỏng này.':save?
        diff(p.pending?.cfg||p.cfg,draft.cfg)+'<hr>Áp dụng từ '+dt(L.slot(draft.cfg,state.now))+
          (p.run?' · Giữ nguyên lượt đang chạy':'')+(p.pending?' · Thay bản đang chờ':'')+
          (p.stopped?' · Ao vẫn tạm dừng':''):
        pondName(p.id)+' · '+c.seconds+' s/lượt'+(!p.stopped&&p.pending?' · Hủy cả bản đang chờ':''))+'</div>';
    footer(btn(save?'back':'close','Quay lại')+btn(reset?'reset-ok':save?'save':'toggle',reset?'Đặt lại':save?'Xác nhận thay đổi':p.stopped?'Tiếp tục':'Dừng ngay',reset||!save&&!p.stopped?'danger solid':'primary'));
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
    '<input name="'+key+'" id="'+key+'" type="range" min="1" max="100" value="'+n+'" step="1"></div>';
}
function updateControls(){
  const input=$('seconds');
  for(const [action,limit] of [['less','min'],['more','max']]){
    $('edit').querySelector('[data-do="'+action+'"]').disabled=input.valueAsNumber===Number(input[limit]);
  }
  for(const name of ['feed','scatter']){
    const range=$(name);
    $(name+'-out').value=range.value;
    range.style.setProperty('--level',100*(range.valueAsNumber-1)/99+'%');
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
  const p=current(),c={...(p.pending?.cfg||p.cfg)};
  for(const k of ['seconds','start','end','period','every','feed','scatter']){
    const v=data[k];
    c[k]=['start','end'].includes(k)?Number(v.slice(0,2))*3600+Number(v.slice(3))*60:k==='period'?Number(v)*60:Number(v);
  }
  L.validate(c);
  if(!diff(current().pending?.cfg||current().cfg,c))throw Error('Chưa thay đổi tham số.');
  draft={id:focusId,cfg:c};modal('confirm');
}
function feedText(p,r) {
  const seconds=L.feedAt(p,r);
  return Number.isFinite(seconds)?seconds+' s':'—';
}
function dayLabel(r){return 'Ngày '+(1+Math.floor(r.at/86400));}
function photoButton(p,r,large=false){
  if(r.offline)return '<span class="noimage" aria-label="Không có ảnh">'+icon('camera')+'</span>';
  return btn('enlarge',tray(p,r)+icon('expand'),large?'zoom':'thumb',
    'data-value="'+r.id+'" aria-label="Phóng to ảnh '+pondName(p.id)+' '+dayLabel(r)+' '+L.time(r.at,true)+'"');
}
function enlargePhoto(p,id){
  const r=L.readings(p).find(item=>item.id===Number(id));
  if(!r||r.offline)return;
  $('photo-heading').textContent=cfg.names[p.id-1]+' · '+dayLabel(r)+' · '+L.time(r.at,true);
  $('photo-time').textContent='Ảnh mô phỏng · Thước 10 cm · '+feedText(p,r)+'/lượt';
  $('photo-frame').innerHTML=tray(p,r);
  $('photo-viewer').showModal();
}
function trayLog(p){
  const records=L.readings(p);
  if(!records.length)return '<p class="empty">Chưa có lần đọc nhá.</p>';
  const rows=records.map(r=>{
    const v=L.effective(r);
    const source=Object.keys(r.patch).length?'Sửa tay':r.offline?'Mất camera':
      r.status==='lost'?'Lỗi AI':r.status==='waiting'?'Chờ AI':r.status==='unclear'?'Khuất thước':'';
    const t=dayLabel(r)+' · '+L.time(r.at,true);
    const timeCell=btn('reading-detail','<small>'+dayLabel(r)+'</small><time>'+L.time(r.at,true)+'</time>'+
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
  const v=L.effective(r),editable=r===p.last;
  const revised=Object.keys(r.patch).length>0;
  const controls=L.keys.map((k,i)=>{
    const val=r.patch[k]??'';
    const editor=i===1?'<input aria-label="'+names[i]+'" type="number" step="0.1" min="0.1" max="999" name="'+k+'" value="'+esc(val)+'" placeholder="Theo AI">':
      '<select name="'+k+'" aria-label="'+names[i]+'">'+option('','Theo AI',val)+
        [0,1,2,3].map(n=>option(n,n,val)).join('')+'</select>';
    return '<span>'+names[i]+'</span><span>'+value(k,r.raw?.[k])+'</span>'+
      (editable?editor:'<b>'+value(k,v[k])+'</b>');
  }).join('');
  panel.innerHTML='<div class="line"><b>'+dayLabel(r)+' · '+L.time(r.at,true)+'</b>'+status(p,r)+'</div>'+
    (r.offline?'':'<div class="detail-photo">'+photoButton(p,r,true)+'<span>Ảnh mô phỏng · Thước 10 cm</span></div>')+
    (recordId!==null?'<div class="line">Mức rải <b>'+feedText(p,r)+'/lượt</b></div>':'')+
    '<form id="edit"><div class="matrix"><b>Chỉ số</b><b>AI gốc</b><b>'+(editable?'Sửa tay':'Đã dùng')+'</b>'+controls+'</div>'+
    (editable?'<label>Lý do sửa<input required name="reason" maxlength="150"></label>':'')+'</form>'+
    (r.edits.length?'<details><summary>Lịch sử chỉnh sửa</summary>'+r.edits.slice().reverse().map(e=>'<div class="audit"><b>'+esc(e.by)+'</b> · '+dt(e.at)+'<br>'+esc(e.reason)+'<div>'+diff(e.before,e.after)+'</div></div>').join('')+'</details>':'');
  const back=recordId!==null?btn('readings',icon('back')+'Lịch sử'):btn('close','Hủy');
  footer(editable?back+(revised?btn('undo','Bỏ ghi đè'):'')+btn('override','Lưu kết quả','primary'):back);
}
function command(text){return {id:focusId,io:current().io,text};}
function setOverride(undo) {
  if(undo&&!$('edit').elements.reason.value.trim())throw Error('Nhập lý do bỏ ghi đè.');
  if(undo)for(const k of L.keys)$('edit').elements[k].value='';
  const d=formData();if(!d||!d.reason.trim())throw Error('Nhập lý do sửa.');
  const patch={};
  for(const k of L.keys)if(d[k]!=='')patch[k]=Number(d[k]);
  const p=current(),cancelled=p.pending?.survey===p.last.id&&state.links[p.io];
  return change((s,a)=>L.override(s,a,patch,d.reason,cfg.operator),'Đã lưu kết quả · '+cfg.names[focusId-1],
    cancelled?command('CANCEL'):null);
}
function handle(a,v,id) {
  if(busy)return;
  $('error').hidden=true;
  const p=current();
  switch(a) {
    case 'filter': filter=v;return render();
    case 'io':device=device===v?'':v;return render();
    case 'close':return close();
    case 'back':return modal('config');
    case 'details':return modal('log',id);
    case 'reading-detail':return modal('vision',focusId,Number(v));
    case 'enlarge':return enlargePhoto(p,v);
    case 'seek':return change(s=>L.seek(s,v),'Đã đến '+(v==='tray'?'lần kéo nhá':'lượt rải')+' kế tiếp');
    case 'skip':return jump(Number(v)).then(()=>{if($('drawer').open && $('error').hidden)modal('lab');});
    case 'scenario': {
      const d=formData();if(!d)return;
      return change((s,b)=>{b.scenario=d.scenario;b.example=L.metrics(...L.keys.map(k=>Number(d[k])));
        L.log(s,b,'Kịch bản · '+outcomes[d.scenario],'Mô phỏng');},'Đã lưu kịch bản');
    }
    case 'connection':return change(s=>{
      s.links[v]=!s.links[v];
      for (const b of s.ponds.filter(b=>b.io===v)){
        L.log(s,b,s.links[v]?'Đã kết nối lại':'Mất kết nối · Vẫn chạy lịch tại ao','Mô phỏng');
        if(s.links[v]&&b.pending?.survey && b.last?.edited && b.pending.survey===b.last.id)L.cancel(s,b);
      }
    },'Đã cập nhật IO Pro '+v);
    case 'reset-ok':return change(s=>Object.assign(s,L.seed()),'Đã đặt lại bốn ao mẫu').then(()=>{device='';filter='all';render();});
    case 'override':case 'undo':return setOverride(a==='undo');
    case 'preview':return preview();
    case 'more':case 'less':{
      const number=$('seconds');if(a==='more')number.stepUp();else number.stepDown();
      return updateControls();
    }
    case 'save':return change((s,b)=>L.queue(s,b,draft.cfg),'IO đã nhận · Chờ áp dụng',command('CONFIG '+JSON.stringify(draft.cfg)));
    case 'toggle':return change((s,b)=>L.stop(s,b),p.stopped?'Đã tiếp tục lịch':'Đã dừng hai động cơ',command(p.stopped?'RESUME':'STOP'));
    case 'cancel':return change((s,b)=>L.cancel(s,b),'Đã hủy thay đổi',command('CANCEL'));
    default:return modal(a,id);
  }
}
// Same picker, palette and storage key as monitoring-aquaculture-ponds.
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
async function init(){
  initThemePicker();
  $('farm').textContent=cfg.title;
  for(const [id,key] of Object.entries({logo:'shrimp',close:'close',lab:'settings'}))$(id).innerHTML=icon(key);
  $('lab').innerHTML=icon('settings')+'<span>Kịch bản</span>';
  playLabel();
  if(['localhost','127.0.0.1','[::1]'].includes(location.hostname) || (window.ROSA_SIMULATOR_CONTEXT && location.href==='about:srcdoc')){
    try {
      context=await (await fetch('/sim/api/context',{signal:AbortSignal.timeout(3000)})).json();
      local=!!context?.sessionId && !!context?.syncId;
    } catch {local=false;}
  }
  if(!local)context=cfg;
  api='/api/'+encodeURIComponent(context.sessionId)+'/'+encodeURIComponent(context.syncId);
  try{await read();}
  catch{
    $('notice').hidden=false;
    $('notice').innerHTML='Chưa nạp dữ liệu mẫu. '+(local?btn('load','Nạp bốn ao','primary'):'Chọn nạp cơ sở dữ liệu mẫu trong ROSA.');
    if(local)$('notice').querySelector('button').onclick=async()=>{
      try{
        await post('/api/sample-dashboards/database',{templateId:'shrimp-feeding-vision',locale:'vi',mode:'merge'});
        location.reload();
      }catch(e){fail(e);}
    };
    return;
  }
  $('history').innerHTML=icon('list')+'<span>Nhật ký</span>';
  $('history').onclick=()=>modal('all');
  $('run').onclick=()=>{playing=!playing;playLabel();};
  $('lab').onclick=()=>modal('lab');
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
    try{await handle(b.dataset.do,b.dataset.value,id);}catch(error){fail(error);}
  });
  setInterval(()=>{if(playing&&!busy&&!$('drawer').open)jump(Number($('speed').value));},1000);
  document.addEventListener('visibilitychange',async()=>{
    if(!document.hidden&&!busy&&!$('drawer').open&&!playing){try{await read();render();}catch(e){fail(e);}}
  });
  render();await publish(state);
}
init().catch(fail);
})();
