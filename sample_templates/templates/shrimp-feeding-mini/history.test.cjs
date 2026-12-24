'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const file=name=>fs.readFileSync(path.join(__dirname,name),'utf8');
const script=name=>file('dashboard_vi.html').match(new RegExp('/('+name+'(?:-mini2)?\\.js)\\?'))[1];
const source=file(script('dashboard')).replace('try{init();}catch(e){fail(e);}',
  'window.ui={handle,render,openHistory,refreshHistory,watchTray,ponds,close};');
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const row=(id,food=1)=>({id,at:1800000000+id,revision:0,status:food==null?'unclear':'ok',
  raw:JSON.stringify({leftover_level:food,shrimp_length_mm:food==null?null:112,disease_level:null}),
  patch:'{}',edits:'[]',feedSeconds:12,total:id,anchorId:id});

function setup(){
  const requests=[],timers=new Set(),window={ShrimpFeeding:require('./'+script('feeding'))};
  const drawer={open:false,showModal(){this.open=true;},close(){this.open=false;},
    classList:{toggle(k,b){this[k]=b;},contains(k){return !!this[k];}}};
  const body={},read={},article={querySelector:k=>k==='.pond-body'?body:read};
  const nodes={drawer,heading:{},error:{},work:{},farm:{},panel:{},actions:{get childElementCount(){return this.innerHTML?1:0;}},
    ponds:{children:[article],childElementCount:1},'shrimp-config':{textContent:'{"sessionId":"IO262TEST@simulate","syncId":"demo"}'}};
  const document={getElementById:k=>nodes[k]};
  const fetch=(url,options)=>{
    const {promise,resolve,reject}=Promise.withResolvers();
    requests.push({...JSON.parse(options.body),reject,reply:rows=>resolve({ok:true,json:async()=>rows})});
    return promise;
  };
  vm.runInNewContext(source,{window,document,fetch,AbortSignal,
    setTimeout:fn=>{timers.add(fn);return fn;},clearTimeout:fn=>timers.delete(fn)});
  return {...nodes,...window.ui,p:window.ui.ponds[0],requests,timers,body};
}
test('camera settings are accessible independently of a reading or a live IO',()=>{
  const u=setup();
  u.render();
  assert.match(u.body.innerHTML,/data-do="camera-settings"[^>]+aria-label="Cài đặt camera Ao 01"[^>]*>.*?Camera<\/button><button class="tray-reading"[^>]+disabled/);
});
test('camera configuration uses only the selected IO, its SyncID and a trusted Vision URL',async()=>{
  const calls=[],config={sessions:[{title:'Ao A',sessionId:'IO265A@one'},{title:'Ao B',sessionId:'IO265B@two'}],syncId:'farm 1'};
  let editor='IO265B',url='https://vision.ioeasy.com/config?apikey=demo%2Bcam%26b';
  const fetch=async(path,options)=>{
    calls.push({path,...options});
    return {ok:true,json:async()=>path==='/api/backends'?{ioid:editor}:{config_url:url}};
  };
  const window={ShrimpFeeding:require('./'+script('feeding'))};
  vm.runInNewContext(source.replace('window.ui={handle','window.ui={savedCameraKey,handle'),{
    window,fetch,document:{getElementById:()=>({textContent:JSON.stringify(config)})},URLSearchParams,URL
  });
  const read=()=>window.ui.savedCameraKey(window.ui.ponds[1],AbortSignal.timeout(1000));
  assert.equal(await read(),'demo+cam&b');
  assert.equal(calls.length,2);
  assert.deepEqual(JSON.parse(calls[0].body),{action:'connect',ioid:'IO265B',sessionId:'IO265B@two'});
  assert.equal(calls[1].path,'/api/ai-cameras/CAM01/events?ioid=IO265B&syncId=farm+1&name=ket-qua-nha');
  assert.equal(calls[1].method??'GET','GET');
  assert.equal(calls[1].cache,'no-store');
  editor='IO265A';
  await assert.rejects(read,/không khớp/);
  assert.equal(calls.length,3);
  editor='IO265B';url='https://example.org/config?apikey=wrong';
  await assert.rejects(read,/không hợp lệ/);
});
test('card shows the timestamp of the displayed reading once, including after edits',async()=>{
  const u=setup();
  u.render();
  assert.doesNotMatch(u.body.innerHTML,/<time /);
  for(const record of [row(94),{...row(94),patch:'{"leftover_level":2}'},row(95,null)]){
    const pending=u.refreshHistory();
    u.requests.at(-1).reply([record]);
    await pending;
    const date=new Date(record.at*1000);
    const short=[date.getDate(),date.getMonth()+1].map(n=>String(n).padStart(2,'0')).join('/');
    const hour=date.toLocaleTimeString('vi-VN',{hour12:false});
    assert.match(u.body.innerHTML,/<span class="photo">.*<time class="reading-time"/);
    assert.ok(u.body.innerHTML.includes('datetime="'+date.toISOString()+'"'));
    assert.ok(u.body.innerHTML.includes('>'+short+' · '+hour+'</time>'));
    assert.equal(u.body.innerHTML.replace(/<[^>]+>/g,'').split(hour).length,2);
  }
  const page=u.openHistory(u.p);
  u.requests.at(-1).reply([row(95),row(94)]);
  await page;
  assert.doesNotMatch(u.panel.innerHTML,/class="reading-time"/);
});
test('history opens immediately and ignores a reply after closing or reopening',async()=>{
  const u=setup();
  await u.handle('readings',null,1);
  assert.equal(u.drawer.open,true);
  assert.match(u.panel.innerHTML,/Đang tải lịch sử/);
  u.close();
  const next=u.openHistory(u.p);
  u.requests[1].reply([row(94),row(93,null)]);
  await next;
  u.requests[0].reply([row(93,null)]);
  await flush();
  assert.match(u.panel.innerHTML,/Chưa có chỉ số/);
  assert.doesNotMatch(u.panel.innerHTML,/Khuất thước/);
  assert.match(u.actions.innerHTML,/Trang 1 \/ 10/);
  assert.match(u.body.innerHTML,/112 mm/);
  assert.equal(u.p.last.id,94);
  const old=u.openHistory(u.p);
  u.close();
  u.requests[2].reply([row(95)]);
  await old;
  assert.equal(u.drawer.open,false);
  assert.equal(u.p.last.id,94);
});
test('failed page can be retried with its anchor and new results leave page two alone',async()=>{
  const u=setup(),first=u.openHistory(u.p);
  u.requests[0].reply([row(94)]);
  await first;
  await u.handle('history-page','2',1);
  u.requests[1].reject(new DOMException('timeout','TimeoutError'));
  await flush();
  assert.match(u.actions.innerHTML,/Thử lại/);
  assert.equal(u.error.hidden,false);
  await u.handle('history-retry',null,1);
  assert.equal(u.requests[2].skip,10);
  assert.equal(u.requests[2].anchor,94);
  u.requests[2].reply([{...row(84),total:94,anchorId:94}]);
  await flush();
  assert.equal(u.error.hidden,true);
  const latest=u.refreshHistory();
  u.requests[3].reply([row(95)]);
  await latest;
  assert.equal(u.p.page,2);
  assert.equal(u.p.records[0].id,84);
  assert.equal(u.p.last.id,95);
  await u.handle('history-page','1',1);
  assert.equal(u.requests[4].anchor,0);
  u.requests[4].reply([row(95)]);
  await flush();
  assert.equal(u.p.records[0].id,95);
});
test('missing stream notification recovers from stored data and updates the open first page',async()=>{
  const u=setup(),first=u.openHistory(u.p);
  u.requests[0].reply([row(93,null)]);
  await first;
  u.watchTray(u.p);
  u.watchTray(u.p);
  assert.equal(u.timers.size,1);
  const pending=[...u.timers][0]();
  assert.equal(u.requests[1].macro,'shrimp-latest');
  u.requests[1].reply([row(94)]);
  await pending;
  assert.equal(u.timers.size,0);
  assert.equal(u.requests[2].macro,'shrimp-history-page');
  u.requests[2].reply([row(94),row(93,null)]);
  await flush();
  assert.equal(u.p.last.id,94);
  assert.match(u.panel.innerHTML,/data-survey="94"/);
  assert.match(u.body.innerHTML,/112 mm/);
  assert.equal(u.requests.length,3);
});
test('an older latest query cannot undo a newer page and vice versa',async()=>{
  const u=setup(),old=u.refreshHistory(),page=u.openHistory(u.p);
  u.requests[1].reply([row(94)]);
  await page;
  u.requests[0].reply([row(93,null)]);
  await old;
  assert.equal(u.p.last.id,94);
  const loading=u.openHistory(u.p),latest=u.refreshHistory();
  u.requests[3].reply([row(95)]);
  await latest;
  u.requests[2].reply([row(94)]);
  await flush();
  u.requests[4].reply([row(95)]);
  await loading;
  assert.equal(u.p.last.id,95);
  assert.equal(u.p.records[0].id,95);
});
