(function () {
  'use strict';
  var config = {}, context = {}, servers = [], busy = false, ready = false;
  var fields = ['cpu_warn', 'cpu_danger', 'ram_warn', 'ram_danger', 'disk_warn', 'disk_danger'];
  var labels = ['CPU cảnh báo', 'CPU nguy hiểm', 'RAM cảnh báo', 'RAM nguy hiểm', 'Disk cảnh báo', 'Disk nguy hiểm'];
  function el(id) { return document.getElementById(id); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function(c) { return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]; }); }
  function message(text) { el('status').textContent = text; }
  async function call(body) {
    busy = true;
    try {
      var url = '/api/account/servers';
      var opts = { cache: 'no-store' };
      if (body) { opts.method = 'POST'; opts.headers = {'Content-Type':'application/json'}; opts.body = JSON.stringify(Object.assign({}, body, {email:config.accountEmail,syncId:config.syncId})); }
      else url += '?email=' + encodeURIComponent(config.accountEmail) + '&syncId=' + encodeURIComponent(config.syncId);
      var response = await fetch(url, opts), data = await response.json();
      if (!response.ok) { var error = new Error(data.error || 'Không thể cập nhật server.'); error.status=response.status; throw error; }
      servers = data.servers;
      render(); message(''); ready=true; el('retry-actions').hidden=true;
    } catch (error) { showError(error); throw error; }
    finally { busy = false; }
  }
  function showError(error) {
    ready=false;
    message(error.message);
    el('retry-actions').hidden=false;
    if (!servers.length) el('servers').textContent='Chưa tải được danh sách. Kiểm tra email và SyncID hiện tại của tài khoản rồi tải lại.';
    window.DashboardSetupBridge.resize();
  }
  async function loadServers() {
    ready=false;
    try {
      if (!config.accountEmail || !config.syncId || String(config.syncId).includes('<<')) throw new Error('Cần email và SyncID hiện tại để quản lý server.');
      await call();
    } catch(error){showError(error);}
  }
  el('retry-load').onclick=loadServers;
  function render() {
    el('servers').innerHTML = servers.map(function(s) {
      return '<article data-id="'+s.id+'"><h2>'+esc(s.code)+'</h2><label>Tên <input data-field="name" value="'+esc(s.name)+'"></label><label>Địa chỉ (tùy chọn) <input data-field="address" value="'+esc(s.address)+'"></label><label><input type="checkbox" data-field="enabled" '+(Number(s.enabled)?'checked':'')+'> Hiển thị</label><div>'+fields.map(function(f,i){return '<label>'+labels[i]+' % <input type="number" min="0" max="100" data-field="'+f+'" value="'+Number(s[f])+'"></label>';}).join('')+'</div><button data-action="save">Lưu thay đổi</button><button data-action="config">Tải cấu hình agent</button><button data-action="remove">Xóa server</button><div data-confirm hidden><p>Xóa server khỏi danh sách? Mã này sẽ không được cấp lại.</p><button data-action="confirm-remove">Xác nhận xóa</button><button data-action="cancel-remove">Hủy</button></div></article>';
    }).join('') || 'Chưa có server. Nhập tên bên trên để thêm.';
    window.DashboardSetupBridge.resize();
  }
  el('add').onsubmit = async function(e) { e.preventDefault(); if(busy)return; if(!ready){message('Cần email và SyncID hợp lệ để thêm server.');return;} var f=new FormData(e.target); try{await call({action:'add',name:f.get('name'),address:f.get('address')}); e.target.reset();}catch(_){} };
  el('servers').onclick = async function(e) {
    var button=e.target.closest('[data-action]'); if(!button || busy)return;
    var article=button.closest('article'), server=servers.find(function(s){return s.id===Number(article.dataset.id);});
    if(button.dataset.action==='config') {
      var blob=new Blob([JSON.stringify({endpoint:window.location.origin,email:config.accountEmail,syncId:config.syncId,prefix:server.code,intervalSeconds:5},null,2)],{type:'application/json'});
      var a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='rosa-server-'+server.code+'.json';a.click();setTimeout(function(){URL.revokeObjectURL(a.href);},1000);return;
    }
    if(button.dataset.action==='remove' || button.dataset.action==='cancel-remove') { article.querySelector('[data-confirm]').hidden=button.dataset.action!=='remove';window.DashboardSetupBridge.resize();return; }
    if(button.dataset.action==='confirm-remove') {try{await call({action:'remove',id:server.id});}catch(_){}return;}
    var body=Object.assign({},server,{action:'update'});
    article.querySelectorAll('[data-field]').forEach(function(input){body[input.dataset.field]=input.type==='checkbox'?input.checked:input.value;});
    try{await call(body);}catch(_){}
  };
  window.DashboardSetupBridge.start({
    onInit: function(payload) {
      context=payload.context||{};config=Object.assign({},payload.config||{});
      if (!config.accountEmail || String(config.accountEmail).includes('<<')) {
        config.accountEmail=context.sessionId; config.syncId=context.syncId;
      }
      if (!config.syncId && config.accountEmail===context.sessionId) config.syncId=context.syncId;
      config.sourceKind='account';
      config.servers=[]; config.locale=context.locale||config.locale||'vi';
      el('owner').textContent=config.accountEmail;el('title').value=config.title||'Giám sát server';
      loadServers();
    },
    onCollect: function() {if(busy)throw new Error('Chờ lưu server xong.');if(!ready)throw new Error('Cần email và SyncID hợp lệ để lưu cài đặt server.');config.title=el('title').value.trim()||'Giám sát server';return config;}
  });
})();
