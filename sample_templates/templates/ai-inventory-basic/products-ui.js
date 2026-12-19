export async function open({macro,refresh}) {
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const existing=document.getElementById('warehouse-products-dialog');if(existing){existing.focus();return;}
  const dialog=document.createElement('dialog');dialog.id='warehouse-products-dialog';dialog.setAttribute('aria-labelledby','products-title');
  dialog.innerHTML='<form id="warehouse-products-form"><div class="panel-heading"><h2 id="products-title">Danh sách sản phẩm</h2><button type="button" data-close aria-label="Đóng">×</button></div><div id="product-rows"></div><div class="products-footer"><button type="button" data-add>+ Sản phẩm</button><button type="submit" class="primary" disabled>Lưu</button></div><div class="error" role="alert"></div></form>';
  document.body.appendChild(dialog);dialog.showModal();let revision=0,busy=false,loaded=false;
  const form=dialog.querySelector('form'),rows=dialog.querySelector('#product-rows'),error=dialog.querySelector('[role=alert]'),submit=dialog.querySelector('[type=submit]');
  form.addEventListener('input',()=>{error.textContent='';});
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  function add(product={},saved=false){
    const row=document.createElement('div');row.className='catalog-product';
    row.innerHTML='<label class="catalog-field"><span>Mã sản phẩm</span><input data-product="sku" aria-label="Mã sản phẩm" required maxlength="96" pattern="[A-Za-z0-9._-]+" '+(saved?'readonly':'')+' value="'+esc(product.sku)+'"></label><label class="catalog-field"><span>Tên sản phẩm</span><input data-product="name" aria-label="Tên sản phẩm" required maxlength="160" value="'+esc(product.name)+'"></label><label class="check"><input data-product="enabled" type="checkbox" '+(product.enabled===0?'':'checked')+'>Dùng</label><button type="button" data-remove aria-label="Xóa sản phẩm">×</button>';
    row.querySelector('[data-remove]').onclick=()=>row.remove();rows.appendChild(row);return row;
  }
  dialog.querySelector('[data-add]').onclick=()=>{if(rows.children.length>=500){error.textContent='Tối đa 500 sản phẩm.';return;}add().querySelector('input').focus();};
  try{const result=await macro('warehouse-products-admin');if(!dialog.isConnected)return;revision=Number(result[0]?.revision||0);const products=JSON.parse(result[0]?.products||'[]');products.forEach(p=>add(p,true));if(!products.length)add();loaded=true;submit.disabled=false;}
  catch(e){error.textContent=e.message;}
  form.onsubmit=async e=>{
    e.preventDefault();if(busy||!loaded)return;error.textContent='';
    const products=[...rows.children].map(row=>({sku:row.querySelector('[data-product=sku]').value.trim(),name:row.querySelector('[data-product=name]').value.trim(),enabled:row.querySelector('[data-product=enabled]').checked?1:0}));
    if(new Set(products.map(p=>p.sku)).size!==products.length){error.textContent='Mã sản phẩm bị trùng.';return;}
    if(products.some(p=>!p.sku||!p.name)){error.textContent='Điền mã và tên sản phẩm.';return;}
    const params={expected_revision:revision,products:JSON.stringify(products)};
    // Respect the existing ROSA macro endpoint's 4 KiB request limit without core changes.
    if(new TextEncoder().encode(JSON.stringify({macro:'warehouse-products-save',...params})).byteLength>4096){error.textContent='Danh sách quá dài. Rút gọn mã hoặc tên sản phẩm.';return;}
    busy=true;form.querySelectorAll('button,input').forEach(el=>el.disabled=true);
    try{await macro('warehouse-products-save',params);dialog.close();await refresh();}
    catch(e){error.textContent='Không lưu được. Tải lại nếu danh sách đã đổi; sản phẩm có lịch sử chỉ được ngừng dùng.';}
    finally{busy=false;form.querySelectorAll('button,input').forEach(el=>el.disabled=false);}
  };
}
