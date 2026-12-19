// Pure virtual clock. Each pond owns its feeder, hoist, active recipe and pending command.
(function (root) {
  'use strict';
  const DAY = 86400;
  const keys = ['leftover_level', 'shrimp_length_mm', 'disease_level'];
  const metrics = (a, b, c) => ({leftover_level:a, shrimp_length_mm:b, disease_level:c});
  const parts = t => [Math.floor(t / 3600) % 24, Math.floor(t / 60) % 60, t % 60];
  const time = (s, full=false) => s == null ? '—' : parts(s).slice(0,full?3:2).map(x=>String(x).padStart(2,'0')).join(':');
  const active = p => !p.stopped && p.cfg.seconds > 0;
  function slot(c, now) {
    const base = now - now % DAY;
    const start = base + c.start;
    const next = start + Math.max(0, Math.floor((now-start)/c.period)+1) * c.period;
    return next < base+c.end ? next : start + DAY;
  }
  function validate(c) {
    const ints = ['min','max','seconds','step','every','start','end','period','feed','scatter','down','downMax'];
    if (!ints.every(k => Number.isInteger(c[k]))) throw Error('Nhập đủ các giá trị nguyên.');
    if (c.start<0 || c.end>DAY || c.start>=c.end || c.period<60 || c.period>DAY || c.period%60)
      throw Error('Kiểm tra giờ bắt đầu, giờ kết thúc và chu kỳ.');
    if(!Number.isInteger(c.reduceAfter)||c.reduceAfter<1||c.reduceAfter>1440)throw Error('Số lần dư mức 1 phải từ 1 đến 1440.');
    if(c.down<1||c.down>c.downMax||c.downMax>999999)throw Error('Độ sâu thả nhá nằm ngoài giới hạn của IO.');
    if (c.min<0 || c.max<c.min || c.seconds<c.min || c.seconds>c.max)
      throw Error('Thời lượng phải nằm giữa mức tối thiểu và tối đa.');
    if (c.step<1 || c.every<1 || c.every>1440 || c.feed<45 || c.feed>100 || c.scatter<45 || c.scatter>100)
      throw Error('Kiểm tra bước, N và hai mức động cơ (45–100).');
  }
  function log(s,p,text,source='IO Mini',details=null) {
    s.log.unshift({at:s.now,id:p.id,text,source, details});
    if (s.log.length>120) s.log.length=120;
  }
  const startFeed=[17,17,19,0], firstSurveyAt=22790;
  // N8 sends the IO setting at request time, before the camera or AI responds.
  // The opening readings in the demo belong to the fixed, pre-simulated morning.
  function feedAt(p,r) {
    if(Number.isFinite(r.feedSeconds))return r.feedSeconds;
    if(r.id===1 && r.at===firstSurveyAt && p.id<=3)return startFeed[p.id-1];
    return null;
  }
  function survey(p,at,raw,status) {
    return {id:++p.serial,at,feedSeconds:p.cfg.seconds,raw,status,patch:{},edited:false,used:false,edits:[]};
  }
  function readings(p) {
    return [p.last,...p.history].filter(Boolean).sort((a,b)=>b.at-a.at || b.id-a.id);
  }
  function seed() {
    const s={now:22860,log:[],links:{A:true,B:true,C:true,D:true},ponds:[]};
    const values=[metrics(2,84,"Nghi ngờ đốm trắng"),null,metrics(2,null,null),null];
    for(let i=0;i<4;i++){
      const cfg={seconds:startFeed[i],min:0,max:22,step:1,period:300,start:i===2?20400:21600,end:64800,
        reduceAfter:3,every:[4,4,8,1][i],feed:60,scatter:70,down:2000+i*100,downMax:6000};
      const p={id:i+1,io:'ABCD'[i],ioid:'IO262000'+(i+1),cfg,serial:0,stopped:false,next:slot(cfg,s.now),run:null,
        streak:0,count:i===3?0:1,feedSeconds:i===3?0:cfg.seconds,completed:[5,5,9,0][i],lastEnd:i===3?null:22800+cfg.seconds,
        pending:null,hoist:null,jobs:[],checks:i===3?0:1,
        cameraDelay:4,hasFlash:true,scenario:['fast','lost','unclear','slow'][i],example:metrics(2,84-i*3,null),history:[]};
      if(i!==3){
        p.last=survey(p,firstSurveyAt,values[i],['ok','lost','unclear'][i]);
        if(i===0){p.last.patch={leftover_level:1};p.last.edited=true;
          p.last.edits.push({at:22852,by:'Người nuôi',reason:'Kiểm tra nhá, cám còn ít',before:values[i],after:metrics(1,84,"Nghi ngờ đốm trắng")});}
      }
      s.ponds.push(p);
    }
    s.log=[
      {at:22852,id:1,text:'Sửa cám dư từ 2 xuống 1 · Giữ 17 s',source:'Người nuôi'},
      {at:22850,id:2,text:'Mất kết quả AI · Giữ 17 s',source:'Vision'},
      {at:22819,id:3,text:'Hoàn tất lượt rải 19 s · 1/8 lượt',source:'IO Mini'},
      {at:22817,id:2,text:'Hoàn tất lượt rải 17 s · 1/4 lượt',source:'IO Mini'},
      {at:22817,id:1,text:'Hoàn tất lượt rải 17 s · 1/4 lượt',source:'IO Mini'},
      {at:22795,id:3,text:'Thước bị che · Chưa đo được cỡ tôm',source:'Vision'}
    ];
    return s;
  }
  function effective(r) {return {...metrics(null,null,null),...r?.raw,...r?.patch};}
  function validMetric(k,v) {
    return v===null || (k===keys[2] ? typeof v==='string' && !!v.trim() && v.length<=240 : k===keys[1] ? Number.isFinite(v)&&v>0 :
      Number.isInteger(v)&&v>=0&&v<=3);
  }
  // Same signed count as IO #103. Compute without consuming a reading twice.
  function dose(p,v){
    const c=p.cfg,level=v.leftover_level;
    if(!c.seconds||![0,1,2,3].includes(level))return null;
    const streak=level===0?Math.max(0,p.streak)+1:level===1?Math.min(0,p.streak)-1:0;
    if(streak===1||(streak<0&&-streak<c.reduceAfter))return {seconds:null,streak};
    const steps=level===0?1:level===3?-2:-1;
    const n=Math.max(c.min,Math.min(c.max,c.seconds+steps*c.step));
    return {seconds:n===c.seconds?null:n,streak:0};
  }
  function decision(s,p) {
    const r=p.last;
    if(!r||r.status!=='ok'||!active(p)||p.run?.at===s.now||r.used||p.manual||r.edited||
      s.now-(r.ready??r.at)>=90||!s.links[p.io]||r.raw?.shrimp_length_mm==null||p.pending)return null;
    return dose(p,r.raw);
  }
  const propose=(s,p)=>decision(s,p)?.seconds??null;
  function queue(s,p,cfg,source='tay') {
    validate(cfg);
    if(!s.links[p.io]) throw Error('IO mất kết nối. Chưa gửi thay đổi.');
    // Operator changes and AI decisions must respect the commissioned time limits.
    if(cfg.min!==p.cfg.min || cfg.max!==p.cfg.max)throw Error('Không được đổi giới hạn thời gian rải.');
    if(source!=='tay' && cfg.seconds!==propose(s,p)) throw Error('Đề xuất đã thay đổi hoặc hết hạn.');
    if(p.pending) log(s,p,'Hủy bản chờ cũ','ROSA');
    const at=p.next;
    if(source!=='tay' && Math.floor(at/DAY)!==Math.floor(s.now/DAY)) return;
    if(source==='tay'){p.manual=true;p.streak=0;}
    p.pending={cfg:{...cfg},source,at,survey:source==='tay'?null:p.last.id};
    p.next=at;
    log(s,p,'Đã nhận '+cfg.seconds+' s · Chờ '+time(at),source==='tay'?'Người nuôi':'ROSA',
      {before:{...p.cfg},after:{...cfg}});
  }
  function cancel(s,p) {
    if(!p.pending)return;
    if(!s.links[p.io])throw Error('IO chưa xác nhận hủy.');
    p.pending=null;
    log(s,p,'Đã hủy thay đổi đang chờ','IO Mini');
  }
  function override(s,p,patch,reason,by) {
    const r=p.last;
    if(!r)throw Error('Chưa có lần đọc nhá.');
    reason=(reason??'').trim();
    if(reason.length>150)throw Error('Ghi chú tối đa 150 ký tự.');
    if(!Object.keys(patch).every(k=>keys.includes(k)&&validMetric(k,patch[k])))throw Error('Chỉ số không hợp lệ.');
    if(JSON.stringify(r.patch)===JSON.stringify(patch))throw Error('Chưa thay đổi chỉ số nào.');
    const before=effective(r);
    if(p.pending?.survey===r.id && s.links[p.io]) {cancel(s,p);}
    const pendingOffline=p.pending?.survey===r.id;
    r.patch={...patch};r.edited=true;
    const entry={at:s.now,by,reason,before,after:effective(r)};
    r.edits.push(entry);
    log(s,p,(Object.keys(patch).length?'Ghi đè':'Bỏ ghi đè')+(reason?' · '+reason:''),by,entry);
    if(pendingOffline)log(s,p,'Chưa xác nhận hủy · IO đang ngoại tuyến','ROSA');
  }
  function stop(s,p) {
    if(!s.links[p.io]) throw Error('IO mất kết nối. Chưa xác nhận dừng.');
    if(p.stopped && !p.cfg.seconds && !p.pending?.cfg.seconds) throw Error('Cần đặt thời lượng dương để chạy lại.');
    if(!p.stopped){
      cancel(s,p);p.run=null;p.hoist=null;p.exposure=null;p.manualTray=false;
      p.hoistTarget=p.cfg.down;log(s,p,'Gửi lệnh hạ nhá · '+p.hoistTarget);
    }else{
      if(p.hoist)throw Error('Nhá đang hoạt động.');
      const day=s.now-s.now%DAY;
      p.next=s.now<day+p.cfg.start?day+p.cfg.start:s.now+p.cfg.period;
      if(p.next>=day+p.cfg.end)p.next=day+DAY+p.cfg.start;
    }
    p.manual=true;p.streak=0;
    p.stopped=!p.stopped;
    log(s,p,p.stopped?'Đã dừng hai động cơ':'Đã tiếp tục lịch rải','Người nuôi');
  }
  function lift(s,p,manual=false){
    if(p.hoist||p.run||!s.links[p.io]&&manual)return false;
    log(s,p,manual?'Đọc nhá bằng tay':'GOHOME · Kéo nhá sau '+p.count+' lượt');
    p.homeWait=p.homeTimeout?30:10;p.homeMissed=false;
    p.hoist=s.now;p.manualTray=manual;p.manual=false;
    if(!manual)p.count=0;
    return true;
  }
  function readTray(s,p) {
    if(p.last)p.history.unshift(p.last);
    p.history.length=Math.min(12,p.history.length);
    const mode=s.links[p.io]?p.scenario:'offline';
    p.last=survey(p,s.now,null,'waiting');
    p.last.offline=mode==='offline';
    p.last.ready=s.now;
    // A real exposure can start several seconds after IO asks ROSA.
    const canShoot=!p.last.offline&&p.hasFlash&&Number.isInteger(p.cameraDelay)&&p.cameraDelay>=0&&p.cameraDelay<19;
    if(canShoot)p.exposure={record:p.last,at:s.now+p.cameraDelay,residue:p.example.leftover_level,obscured:mode==='unclear'};
    if(mode!=='offline')p.checks++;
    log(s,p,(p.homeMissed?'Chưa về HOME · ':'Nhá ổn định · ')+(mode==='offline'?'Mất kết nối':'Yêu cầu ảnh #'+p.last.id));
    const delay={fast:5,slow:60,lost:90,unclear:5,offline:1}[mode];
    p.jobs.push({due:s.now+delay+(canShoot?p.cameraDelay:0),id:p.last.id,
      mode:canShoot?mode:'offline',raw:{...p.example}});
    p.jobs.sort((a,b)=>a.due-b.due);
  }
  function result(s,p,j) {
    const r=p.last.id===j.id?p.last:p.history.find(x=>x.id===j.id);
    if(!r || r.status!=='waiting') return;
    r.status=j.mode==='lost'||j.mode==='offline'?'lost':j.mode==='unclear'?'unclear':'ok';
    if(r.status!=='lost')r.raw=r.status==='unclear'?{...j.raw,shrimp_length_mm:null}:j.raw;
    log(s,p,(r.status==='lost'?'Không nhận được kết quả':r.status==='unclear'?'Thước bị che':'Cám dư mức '+r.raw.leftover_level)+
      (r.edited?' · Giữ bản sửa tay':''),'Vision');
    if(r!==p.last)return;
    if(s.onResult){s.onResult(p,r);return;}
    const next=decision(s,p);
    if(!next)return;
    if(next.seconds!==null)queue(s,p,{...p.cfg,seconds:next.seconds},'auto');
    p.streak=next.streak;
  }
  function tick(s,p) {
    const n=s.now;
    if(n%DAY===0){p.count=0;p.completed=0;p.lastEnd=null;p.checks=0;}
    if(p.run && n===p.run.end) {
      p.lastEnd=n;p.count++;p.completed++;
      log(s,p,'Hoàn tất lượt rải '+p.run.seconds+' s · '+p.count+'/'+p.cfg.every+' lượt');
      p.run=null;
    }
    // This branch has no dependency on the Vision job or connection state.
    if(p.hoist){
      const elapsed=n-p.hoist;
      if(elapsed===p.homeWait){
        p.homeMissed=!!p.homeTimeout;
        if(p.homeMissed)log(s,p,'SETHOME · Đặt vị trí hiện tại về 0');
        if(!p.stopped||p.manualTray)readTray(s,p);
      }
      if(p.exposure?.at===n){
        const {record,residue,obscured}=p.exposure;
        record.at=n;record.photo={residue,obscured,flash:true};
        log(s,p,'Chụp có flash · '+(n-record.ready)+' s sau yêu cầu');
        p.exposure=null;
      }
      if(elapsed===p.homeWait+20){
        p.hoistTarget=p.cfg.down;
        log(s,p,'Gửi lệnh hạ nhá · '+p.hoistTarget);
        p.hoist=null;p.manualTray=false;
      }
    }
    if(n===p.next-60 && p.cfg.period>60 && active(p) && (p.pending?.cfg.seconds??p.cfg.seconds)>0 && p.count>=(p.pending?.cfg.every??p.cfg.every)){
      lift(s,p);
    }
    if(n===p.next) {
      if(p.pending){
        const q=p.pending;
        p.cfg=q.cfg;
        if(p.last && q.survey===p.last.id) p.last.used=true;
        if(!p.cfg.seconds)p.count=0;
        p.pending=null;
        log(s,p,'Đã áp '+p.cfg.seconds+' s');
      }
      const day=n-n%DAY;
      p.next=n+p.cfg.period;
      if(p.next>=day+p.cfg.end)p.next=day+DAY+p.cfg.start;
      if(active(p) && !p.hoist && !p.run) {
        p.feedSeconds=p.cfg.seconds; // #101.3 is captured before either motor starts.
        p.run={at:n,seconds:p.feedSeconds,feed:p.cfg.feed,scatter:p.cfg.scatter,end:n+p.feedSeconds};
        log(s,p,'Rải '+p.cfg.seconds+' s');
      }else if(p.hoist||p.run)log(s,p,'Bỏ lượt · Cơ cấu chưa sẵn sàng');
    }
    while(p.jobs.length && p.jobs[0].due<=n)result(s,p,p.jobs.shift());
  }
  function advance(s,seconds){
    if(!Number.isInteger(seconds)||seconds<1||seconds>DAY)throw Error('Khoảng chạy không hợp lệ.');
    const end=s.now+seconds;
    while(s.now<end){
      s.now++;
      for(const p of s.ponds)tick(s,p);
    }
  }
  function seek(s,event) {
    const deadline=s.now+DAY;
    while(s.now<deadline) {
      advance(s,1);
      if(s.ponds.some(p=>event==='tray'?p.hoist===s.now:p.run?.at===s.now))return;
    }
    throw Error('Không có mốc phù hợp trong 24 giờ tới.');
  }
  function phase(s,p) {
    if(p.hoist)return p.homeMissed?'Chưa về HOME':s.now-p.hoist<p.homeWait?'Kéo nhá':'Giữ nhá';
    if(p.stopped)return 'Tạm dừng';
    if(!p.cfg.seconds)return 'Chờ đặt lại';
    return p.run?'Đang rải':'Theo lịch';
  }
  function telemetry(s,io) {
    const payload={Link:s.links[io]?'ON':'OFF'};
    for(const p of s.ponds.filter(p=>p.io===io)){
      payload.O102=p.hoist?(p.homeMissed?'SETHOME':'GOHOME'):(p.hoistTarget??p.cfg.down);
      const addr='O101';
      payload[addr+'.1']=payload[addr+'.2']=p.run?'ON':'OFF';
      payload.T=p.cfg.seconds;
      payload.count=p.count;
      payload.state=phase(s,p);
    }
    return payload;
  }
  const api={seed,keys,readings,feedAt,seek,validate,active,slot,time,phase,metrics,dose,propose,effective,
    advance,queue,cancel,stop,lift,override,telemetry,log};
  if(typeof module!=='undefined')module.exports=api;
  else root.ShrimpLab=api;
})(globalThis);
