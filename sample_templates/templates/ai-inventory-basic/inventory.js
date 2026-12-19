(function () {
  'use strict';
  const assetRoot=document.currentScript?.src?new URL('.',document.currentScript.src).pathname:'/sample_dashboards/ai-inventory-basic/';
  const root = document.getElementById('inventory-root');
  const contextNode = document.getElementById('inventory-page-context');
  const publicPage = Boolean(contextNode);
  const cfg = JSON.parse(document.getElementById(publicPage ? 'inventory-page-context' : 'inventory-config').textContent);
  const pageMeta = publicPage ? JSON.parse(document.getElementById('inventory-page-meta').textContent) : null;
  const iotMode = (publicPage ? pageMeta.publicApi.warehouseMode : cfg.warehouseMode) === 'iot';
  const session = cfg.databaseSessionId || '';
  const ioid = publicPage ? cfg.ioid : session.split('@')[0];
  let cameras = [], selected = '', selectedEvent = '', offset = 0, loadVersion = 0, eventVersion = 0, leaving = false, requestId = '';
  const historyPageSize = 30;
  const payingEvents = new Set();
  const completedMutations = new Set();
  let hasNextPage = false;
  let databaseStream = null, refreshTimer = null, refreshPending = false, refreshRunning = false;
  const byId = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date = value => value ? new Date(value).toLocaleString('vi-VN') : '—';
  const delta = value => value == null ? 'Lần đầu' : (value > 0 ? '+' : '') + value;
  const labels = {applied:'Đã cập nhật',paid:'Đã thanh toán',needs_review:'Cần kiểm tra',stale:'Cấu hình đã đổi',failed:'Đếm lỗi',partial:'Kết quả chưa đủ',busy:'Camera đang bận',unknown:'Chưa xác định'};
  const settingsIcon='<span aria-hidden="true">⚙︎</span>';
  const copyIcon='<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/></svg>';
  // Copied from monitoring-aquaculture-ponds; appearance comes entirely from dashboard-themes.css.
  const themePickerHtml = `<div class="theme-picker" id="theme-picker">
    <button class="theme-picker-toggle" type="button" id="theme-picker-toggle" aria-label="Chọn giao diện"
      aria-haspopup="true" aria-expanded="false">&#127912;</button>
    <div class="theme-picker-menu" id="theme-picker-menu" role="menu" aria-label="Tùy chọn giao diện">
      <button class="theme-menu-button" type="button" data-theme-option="neumorphism"
        role="menuitemradio">Neumorphism</button>
      <button class="theme-menu-button" type="button" data-theme-option="aurora-ui" role="menuitemradio">Aurora
        UI</button>
      <button class="theme-menu-button" type="button" data-theme-option="modern-flat" role="menuitemradio">Modern
        Flat</button>
      <button class="theme-menu-button" type="button" data-theme-option="glassmorphism"
        role="menuitemradio">Glassmorphism</button>
      <button class="theme-menu-button" type="button" data-theme-option="cyberpunk"
        role="menuitemradio">Cyberpunk</button>
      <button class="theme-menu-button" type="button" data-theme-option="neo-brutalism" role="menuitemradio">Neo
        Brutalism</button>
      <button class="theme-menu-button" type="button" data-theme-option="bento-grid" role="menuitemradio">Bento
        Grid</button>
    </div>
  </div>`;
  let themePickerToggle, themePickerMenu;
  function status(text, error) { byId('status').textContent=text; byId('status').className=error?'error':''; }
  async function jsonRequest(url, body, mutationId) {
    const r = await fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json',...(mutationId?{'X-ROSA-Mutation-Id':mutationId}:{})},body:JSON.stringify(body)});
    const d = await r.json();
    if(r.status===429)throw new Error('Đang có nhiều yêu cầu. Vui lòng thử lại sau tối đa '+(Number(r.headers.get('Retry-After'))||60)+' giây.');
    if (!r.ok || d.ok === false || d.c1 === 'FAIL') throw new Error(d.message || d.error || 'Không thể xử lý yêu cầu.');
    return d;
  }
  async function macro(name, params = {}) {
    if(publicPage) { params={...params}; delete params.camera_id; }
    if(!publicPage&&['warehouse-latest','warehouse-history','warehouse-event'].includes(name))name+='-admin';
    const url = publicPage ? '/api/iot-page-macro/'+encodeURIComponent(ioid)+'/'+encodeURIComponent(cfg.pageId)
      : '/api/'+encodeURIComponent(session)+'/'+encodeURIComponent(cfg.syncId)+'/data';
    const mutationId=!publicPage&&['warehouse-history-delete','warehouse-history-edit'].includes(name)?crypto.randomUUID():undefined;
    const d = await jsonRequest(url,publicPage?{macro:name,params}:Object.assign({macro:name},params),mutationId);
    if(mutationId){completedMutations.add(mutationId);if(completedMutations.size>100)completedMutations.delete(completedMutations.values().next().value);}
    return Array.isArray(d) ? d : (Array.isArray(d.rows) ? d.rows : []);
  }
  function renderShell() {
    const title=cfg.title==='Kho AI cơ bản'?'Quản lý kho':(cfg.title||'Quản lý kho');
    document.title=publicPage?'Kiểm kê kho':title;
    document.body.classList.toggle('employee',publicPage);
    const tabs='<nav id="tabs" class="tabs" role="tablist" aria-label="Camera"></nav>';
    if(publicPage) {
      root.innerHTML='<header><span class="eyebrow">KIỂM KÊ KHO</span><h1 id="area-title">Kiểm kê kho</h1></header>'+tabs+'<div id="status" role="status"></div><section id="latest"><div class="empty">Đang tải…</div></section><div class="update-action"><button id="update" class="primary" disabled>Cập nhật</button></div><section id="employee-photo"></section>';
      byId('update').onclick=update;
    } else {
      root.innerHTML='<div id="status" role="status"></div><div class="warehouse-grid"><section class="panel history-panel"><div class="history-heading"><div class="history-title"><h2>Camera & lịch sử</h2><button id="refresh" class="icon-button" aria-label="Tải lại" title="Tải lại">↻</button></div><div class="history-tools"><label class="check"><input id="hide-errors" type="checkbox">Ẩn lỗi</label><label class="check"><input id="only-changes" type="checkbox">Hiện thay đổi</label><nav class="history-pager" aria-label="Phân trang lịch sử"><button id="history-prev" type="button" aria-label="Trang trước" title="Trang trước" disabled>‹</button><span id="history-page" aria-label="Trang 1" aria-live="polite">1</span><button id="history-next" type="button" aria-label="Trang sau" title="Trang sau" disabled>›</button></nav></div></div>'+tabs+'<div class="scroll history-scroll"><table><thead><tr><th>Thời điểm</th><th>SĐT</th><th>Trạng thái</th><th class="number">Tổng</th><th class="number">±</th><th aria-label="Thao tác"></th></tr></thead><tbody id="history"></tbody></table></div><div id="camera-editor" role="tabpanel" aria-label="Cài đặt camera" hidden></div></section><section class="panel image-panel" aria-label="Ảnh và sản phẩm kiểm kê"><div id="latest"><div class="empty">Chọn lần kiểm kê để xem ảnh.</div></div></section><section class="panel stock-panel"><div class="panel-heading"><h2>Tổng tồn kho</h2><button id="manage-products" type="button">Sản phẩm</button></div><div id="stock"><div class="empty">Đang tải…</div></div></section></div>';
      byId('hide-errors').onchange=()=>select(selected);
      byId('only-changes').onchange=()=>select(selected);
      byId('history-prev').onclick=()=>changeHistoryPage(-1);
      byId('history-next').onclick=()=>changeHistoryPage(1);
      byId('history').onclick=e=>{const remove=e.target.closest('[data-delete-event]');if(remove){deleteHistory(remove.dataset.deleteEvent);return;}const pay=e.target.closest('[data-pay-event]');if(pay){payHistory(pay.dataset.payEvent,pay);return;}const edit=e.target.closest('[data-edit-event]');if(edit){editHistory(edit.dataset.editEvent);return;}const tr=e.target.closest('[data-event]');if(tr)showEvent(tr.dataset.event);};
      byId('history').onkeydown=e=>{if(e.target.closest('button'))return;if(e.key==='Enter'||e.key===' '){const tr=e.target.closest('[data-event]');if(tr){e.preventDefault();showEvent(tr.dataset.event);}}};
      byId('refresh').onclick=()=>load().catch(e=>status(e.message,true));
      byId('manage-products').onclick=()=>import(assetRoot+'products-ui.js?v=1').then(module=>module.open({macro,refresh:load})).catch(e=>status(e.message,true));
      if(iotMode && cfg.warehouseDoorSettings === true) {
        const doorButton=document.createElement('button');doorButton.type='button';doorButton.id='warehouse-door-settings';doorButton.textContent='Cửa kho';
        const productsButton=byId('manage-products'),management=document.createElement('div');management.className='toolbar';
        productsButton.replaceWith(management);management.append(doorButton,productsButton);
        doorButton.onclick=()=>import(assetRoot+'door-admin.js?v=2026.10.07.3').then(module=>module.open({macro,cfg,cameraId:selected})).catch(e=>status(e.message,true));
      }
      root.insertAdjacentHTML('beforeend',themePickerHtml);
      themePickerToggle=byId('theme-picker-toggle');themePickerMenu=byId('theme-picker-menu');
      document.addEventListener('click', function (event) {
        var themeOption = event.target && typeof event.target.closest === 'function' ? event.target.closest('[data-theme-option]') : null;
        if (themeOption) {
          setTheme(String(themeOption.getAttribute('data-theme-option') || 'neumorphism'));
          closeThemePickerMenu();
          return;
        }
        var themeToggle = event.target && typeof event.target.closest === 'function' ? event.target.closest('#theme-picker-toggle') : null;
        if (themeToggle) {
          if (themePickerMenu.classList.contains('is-open')) closeThemePickerMenu();
          else openThemePickerMenu();
          return;
        }
        if (!themePickerMenu.contains(event.target)) closeThemePickerMenu();
      });


    }
    byId('tabs').onclick=e=>{
      if(!publicPage&&e.target.closest('[data-add-camera]')){editCamera();return;}
      const edit=e.target.closest('[data-edit-camera]');
      if(edit&&!publicPage){editCamera(cameras.find(c=>c.camera_id===edit.dataset.editCamera));return;}
      const b=e.target.closest('[data-camera]');if(b&&!leaving)select(b.dataset.camera);
    };
  }
      function setTheme(nextTheme) {
        document.documentElement.setAttribute("data-theme", nextTheme);
        try { window.localStorage.setItem("sample-dashboard-theme", nextTheme); } catch (error) {}
        Array.prototype.forEach.call(themePickerMenu.querySelectorAll("[data-theme-option]"), function (button) {
          var isActive = String(button.getAttribute("data-theme-option") || "") === nextTheme;
          button.setAttribute("aria-pressed", isActive ? "true" : "false");
          button.setAttribute("aria-checked", isActive ? "true" : "false");
        });
      }

      function closeThemePickerMenu() {
        themePickerMenu.classList.remove("is-open");
        themePickerToggle.setAttribute("aria-expanded", "false");
      }

      function openThemePickerMenu() {
        themePickerMenu.classList.add("is-open");
        themePickerToggle.setAttribute("aria-expanded", "true");
      }

  function itemsOf(row) {try{return JSON.parse(row?.items||'[]');}catch{return [];}}
  function photo(row) {
    let image='';try {const u=new URL(row.image_url);if(u.protocol==='https:')image=u.href;}catch{}
    return image?'<a class="photo" href="'+esc(image)+'" target="_blank" rel="noopener"><img src="'+esc(image)+'" alt="Ảnh kiểm kê" loading="lazy"></a>':'<div class="empty">Chưa có ảnh</div>';
  }
  function snapshot(row) {
    if(!row)return '<div class="empty">Chưa có lần kiểm kê.</div>';
    return photo(row)+'<ul class="snapshot-products" tabindex="0" aria-label="Sản phẩm kiểm kê">'+itemsOf(row).map(i=>'<li><span class="product-name">'+esc(i.name)+'<small class="muted">'+esc(i.sku)+'</small></span><span class="product-count"><strong aria-label="Số lượng: '+esc(i.quantity)+'">'+esc(i.quantity)+'</strong>'+(i.delta==null?'':'<small class="muted" aria-label="Thay đổi: '+esc(delta(i.delta))+'">('+esc(delta(i.delta))+')</small>')+'</span></li>').join('')+'</ul>';
  }
  function employeeSnapshot(row) {
    byId('latest').innerHTML=row?'<div class="employee-items">'+itemsOf(row).map(i=>'<div class="employee-item"><span>'+esc(i.name)+'</span><strong>'+esc(i.quantity)+'</strong></div>').join('')+'</div><p class="updated-time">'+esc(date(row.captured_at))+'</p>':'<div class="empty">Chưa có số lượng kiểm kê.</div>';
    byId('employee-photo').innerHTML=row?photo(row):'';
  }
  async function loadStock() {
    const rows=await macro('warehouse-stock');
    byId('stock').innerHTML=rows.length?'<ul class="stock-grid">'+rows.map(i=>'<li class="stock-card"><strong class="stock-name">'+esc(i.name)+'</strong><span class="muted stock-sku">'+esc(i.sku)+'</span><strong class="stock-quantity">'+esc(i.quantity??'—')+'</strong>'+(i.counted_areas<i.areas?'<span class="muted">'+esc(i.counted_areas)+'/'+esc(i.areas)+' khu vực</span>':'')+'</li>').join('')+'</ul>':'<div class="empty">Chưa có sản phẩm.</div>';
  }
  async function load() {
    if(!publicPage&&iotMode)await macro('warehouse-program-save',{io_command:cfg.ioCommand||'N20'});
    // The authenticated camera QR already binds its camera on the server.
    // A first count must not depend on a previous result or a camera-list read.
    const pageCamera=publicPage?pageMeta.publicApi.context?.camera_id:'';
    cameras=publicPage?(pageCamera?[{camera_id:pageCamera,area_name:cfg.title||'Kiểm kê kho'}]:[]):await macro('warehouse-cameras-admin');
    selected=cameras.some(c=>c.camera_id===selected)?selected:(cameras[0]?.camera_id||'');
    await Promise.all([select(selected),...(!publicPage?[loadStock()]:[])]);
  }
  function revealCameraTab() {
    const tabs=byId('tabs'),button=tabs.querySelector('[aria-selected=true]');if(!button)return;
    const tab=button.closest('.camera-tab')||button,box=tab.getBoundingClientRect(),view=tabs.getBoundingClientRect();
    if(box.right>view.right)tabs.scrollLeft+=box.right-view.right;else if(box.left<view.left)tabs.scrollLeft-=view.left-box.left;
  }
  function renderCameraTabs(id) {
    byId('tabs').innerHTML=cameras.map(c=>'<span class="camera-tab'+(c.camera_id===id?' is-selected':'')+'" role="presentation"><button role="tab" aria-selected="'+(c.camera_id===id)+'" data-camera="'+esc(c.camera_id)+'">'+esc(c.area_name)+(c.enabled===0?' · Tắt':'')+'</button>'+(!publicPage?'<button type="button" class="camera-settings icon-button" data-edit-camera="'+esc(c.camera_id)+'" aria-label="Cài đặt camera '+esc(c.area_name)+'" title="Cài đặt camera">'+settingsIcon+'</button>':'')+'</span>').join('')+(!publicPage?'<button type="button" role="tab" class="add-camera-tab" data-add-camera aria-label="Thêm camera" title="Thêm camera" aria-selected="'+(id==='__new__')+'">+</button>':'');
    if(!publicPage)revealCameraTab();
  }
  async function select(id) {
    selected=id; selectedEvent=''; requestId=''; offset=0; const version=++loadVersion;eventVersion++;
    if(!publicPage)closeCameraEditor();
    renderCameraTabs(id);
    if(publicPage){byId('update').disabled=!id||leaving;byId('area-title').textContent=cameras.find(c=>c.camera_id===id)?.area_name||'Kiểm kê kho';byId('tabs').hidden=cameras.length<2;byId('employee-photo').innerHTML='';}
    else{byId('history').innerHTML='';hasNextPage=false;renderHistoryPager(Boolean(id));}
    byId('latest').innerHTML='<div class="empty">'+(id?'Đang tải…':'Chưa có camera.')+'</div>';
    if(!id){status('');return;}
    status('Đang tải…');
    try {
      if(publicPage){const rows=await macro('warehouse-latest',{camera_id:id});if(version!==loadVersion)return;employeeSnapshot(rows.find(row=>row.request_id));}
      else await loadHistory(0,version);
      if(version===loadVersion)status('');
    } catch(e){if(version===loadVersion)status(e.message,true);}
  }
  function renderHistoryPager(busy=false) {
    byId('history-prev').disabled=busy||offset===0;
    byId('history-next').disabled=busy||!hasNextPage;
    byId('history-page').textContent=String(Math.floor(offset/historyPageSize)+1);
    byId('history-page').setAttribute('aria-label','Trang '+byId('history-page').textContent);
    byId('history').closest('.history-scroll').setAttribute('aria-busy',String(busy));
  }
  async function changeHistoryPage(direction) {
    if((direction<0&&offset===0)||(direction>0&&!hasNextPage))return;
    const version=++loadVersion;eventVersion++;
    try {await loadHistory(offset+direction*historyPageSize,version);if(version===loadVersion)status('');}
    catch(e){if(version===loadVersion)status(e.message,true);}
  }
  async function loadHistory(pageOffset, version=loadVersion, keepEvent='', fromDatabaseEvent=false) {
    renderHistoryPager(true);
    try {
      const params={camera_id:selected,offset:pageOffset,hide_errors:byId('hide-errors').checked?1:0,only_changes:byId('only-changes').checked?1:0};
      const rows=await macro('warehouse-history',params);
      if(version!==loadVersion)return;
      if(!rows.length&&pageOffset>0)return loadHistory(Math.max(0,pageOffset-historyPageSize),version,keepEvent,fromDatabaseEvent);
      // Reuse the existing 30-row macro; one overlapping probe avoids an empty last page.
      const tail=rows.length===historyPageSize?await macro('warehouse-history',{...params,offset:pageOffset+historyPageSize-1}):[];
      if(version!==loadVersion)return;
      const html=rows.map(e=>'<tr tabindex="0" aria-selected="false" data-event="'+esc(e.request_id)+'"><td>'+esc(date(e.captured_at||Number(e.requested_at)))+'</td><td class="staff-phone">'+esc(Number(e.retail_test_event)===1?'—':String(e.actor||'').startsWith('backend:')?'Tự động':e.actor||'—')+'</td><td><span class="badge" title="'+esc(e.error||'')+'">'+esc(Number(e.retail_test_event)===1?'Kiểm thử':e.error==='IMAGE_TOO_DARK'?'Ảnh quá tối':labels[e.status]||e.status)+'</span></td><td class="number">'+esc(e.quantity??'—')+'</td><td class="number">'+esc(e.quantity==null?'—':delta(e.delta))+'</td><td class="history-actions"><button type="button" class="history-edit" data-edit-event="'+esc(e.request_id)+'" '+(Number(e.retail_test_event)===1?'disabled title="Dữ liệu kiểm thử"':e.status==='paid'||e.payment_state?'disabled title="Dòng đang hoặc đã thanh toán"':'')+'>Sửa</button>'+(e.status==='failed'?'<button type="button" class="history-delete" data-delete-event="'+esc(e.request_id)+'" '+(e.payment_state?'disabled title="Dòng đang hoặc đã thanh toán"':'')+'>Xóa</button>':'')+paymentButton(e)+'</td></tr>').join('');
      byId('history').innerHTML=html||'<tr><td colspan="6" class="empty">Chưa có lịch sử.</td></tr>';
      offset=pageOffset;hasNextPage=tail.length>1;
      byId('history').closest('.history-scroll').scrollTop=0;
      if(rows[0]){
        const nextEvent=rows.find(row=>row.request_id===keepEvent)?.request_id||rows[0].request_id;
        if(fromDatabaseEvent&&nextEvent===selectedEvent&&byId('latest').querySelector('.photo, .snapshot-products')){
          byId('history').querySelectorAll('[data-event]').forEach(tr=>tr.setAttribute('aria-selected',String(tr.dataset.event===nextEvent)));
        }else await showEvent(nextEvent,version);
      }else byId('latest').innerHTML='<div class="empty">Chưa có lần kiểm kê.</div>';
    } finally {if(version===loadVersion){renderHistoryPager();if(refreshPending)queueDatabaseRefresh();}}
  }
  function databaseRefreshBlocked() {
    return document.hidden || payingEvents.size>0 || Boolean(byId('history-edit-dialog')||byId('history-delete-dialog')) || !byId('camera-editor').hidden || byId('history').closest('.history-scroll').getAttribute('aria-busy')==='true';
  }
  async function refreshAfterHistoryWrite(keepEvent='') {
    // Reads started after the successful write cover all events already queued.
    // Events from other writers arriving during these reads remain pending.
    clearTimeout(refreshTimer);refreshTimer=null;refreshPending=false;
    await Promise.all([loadHistory(offset,loadVersion,keepEvent),loadStock()]);
  }
  function queueDatabaseRefresh() {
    refreshPending=true;
    if(refreshTimer||refreshRunning||databaseRefreshBlocked())return;
    refreshTimer=setTimeout(async()=>{
      refreshTimer=null;
      if(databaseRefreshBlocked())return;
      refreshPending=false;refreshRunning=true;
      const version=loadVersion;
      // Follow new results only when already viewing the newest event on page 1.
      const keepEvent=offset===0&&selectedEvent===byId('history').querySelector('[data-event]')?.dataset.event?'':selectedEvent;
      try {
        await Promise.all([...(selected?[loadHistory(offset,version,keepEvent,true)]:[]),loadStock()]);
      } catch(error){if(version===loadVersion)status(error.message,true);}
      finally {refreshRunning=false;if(refreshPending)queueDatabaseRefresh();}
    },400);
  }
  function connectDatabaseStream() {
    if(publicPage||!session||databaseStream)return;
    databaseStream=new EventSource('/api/'+encodeURIComponent(session)+'/stream?historyMs=0');
    // Reconnecting alone is not a database change. EventSource reconnects itself.
    databaseStream.onmessage=event=>{
      let data;try{data=JSON.parse(event.data);}catch{return;}
      if(data?.type!=='iodata_changed'||data.syncId!==cfg.syncId)return;
      if(!['warehouse-ai-count-result','warehouse-io-result','retail-pilot-ai-result','retail-pilot-io-result','retail-pilot-stock-correct','warehouse-products-save','warehouse-history-edit','warehouse-history-delete'].includes(data.macro))return;
      if(data.sessionId&&data.sessionId.split('@')[0]!==ioid)return;
      // The response already triggered fresh reads for our own successful write.
      // Match its exact ID, so delayed echoes cannot hide another user's update.
      if(data.mutationId&&completedMutations.has(data.mutationId))return;
      queueDatabaseRefresh();
    };
  }
  function disconnectDatabaseStream() {
    databaseStream?.close();databaseStream=null;
    clearTimeout(refreshTimer);refreshTimer=null;
  }
  async function showEvent(id, version=loadVersion) {
    const detailVersion=++eventVersion;selectedEvent=id;
    byId('history').querySelectorAll('[data-event]').forEach(tr=>tr.setAttribute('aria-selected',String(tr.dataset.event===id)));
    byId('latest').innerHTML='<div class="empty">Đang tải ảnh…</div>';
    try {const rows=await macro('warehouse-event',{camera_id:selected,request_id:id});if(version!==loadVersion||detailVersion!==eventVersion||selectedEvent!==id)return;
      byId('latest').innerHTML=snapshot(rows[0]);
    }catch(e){if(version===loadVersion&&detailVersion===eventVersion){byId('latest').innerHTML='<div class="empty">Không tải được lần kiểm kê này.</div>';status(e.message,true);}}
  }
  function paymentButton(row) {
    if(row.retail_managed)return "";
    if(!iotMode)return '';
    const payable=Number(row.payable)===1;
    if(row.status!=='applied'||!payable)return '';
    const pending=row.payment_state==='pending';
    return '<button type="button" class="history-pay" data-pay-event="'+esc(row.request_id)+'" '+(payingEvents.has(row.request_id)?'disabled ':'')+'title="'+(pending?'Đã tạo yêu cầu. Gửi lại vẫn dùng cùng ID để thiết bị chống lặp.':'Gửi yêu cầu thanh toán xuống thiết bị')+'">Thanh toán</button>';
  }
  async function payHistory(id,button) {
    if(publicPage||!iotMode||payingEvents.has(id))return;
    const cameraId=selected,version=loadVersion;
    payingEvents.add(id);button.disabled=true;
    let prepared=false,sent=false;
    try {
      const response=await fetch('/api/auth/google/status',{credentials:'same-origin',cache:'no-store'});
      const identity=await response.json();
      if(!response.ok||!identity.authenticated||!identity.user?.phone)throw Error('Vui lòng đăng nhập tài khoản đã xác minh số điện thoại để thanh toán.');
      const rows=await macro('warehouse-payment-prepare',{camera_id:cameraId,request_id:id,program:cfg.paymentCommand||'N25',phone:identity.user.phone});
      const payment=rows.find(row=>row.request_id===id&&row.command_id);
      if(!payment)throw Error('Không tạo được yêu cầu thanh toán. Hãy tải lại lịch sử.');
      prepared=true;
      await jsonRequest('/api/iot-cmd/'+encodeURIComponent(ioid)+'/'+encodeURIComponent(payment.command_id),{});
      sent=true;
      status('Đã gửi yêu cầu. Chờ thiết bị xác nhận thanh toán.');
    } catch(error) {
      status(prepared?'Chưa xác nhận được kết quả gửi lệnh. Kiểm tra thiết bị; gửi lại sẽ dùng cùng ID lịch sử.':error.message.includes('CHECK constraint')?'Dòng không đủ điều kiện thanh toán, đang được người khác xử lý hoặc mã sản phẩm chứa ký tự không hỗ trợ.':error.message,true);
    } finally {
      payingEvents.delete(id);if(button.isConnected)button.disabled=false;
      if(prepared&&version===loadVersion&&selected===cameraId){
        try {await Promise.all([loadHistory(offset,version,id),loadStock()]);}
        catch(_){status(sent?'Đã gửi yêu cầu nhưng chưa tải lại được lịch sử. Hãy nhấn tải lại.':'Chưa tải lại được lịch sử thanh toán.',true);}
      }
      if(refreshPending)queueDatabaseRefresh();
    }
  }
  async function deleteHistory(id) {
    if(publicPage||byId('history-delete-dialog'))return;
    const cameraId=selected;
    const dialog=document.createElement('dialog');dialog.id='history-delete-dialog';
    dialog.setAttribute('aria-labelledby','history-delete-title');
    dialog.innerHTML='<h2 id="history-delete-title">Xóa lần kiểm kê?</h2><p>Lần đếm này sẽ được loại khỏi lịch sử và tồn kho. Chênh lệch các lần sau sẽ được tính lại.</p><p class="error" role="alert"></p><div class="editor-actions"><button type="button" data-cancel>Hủy</button><button type="button" data-confirm disabled>Xóa</button></div>';
    root.appendChild(dialog);dialog.showModal();
    const confirm=dialog.querySelector('[data-confirm]'),cancel=dialog.querySelector('[data-cancel]'),errorNode=dialog.querySelector('[role=alert]');
    let saving=false;
    cancel.onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(saving)e.preventDefault();};
    dialog.onclose=()=>{dialog.remove();if(refreshPending)queueDatabaseRefresh();};
    try {
      const [context]=await macro('warehouse-history-delete-context',{camera_id:cameraId,request_id:id});
      if(!dialog.isConnected)return;
      if(!context)throw Error('Lần kiểm kê không còn tồn tại. Hãy tải lại lịch sử.');
      confirm.disabled=false;
      confirm.onclick=async()=>{
        if(saving)return;saving=true;confirm.disabled=true;cancel.disabled=true;errorNode.textContent='';
        let saved=false;
        try {
          const response=await fetch('/api/auth/google/status',{credentials:'same-origin',cache:'no-store'});
          const identity=await response.json();
          if(!response.ok||!identity.authenticated||!identity.user?.phone)throw Error('Vui lòng đăng nhập tài khoản đã xác minh số điện thoại để xóa.');
          await macro('warehouse-history-delete',{camera_id:cameraId,request_id:id,delete_version:context.delete_version,phone:identity.user.phone});
          saved=true;
          await refreshAfterHistoryWrite();
          dialog.close();status('Đã xóa lần kiểm kê.');
        } catch(error) {
          if(saved){dialog.close();status('Đã xóa. Không tải lại được dữ liệu; hãy nhấn tải lại.',true);}
          else if(dialog.isConnected)errorNode.textContent=/CHECK constraint|M213:/.test(error.message)?'Không thể xóa: dữ liệu đã thay đổi hoặc lần kiểm kê liên quan đến thanh toán. Hãy đóng và kiểm tra lại.':error.message;
        } finally {saving=false;confirm.disabled=false;cancel.disabled=false;}
      };
    } catch(error) {if(dialog.isConnected)errorNode.textContent=error.message;}
  }
  async function editHistory(id) {
    if(byId('history-edit-dialog'))return;
    const cameraId=selected;
    const dialog=document.createElement('dialog');dialog.id='history-edit-dialog';
    dialog.setAttribute('aria-labelledby','history-edit-title');
    dialog.innerHTML='<h2 id="history-edit-title">Sửa số lượng</h2><form><div id="history-edit-fields">Đang tải…</div><p id="history-edit-error" class="error" role="alert"></p><div class="editor-actions"><button type="button" data-cancel>Hủy</button><button type="submit" class="primary" disabled>Xác nhận</button></div></form>';
    root.appendChild(dialog);dialog.showModal();
    const form=dialog.querySelector('form'),submit=form.querySelector('[type=submit]'),cancel=form.querySelector('[data-cancel]');
    let saving=false,context;
    cancel.onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(saving)e.preventDefault();};
    dialog.onclose=()=>{dialog.remove();if(refreshPending)queueDatabaseRefresh();};
    try {
      [context]=await macro('warehouse-history-edit-context',{camera_id:cameraId,request_id:id});
      if(!dialog.isConnected)return;
      const items=itemsOf(context);
      if(!items.length)throw Error('Không thể xác định sản phẩm của lần kiểm kê này do cấu hình đã thay đổi.');
      byId('history-edit-fields').innerHTML=items.map((i,index)=>'<label>'+esc(i.name)+'<small class="muted">'+esc(i.sku)+'</small><input name="quantity-'+index+'" type="number" min="0" max="9007199254740991" step="1" required value="'+esc(i.quantity)+'"></label>').join('');
      submit.disabled=false;form.querySelector('input').focus();form.querySelector('input').select();
      form.onsubmit=async e=>{
        e.preventDefault();if(saving)return;
        saving=true;submit.disabled=true;cancel.disabled=true;byId('history-edit-error').textContent='';
        let saved=false;
        try {
          const corrected=items.map((item,index)=>({sku:item.sku,quantity:Number(form.elements['quantity-'+index].value)}));
          if(corrected.some(i=>!Number.isSafeInteger(i.quantity)||i.quantity<0))throw Error('Số lượng phải là số nguyên không âm.');
          const response=await fetch('/api/auth/google/status',{credentials:'same-origin',cache:'no-store'});
          const identity=await response.json();
          if(!response.ok||!identity.authenticated||!identity.user?.phone)throw Error('Vui lòng đăng nhập tài khoản đã xác minh số điện thoại để sửa.');
          await macro('warehouse-history-edit',{camera_id:cameraId,request_id:id,items:JSON.stringify(corrected),edit_version:context.edit_version,phone:identity.user.phone});
          saved=true;
          await refreshAfterHistoryWrite(id);
          dialog.close();
          status('Đã cập nhật số lượng.');
        } catch(error) {
          if(saved){dialog.close();status('Đã lưu số lượng. Không tải lại được dữ liệu; hãy nhấn tải lại.',true);}
          else if(dialog.isConnected)byId('history-edit-error').textContent=error.message.includes('CHECK constraint')?'Dữ liệu đã thay đổi, không hợp lệ hoặc liên quan đến dòng đang/đã thanh toán. Hãy đóng và mở lại để kiểm tra.':error.message;
        } finally {saving=false;submit.disabled=false;cancel.disabled=false;}
      };
    } catch(error) {if(dialog.isConnected)byId('history-edit-error').textContent=error.message;}
  }
  async function update() {
    if(leaving||!selected)return; byId('update').disabled=true;
    requestId=requestId||crypto.randomUUID(); status('Đang gửi yêu cầu…');
    try {
      const d=await jsonRequest('/api/iot-cmd/'+encodeURIComponent(ioid)+'/'+encodeURIComponent(pageMeta.publicApi.allowedCommands[0])+'?pageId='+encodeURIComponent(cfg.pageId),{camera_id:selected,request_id:requestId});
      leaving=true; root.innerHTML='<div class="notice" role="status">'+esc(d.message||'Đã nhận yêu cầu. Vui lòng quét lại QR sau để xem kết quả.')+'</div>';
      setTimeout(()=>{window.close();location.replace('/iot-page');},5000);
    }catch(e){status(e.message,true);byId('update').disabled=false;}
  }
  function cameraUrl(id) {const link=document.createElement('a');link.href='/iot-page/'+encodeURIComponent(ioid)+'/warehouse-'+encodeURIComponent(id);return link.href;}
  async function copyQr(id,button) {
    const url=cameraUrl(id);
    try {
      try {await navigator.clipboard.writeText(url);} catch (_) {
        const input=document.createElement('textarea');input.value=url;button.parentElement.appendChild(input);input.select();
        const copied=document.execCommand('copy');input.remove();if(!copied)throw Error('copy');
      }
      button.innerHTML='✓';button.title='Đã sao chép';button.setAttribute('aria-label','Đã sao chép');
    } catch (_) {button.title='Không thể sao chép';button.setAttribute('aria-label','Không thể sao chép');}
  }
  function closeCameraEditor() {
    const editor=byId('camera-editor');editor.hidden=true;editor.innerHTML='';
    document.querySelector('.history-scroll').hidden=false;
    document.querySelector('.history-tools').hidden=false;
    if(refreshPending)queueDatabaseRefresh();
  }
  function editCamera(camera) {
    if(camera&&camera.camera_id!==selected)select(camera.camera_id);
    const editor=byId('camera-editor');
    renderCameraTabs(camera?camera.camera_id:'__new__');
    editor.hidden=false;
    document.querySelector('.history-scroll').hidden=true;
    document.querySelector('.history-tools').hidden=true;
    const qr=camera?'<div class="camera-qr"><a id="camera-qr-link" href="'+esc(cameraUrl(camera.camera_id))+'" target="_blank" rel="noopener" aria-label="Mở trang nhân viên '+esc(camera.area_name)+'" title="Mở trang nhân viên">'+window.BiomassQr.svg(cameraUrl(camera.camera_id),160)+'</a><button type="button" id="camera-copy-qr" class="icon-button" aria-label="Sao chép link QR" title="Sao chép link QR">'+copyIcon+'</button></div>':'';
    editor.innerHTML='<form id="camera-form"><div class="panel-heading"><h2>'+(camera?'Cài đặt camera':'Thêm camera')+'</h2><div class="editor-actions"><a id="camera-config" class="button" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">Config ↗</a><button type="button" id="cancel-camera" class="icon-button" aria-label="Đóng">×</button></div></div><div class="camera-overview'+(camera?' has-qr':'')+'"><div class="fields"><label class="camera-field"><span>Khu vực</span><input name="area_name" required maxlength="120" value="'+esc(camera?.area_name||'')+'"></label><label class="camera-field"><span>API key</span><input name="api_key" type="password" autocomplete="new-password" maxlength="512" '+(camera?'placeholder="Để trống để giữ nguyên"':'required')+'></label></div>'+qr+'</div><div id="camera-error" role="alert"></div><div class="camera-footer"><label class="check"><input name="enabled" type="checkbox" '+(camera?.enabled===0?'':'checked')+'>Hoạt động</label><button class="primary" type="submit">Lưu camera</button></div></form>';

    if(camera){
      byId('camera-copy-qr').onclick=e=>copyQr(camera.camera_id,e.currentTarget);
    }
    byId('cancel-camera').onclick=()=>{closeCameraEditor();renderCameraTabs(selected);};
    const scheduleReady=cfg.cameraSchedules ? import(assetRoot+'camera-schedules-ui.js?v=2').then(module=>module.mount(byId('camera-form'),camera,cfg,macro)) : Promise.resolve(null);
    scheduleReady.catch(error=>{if(editor.contains(byId('camera-form')))byId('camera-error').textContent=error.message;});
    byId('camera-form').onsubmit=async e=>{
      e.preventDefault();const form=e.target;const submit=form.querySelector('[type=submit]');submit.disabled=true;
      try {
        const scheduleEditor=await scheduleReady;
        const cameraId=camera?.camera_id||crypto.randomUUID();
        await macro('warehouse-camera-save',{camera_id:cameraId,area_name:form.elements.area_name.value.trim(),api_key:form.elements.api_key.value.trim(),enabled:form.elements.enabled.checked?1:0,...(iotMode?{io_command:cfg.ioCommand||'N20'}: {})});
        camera={...(camera||{}),camera_id:cameraId};
        if(scheduleEditor)try{await scheduleEditor.save(cameraId,form.elements.enabled.checked);}catch(error){throw new Error('Đã lưu camera; chưa lưu được lịch: '+error.message);}
        selected=cameraId;closeCameraEditor();await load();
      } catch(err) {form.querySelector('#camera-error').textContent=err.message;} finally {submit.disabled=false;}
    };
    const keyInput=editor.querySelector('[name=api_key]');
    const configLink=byId('camera-config');
    const form=byId('camera-form');let savedKey='';
    const updateConfigLink=()=>{const key=keyInput.value.trim()||savedKey;configLink.setAttribute('aria-disabled',String(!key));if(key)configLink.href='https://vision.ioeasy.com/config?apikey='+encodeURIComponent(key);else configLink.removeAttribute('href');};
    keyInput.addEventListener('input',updateConfigLink);updateConfigLink();
    import(assetRoot+'camera-events-ui.js?v=3').then(module=>module.mount(form,camera,cfg,macro,settings=>{
      if(byId('camera-form')!==form)return;
      savedKey=new URL(settings.config_url).searchParams.get('apikey')||'';updateConfigLink();
    })).catch(()=>{if(byId('camera-form')===form)byId('camera-error').textContent='Không tải được cài đặt sự kiện.';});
    editor.scrollTop=0;
  }
  if(publicPage) window.addEventListener('pageshow',e=>{if(e.persisted)location.replace('/iot-page');});
  renderShell();
  if(!publicPage){
    connectDatabaseStream();
    window.addEventListener('pagehide',disconnectDatabaseStream);
    window.addEventListener('pageshow',event=>{if(event.persisted)connectDatabaseStream();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden&&refreshPending)queueDatabaseRefresh();});
    new ResizeObserver(revealCameraTab).observe(byId('tabs'));
    try {var savedTheme=window.localStorage.getItem('sample-dashboard-theme');if(savedTheme)document.documentElement.setAttribute('data-theme',savedTheme);}catch{}
    setTheme(document.documentElement.getAttribute('data-theme') || 'neumorphism');
  }
  load().catch(e=>status(e.message,true));
})();
