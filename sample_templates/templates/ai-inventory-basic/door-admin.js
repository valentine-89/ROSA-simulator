export async function open({macro,cfg,cameraId}) {
  const existing=document.getElementById('warehouse-door-dialog');if(existing){existing.focus();return;}
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const dialog=document.createElement('dialog');dialog.id='warehouse-door-dialog';dialog.setAttribute('aria-labelledby','warehouse-door-title');
  dialog.innerHTML=`<style>
    #warehouse-door-dialog{box-sizing:border-box;width:min(850px,95vw);max-height:90dvh;padding:18px}
    #warehouse-door-dialog *{box-sizing:border-box}#warehouse-door-dialog header{display:flex;align-items:center;justify-content:space-between;gap:12px}
    #warehouse-door-dialog label{gap:4px}#warehouse-door-dialog select,#warehouse-door-dialog input{font:inherit;max-width:100%;padding:8px;border:1px solid #85948c66;border-radius:7px;background:transparent;color:inherit}
    #warehouse-door-dialog .door-fields{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}
    #warehouse-door-dialog .door-prices{max-height:190px;overflow:auto}#warehouse-door-dialog table{table-layout:fixed}#warehouse-door-dialog th:first-child{width:44%}
    #warehouse-door-dialog td{overflow-wrap:anywhere}#warehouse-door-dialog td input{width:100%}
    #warehouse-door-dialog .door-links{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}
    #warehouse-door-dialog .door-link{border:1px solid #85948c55;border-radius:10px;padding:12px;text-align:center;min-width:0}
    #warehouse-door-dialog .door-link svg{display:block;margin:8px auto;max-width:100%;height:auto}#warehouse-door-dialog .door-link input{width:100%;font-size:11px}
    #warehouse-door-dialog .door-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:14px}#warehouse-door-dialog [data-message]:empty{display:none}
    #warehouse-door-dialog .door-confirm{margin-top:12px}#warehouse-door-dialog .door-confirm input{width:auto}
    @media(max-width:520px){#warehouse-door-dialog{padding:12px}.door-fields{grid-template-columns:1fr!important}#warehouse-door-dialog th,#warehouse-door-dialog td{padding:6px 3px;font-size:12px}#warehouse-door-dialog .door-links{gap:6px}#warehouse-door-dialog .door-link{padding:8px}#warehouse-door-dialog .door-link button{padding:7px}}
  </style><header><h2 id="warehouse-door-title">Cửa kho</h2><button type="button" data-close aria-label="Đóng">×</button></header>
  <form><div class="door-fields"><label>Camera<select name="camera_id" required></select></label><label>Số dư tối thiểu<input name="min_balance" type="number" min="1" max="1000000000000" step="1" required></label></div>
  <label class="check"><input name="enabled" type="checkbox">Cho phép mở kho</label>
  <div class="door-prices"><table><thead><tr><th>Sản phẩm</th><th>Giá bán</th><th data-restock-header>Giá nhập</th></tr></thead><tbody data-prices></tbody></table></div>
  <label class="check door-confirm" hidden><input name="hardware_checked" type="checkbox">Đã kiểm tra khóa cửa, cảm biến và camera</label>
  <div data-summary role="status"></div><div class="door-links" data-links></div>
  <div data-message role="alert"></div><div class="door-actions"><button type="button" data-refresh>Tải lại</button><button type="submit" class="primary" disabled>Lưu</button></div></form>`;
  document.body.appendChild(dialog);dialog.showModal();
  const form=dialog.querySelector('form'),message=dialog.querySelector('[data-message]'),select=form.elements.camera_id,submit=form.querySelector('[type=submit]');
  const ioid=cfg.databaseSessionId.split('@')[0];let rows=[],products=[],busy=false,capable=false,backendFactory=null,loaded=false;
  const current=()=>rows.find(c=>c.camera_id===select.value);
  async function request(url,body){const r=await fetch(url,{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok||d.ok===false)throw Error(d.message||d.error||'Không xử lý được yêu cầu.');return d;}
  function controls(){const c=current();submit.disabled=busy||!loaded||!c||Boolean(c.active_sessions);select.disabled=busy;dialog.querySelector('[data-close]').disabled=busy;dialog.querySelector('[data-refresh]').disabled=busy;form.elements.enabled.disabled=busy||!capable||!c?.camera_enabled||Boolean(c?.active_sessions);dialog.querySelector('.door-confirm').hidden=!form.elements.enabled.checked||Boolean(c?.enabled);}
  function render(){
    const c=current();dialog.querySelector('[data-links]').replaceChildren();dialog.querySelector('[data-prices]').replaceChildren();message.textContent='';if(!c){loaded=false;message.textContent='Chưa có camera. Thêm camera trước khi cài cửa kho.';controls();return;}
    form.elements.enabled.checked=Boolean(c.enabled);form.elements.min_balance.value=c.min_balance;form.elements.hardware_checked.checked=false;
    const prices=JSON.parse(c.prices||'[]'),restock=prices.some(p=>Object.hasOwn(p,'restock_unit_price'));
    dialog.querySelector('[data-restock-header]').hidden=!restock;
    for(const p of prices){const row=document.createElement('tr');row.dataset.sku=p.sku;const name=products.find(x=>x.sku===p.sku)?.name||p.sku;row.innerHTML='<td>'+esc(name)+'<small style="display:block;opacity:.65">'+esc(p.sku)+'</small></td><td><input data-price="unit_price" aria-label="Giá bán '+esc(p.sku)+'" type="number" min="0" max="1000000000" step="1" required value="'+esc(p.unit_price)+'"></td><td '+(restock?'':'hidden')+'><input data-price="restock_unit_price" aria-label="Giá nhập '+esc(p.sku)+'" type="number" min="0" max="1000000000" step="1" value="'+esc(p.restock_unit_price)+'"></td>';dialog.querySelector('[data-prices]').appendChild(row);}
    if(!prices.length){for(const p of products.filter(p=>p.enabled!==0)){const row=document.createElement('tr');row.dataset.sku=p.sku;row.innerHTML='<td>'+esc(p.name)+'<small style="display:block;opacity:.65">'+esc(p.sku)+'</small></td><td><input data-price="unit_price" aria-label="Giá bán '+esc(p.sku)+'" type="number" min="0" max="1000000000" step="1" required value="0"></td><td hidden></td>';dialog.querySelector('[data-prices]').appendChild(row);}}
    dialog.querySelector('[data-summary]').textContent=c.active_sessions?'Có phiên đang xử lý. Hoàn tất hoặc đối soát phiên trước khi sửa.':(c.enabled?'Đang bật':'Đang tắt')+(c.unlock_command?' · Lệnh mở: '+c.unlock_command:'');
    for(const [action,label,page] of [['open','Mở cửa',c.open_page_id],['close','Đã đóng cửa · đếm',c.close_page_id]]){
      // srcdoc dashboards have location.origin === "null". Native links resolve
      // against the document's inherited base URL, as the camera QR links do.
      const link=document.createElement('a');if(page)link.href='/iot-page/'+encodeURIComponent(ioid)+'/'+encodeURIComponent(page);
      const card=document.createElement('div');card.className='door-link';const url=page?link.href:'';
      card.innerHTML='<strong>'+label+'</strong>'+(url&&window.BiomassQr?window.BiomassQr.svg(url,132):'')+'<input aria-label="Link '+label+'" readonly value="'+esc(url)+'"><button type="button" data-copy '+(url?'':'disabled')+'>Sao chép</button> '+(c.enabled&&url?'<a target="_blank" rel="noopener" href="'+esc(url)+'">Mở trang</a>':'<span>Đang tắt</span>');
      card.querySelector('[data-copy]').onclick=async()=>{try{await navigator.clipboard.writeText(url);message.textContent='Đã sao chép link.';}catch{card.querySelector('input').select();message.textContent='Chọn và sao chép link.';}};dialog.querySelector('[data-links]').appendChild(card);
    }
    if(!capable)message.textContent='Máy chủ cần cập nhật trước khi bật cửa kho.';
    controls();
  }
  async function load(){loaded=false;controls();message.textContent='Đang tải…';const selected=select.value||cameraId;try{
    const [settings,catalog,health]=await Promise.all([macro('warehouse-door-settings'),macro('warehouse-products-admin'),request('/api/backends/health')]);
    if(!dialog.isConnected)return;rows=settings.filter(x=>x.camera_id);products=JSON.parse(catalog[0]?.products||'[]');capable=health.capabilities?.backendOnlyPageCommands===true;
    select.replaceChildren(...rows.map(c=>new Option(c.area_name,c.camera_id)));if(rows.some(c=>c.camera_id===selected))select.value=selected;loaded=true;render();
  }catch(e){message.textContent=e.message+' Cấu hình cửa kho chưa sẵn sàng.';controls();}}
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  select.onchange=render;form.elements.enabled.onchange=controls;dialog.querySelector('[data-refresh]').onclick=load;
  form.onsubmit=async e=>{
    e.preventDefault();const c=current();if(busy||!loaded||!c||c.active_sessions)return;
    const enable=form.elements.enabled.checked;if(enable&&!capable){message.textContent='Máy chủ chưa hỗ trợ bật cửa kho.';return;}
    if(enable&&!c.enabled&&!form.elements.hardware_checked.checked){message.textContent='Xác nhận đã kiểm tra thiết bị trước khi bật.';return;}
    const priorPrices=JSON.parse(c.prices||'[]');const prices=[...dialog.querySelectorAll('[data-prices] tr')].map(row=>{const p={...priorPrices.find(p=>p.sku===row.dataset.sku),sku:row.dataset.sku,unit_price:Number(row.querySelector('[data-price=unit_price]').value)};const restock=row.querySelector('[data-price=restock_unit_price]');if(restock&&!restock.closest('td').hidden)p.restock_unit_price=restock.value===''?null:Number(restock.value);return p;});
    if(!prices.length){message.textContent='Cần ít nhất một sản phẩm.';return;}
    const params={camera_id:c.camera_id,expected_revision:c.revision,enabled:enable?1:0,min_balance:Number(form.elements.min_balance.value),prices:JSON.stringify(prices)};
    if(new TextEncoder().encode(JSON.stringify({macro:'warehouse-door-configure',...params})).length>4096){message.textContent='Danh sách giá vượt giới hạn lưu.';return;}
    busy=true;controls();message.textContent='Đang lưu…';form.querySelectorAll('input').forEach(el=>el.disabled=true);
    try{
      // The first save creates fixed page/command IDs, always disabled.
      if(!c.backend_name){await macro('warehouse-door-configure',{...params,enabled:0});const next=(await macro('warehouse-door-settings')).find(x=>x.camera_id===c.camera_id);if(!next)throw Error('Không đọc được cấu hình vừa lưu.');Object.assign(c,next);params.expected_revision=c.revision;}
      if(enable){
        if(!backendFactory){const mod=await import('../retail-chain/door-backend.js?v=2026.10.07.1');backendFactory=mod.definition;}
        await request('/api/backends',{action:'connect',ioid,sessionId:cfg.databaseSessionId});
        const definition=backendFactory(c.camera_id,c.backend_name,c),inventory=await request('/api/backends?ioid='+encodeURIComponent(ioid));
        const existing=(inventory.backends||[]).find(b=>b.name===c.backend_name);
        if(existing&&['source','inputSchema','outputSchema','permissions'].some(k=>JSON.stringify(existing[k])!==JSON.stringify(definition[k])))throw Error('Backend đã tùy chỉnh. Cần kiểm tra phiên bản trước khi bật.');
        if(!existing)await request('/api/backends',{action:'save',ioid,definition});
        await request('/api/backends',{action:'configure',ioid,name:c.backend_name,config:{...existing?.config,syncId:cfg.syncId,enabled:true}});
        await request('/api/backends',{action:'publish',ioid,name:c.backend_name});
      }
      await macro('warehouse-door-configure',params);await load();message.textContent='Đã lưu.';
    }catch(e){await load();message.textContent='Chưa lưu: '+e.message;}
    finally{busy=false;form.querySelectorAll('input').forEach(el=>el.disabled=false);controls();}
  };
  await load();
}
