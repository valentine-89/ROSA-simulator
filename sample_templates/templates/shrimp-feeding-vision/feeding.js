// The IO owns the feeding schedule. The dashboard only interprets telemetry and requests changes.
(function(root){
  'use strict';
  const DAY=86400;
  const keys = ['leftover_level', 'shrimp_length_mm', 'disease_level'];
  const metrics = (a, b, c) => ({leftover_level:a, shrimp_length_mm:b, disease_level:c});
  const parts = t => [Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60, t % 60];
  const time = (s, full=false) => s == null ? '—' : parts(s).slice(0,full?3:2).map(x=>String(x).padStart(2,'0')).join(':');
  const active = p => p.live && !p.stopped && p.cfg.seconds > 0;

  function validate(c) {
    const ints = ['min','max','seconds','step','every','start','end','period','feed','scatter','rest','down','downMax'];
    if (!ints.every(k => Number.isInteger(c[k]))) throw Error('Nhập đủ các giá trị nguyên.');
    if (c.start<0 || c.end>DAY || c.start>=c.end || c.period<60 || c.period>DAY || c.period%60)
      throw Error('Kiểm tra giờ bắt đầu, giờ kết thúc và chu kỳ.');
    if(c.down<1||c.down>c.downMax||c.downMax>999999)throw Error('Độ sâu thả nhá nằm ngoài giới hạn của IO.');
    if (c.min<0 || c.max<c.min || c.seconds<c.min || c.seconds>c.max)
      throw Error('Thời lượng phải nằm giữa mức tối thiểu và tối đa.');
    if (c.step<1 || c.every<1 || c.every>1440 || c.rest<0 || c.feed<45 || c.feed>100 || c.scatter<45 || c.scatter>100)
      throw Error('Kiểm tra bước, N, thời gian chờ và hai mức động cơ (45–100).');
    if (c.max+2+c.rest+40>c.period || c.max+2+3+40>c.period)
      throw Error('Chu kỳ không đủ cho mức tối đa, thời gian ăn và nâng hạ nhá.');
  }

  function effective(r) {return {...metrics(null,null,null),...r?.raw,...r?.patch};}

  function needsReview(p) {
    if(!p.last) return false;
    const v=effective(p.last);
    return keys.some(k=>v[k]==null) || v.disease_level>0 || v.leftover_level===3;
  }

  const readings=p=>p.records;
  const feedAt=(_p,r)=>r.feedSeconds;
  const fields={seconds:'T',every:'N',period:'period',start:'start',end:'end',feed:'feed',scatter:'scatter',
    min:'min',max:'max',rest:'rest',step:'step',down:'down',downMax:'downMax'};
  const actions=['SET','STOP','RESUME'];
  const number=value=>{
    if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+(?:\.0+)?$/.test(value.trim())))return null;
    const n=Number(value);
    return Number.isSafeInteger(n)&&n>=0?n:null;
  };
  function observe(p,data,fresh){
    const read=field=>data['P'+p.id+'_'+field];
    const c={};
    for(const [key,field] of Object.entries(fields))c[key]=number(read(field));
    p.rev=number(read('rev'));
    p.count=number(read('count'));
    p.next=number(read('next'));
    if(p.next>=86400)p.next=null;
    p.stopped=read('stop')==='ON';
    const phase=String(read('state')||'').slice(0,35);
    p.phase=({'SAN SANG':'Theo lịch','LAY DA':'Lấy đà','CAP CAM':'Cấp cám','RAI VET':'Rải vét',
      GOHOME:'Kéo nhá',CHUP:'Chụp nhá','HA NHA':'Hạ nhá',DUNG:'Tạm dừng',LOI:'Lỗi cơ cấu'})[phase]||phase;
    p.live=fresh&&data.Link!=='OFF'&&c.seconds!==null;
    p.cfg=c;
    p.ready=false;
    if(p.live&&p.rev!==null&&read('ready')==='FEED1'&&['ON','OFF'].includes(read('stop'))){
      try{validate(c);p.ready=true;}catch{ /* Incomplete or invalid recipe is read-only. */ }
    }
    if(p.request&&p.rev>p.request.rev){
      const q=p.request;
      // A delayed SET echo must not complete the STOP that replaced it.
      if(q.preemptedSet&&!p.stopped)return;
      const applied=q.action==='SET'?matches(c,q.cfg):p.stopped===(q.action==='STOP');
      p.result=applied?'IO đã áp dụng':'IO trả về giá trị khác';
      p.request=null;
    }
  }
  const matches=(a,b)=>Object.keys(fields).every(k=>a[k]===b[k]);
  function canIssue(p,action){
    return p.ready&&(!p.request||action==='STOP'&&!p.stopped&&p.request.action==='SET');
  }
  function waitForIO(p,action,cfg,expired){
    const pending={rev:p.rev,action,cfg,preemptedSet:action==='STOP'&&p.request?.action==='SET'};
    p.request=pending;
    setTimeout(()=>{
      if(p.request!==pending)return;
      p.request=null;
      expired();
    },12000);
    return pending;
  }
  function command(p,action,base,c){
    if(!canIssue(p,action)||base.rev!==p.rev||!matches(base.cfg,p.cfg)||p.stopped!==base.stopped)
      throw Error('Trạng thái IO đã đổi. Mở lại ao để kiểm tra.');
    if(!actions.includes(action)||!Number.isInteger(p.id)||p.id<1||p.id>4)throw Error('Lệnh không hợp lệ.');
    const parts=['N63',p.id,'"'+action+'"',p.rev];
    if(action==='SET'){
      validate(c);
      for(const k of ['min','max','step','rest','downMax'])if(c[k]!==p.cfg[k])throw Error('Giới hạn đã thay đổi.');
      parts.push(c.seconds,c.feed,c.scatter,c.period,c.every,c.start,c.end,c.down);
    }
    return parts.join(',');
  }
  const api={keys,fields,active,validate,time,needsReview,effective,readings,feedAt,observe,canIssue,waitForIO,command,matches};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else root.ShrimpFeeding=api;
})(globalThis);
