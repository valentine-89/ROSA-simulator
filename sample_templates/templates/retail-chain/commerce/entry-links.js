(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.RetailCommerceEntry=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const missing=(message,name)=>String(message||'').trim()===`Macro "${name}" not found.`;
 async function entries({account,postMacro,sessionId,syncId,fetcher=globalThis.fetch.bind(globalThis)}){
  const bindings=account?await postMacro({macro:'retail-warehouse-bindings'}):[{session_id:sessionId,sync_id:syncId}];
  const links=[];
  for(const binding of bindings){
   const ioid=String(binding.session_id||'').split('@')[0];if(!/^IO[A-Za-z0-9]+$/.test(ioid))throw Error('Ngữ cảnh kho không hợp lệ.');
   const r=await fetcher('/api/'+encodeURIComponent(binding.session_id)+'/'+encodeURIComponent(binding.sync_id)+'/data',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({macro:'rc3-admin-stores'})});
   const d=await r.json();if(!r.ok){if(missing(d.error||d.message,'rc3-admin-stores'))continue;throw Error(d.error||d.message||'Không thể tải cửa hàng.');}
   for(const store of Array.isArray(d)?d:d.rows||[]){if(!/^[A-Za-z0-9_-]{1,32}$/.test(store.store_id||''))continue;
    if(!/^\/shared\/embed\/[A-Za-z0-9_-]{16,128}$/.test(store.owner_dashboard_url||''))throw Error('Dashboard quản lý cửa hàng chưa được share.');
    links.push({name:store.name,storeId:store.store_id,owner:store.owner_dashboard_url,staff:'/iot-page/'+ioid+'/rc3-staff-'+store.store_id});
   }
  }
  return links;
 }
 return {entries,missing};
});
