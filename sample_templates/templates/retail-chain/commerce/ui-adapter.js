(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RcUi = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const assets = '/sample_dashboards/retail-chain/commerce/';
  const dateVN=value=>new Date(Number(value)).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'});
  function linkedOrder(hash=globalThis.location?.hash||'') {
    const id=new URLSearchParams(hash.replace(/^#/, '')).get('order');
    return /^[a-f0-9]{32}$/.test(id||'')?id:null;
  }
  async function orderDestination(context,fetcher=globalThis.fetch.bind(globalThis)) {
    const {ioid,store,page,order}=context;
    if(!/^IO[A-Za-z0-9]+$/.test(ioid||'')||! /^[A-Za-z0-9_-]{1,32}$/.test(store||'')||! /^[a-f0-9]{32}$/.test(page||'')||! /^[a-f0-9]{32}$/.test(order||''))throw error('Liên kết đơn không hợp lệ.');
    const r=await fetcher('/api/iot-page-macro/'+ioid+'/rc3-staff-'+store,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({macro:'rc3-employee-store',params:{}})});
    const data=await r.json();if(!r.ok)throw error('Kiểm tra đăng nhập ROSA và quyền cửa hàng, rồi thử mở lại liên kết.');
    const employee=(data.rows||[]).find(row=>row.store_id===store&&['owner','staff'].includes(row.role));
    if(employee?.role==='owner') {
      if(!/^\/shared\/embed\/[A-Za-z0-9_-]{16,128}$/.test(employee.owner_dashboard_url||''))throw error('Dashboard quản lý cửa hàng chưa được share.');
      return employee.owner_dashboard_url+'#store='+encodeURIComponent(store)+'&order='+order;
    }
    return '/iot-page/'+ioid+'/'+(employee?'rc3-'+employee.role+'-'+store:'rc3-shop-'+page)+'#order='+order;
  }
  const reads = {
    owner:['rc3-owner-store','rc3-owner-products','rc3-owner-pages','rc3-owner-orders','rc3-owner-employee-prices','rc3-owner-members','rc3-employee-store','rc3-account-wallet','rc3-account-transactions'],
    staff:['rc3-employee-store','rc3-staff-orders','rc3-account-wallet','rc3-account-transactions'],
    shop:['rc3-shop-page','rc3-shop-account','rc3-shop-products','rc3-shop-history','rc3-account-wallet','rc3-account-transactions']
  };
  const writes = {
    owner:['rc3-owner-save-product','rc3-owner-save-page','rc3-owner-order-action','rc3-owner-save-employee-price','rc3-owner-save-member','rc3-employee-collect'],
    staff:['rc3-staff-order-action','rc3-employee-collect'],
    shop:['rc3-shop-create-order','rc3-shop-cancel-order']
  };
  const error = message => new Error(message);
  // Empty SELECTs can be represented by the macro runner's acknowledgement row.
  // A missing write response is still unconfirmed, never evidence of a successful save.
  function responseRows(value, required=false) {
    if (value==null&&!required) return [];
    if (!Array.isArray(value)) throw error('Chưa nhận được dữ liệu hợp lệ. Vui lòng tải lại.');
    const rows=value.filter(row=>row!=null&&typeof row==='object'&&!Array.isArray(row)&&Object.keys(row).length>0&&!(Object.keys(row).length===1&&row.c1==='ok'));
    if(required&&!rows.length)throw error('Chưa xác nhận kết quả lưu. Thử lại đúng thao tác đã gửi.');
    return rows;
  }
  function jsonValue(value, array) {
    if(value==null||typeof value==='string'&&!value.trim())return array?[]:{};
    let parsed;try{parsed=typeof value==='string'?JSON.parse(value):value;}catch{throw error('Không đọc được dữ liệu. Vui lòng tải lại.');}
    if(parsed==null)return array?[]:{};
    if(array?!Array.isArray(parsed):typeof parsed!=='object'||Array.isArray(parsed))throw error('Dữ liệu không đúng định dạng. Vui lòng tải lại.');
    return parsed;
  }
  const jsonArray=value=>jsonValue(value,true),jsonObject=value=>jsonValue(value,false);
  function sharedContext(context) { return !!context && /^[A-Za-z0-9_-]{16,128}$/.test(context.shareToken||'') && /^[A-Za-z0-9_-]{1,32}$/.test(context.storeId||''); }
  function validOwnerContext(context) { return !!context && /^IO[A-Za-z0-9]+$/.test(context.ioid||'') && (sharedContext(context) || /^rc3-owner-[A-Za-z0-9_-]+$/.test(context.pageId||'')); }
  function macroRequest(context,macro,params={}) {
    cleanParams(params);
    const shared=sharedContext(context),url=shared?'/api/shared-dashboard/'+encodeURIComponent(context.shareToken)+'/retail':'/api/iot-page-macro/'+encodeURIComponent(context.ioid)+'/'+encodeURIComponent(context.pageId);
    return [url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(shared?{macro,params,storeId:context.storeId}:{macro,params})}];
  }
  function cleanParams(params) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw error('Tham số không hợp lệ.');
    for (const name of Object.keys(params)) if (/^(?:phone|email|username|sync_id|session_id|ioid|pageId|ctx_.*)$/.test(name)) throw error('Định danh phải do ROSA xác minh.');
    return params;
  }
  function safeImage(value) {
    const text=String(value||'');
    if (/^\/(?!\/)[^\s<>"']*$/.test(text) || /^https:\/\/[^\s<>"']+$/.test(text)) return text;
    return '';
  }
  const imageKinds=['milk','tea','snack','coffee','bread','water','tissue'];
  function pictureKey(row) {
    const text=String(row.sku||row.name||'').toLowerCase();
    const bySku=imageKinds.find(kind=>text.startsWith(kind+'-') || text===kind);if(bySku)return bySku;
    const name=String(row.name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase();
    return /^sua(?!.*chua)\b/.test(name)?'milk':/^tra\b/.test(name)?'tea':/^ca phe\b/.test(name)?'coffee':/^snack\b/.test(name)?'snack':/^banh mi\b/.test(name)?'bread':/^nuoc\b/.test(name)?'water':/^khan giay\b/.test(name)?'tissue':'';
  }
  function presetUrl(key,role='shop') { return imageKinds.includes(key)?assets+'illustrations/'+key+'-'+(role==='owner'?'owner':'shop')+'.svg':''; }
  function picture(row,role='shop') {
    const supplied=safeImage(row.image_url);
    return supplied && supplied!==assets+'product.svg'?supplied:presetUrl(pictureKey(row),role)||supplied;
  }
  function localDate(value) {
    if (value==null||value==='') return '';
    const d=new Date(Number(value));
    return Number.isFinite(d.getTime())?new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16):'';
  }
  function product(row,role='shop') {
    return {
      id:row.product_id,storeId:row.store_id,revision:row.revision||0,sku:row.sku||'',name:row.name,unit:row.unit||'',category:row.category||'',
      price:row.price,basePrice:row.price,promoPrice:row.order_price!=null&&row.order_price<row.price?row.order_price:null,
      quotedPrice:row.order_price,trackStock:row.track_stock===1,stock:row.track_stock===1?row.stock:null,enabled:row.enabled!==0,
      orderable:role==='owner'||row.orderable===1,image:picture(row,role),imageUrl:safeImage(row.image_url),imageKey:pictureKey(row),
      promo:row.promo_price==null?null:{price:row.promo_price,start:localDate(row.promo_start),end:localDate(row.promo_end)},raw:row
    };
  }
  function page(row) { return {id:row.page_id,storeId:row.store_id,revision:row.revision,title:row.name,description:'',type:'ordering',location:{type:row.source_kind,label:row.source_label},allProducts:row.scope_all===1,productIds:jsonArray(row.product_ids),enabled:row.enabled===1,raw:row}; }
  function order(row) {
    const items=jsonArray(row.items_json).map(i=>({id:i.product_id,name:i.name,sku:i.sku,unit:i.unit||'',image:picture(i,'shop'),qty:i.quantity,unitPrice:i.order_price,employeePrice:i.employee_price,raw:i}));
    return {id:row.order_id,code:'#'+row.order_id.slice(-8).toUpperCase(),storeId:row.store_id,pageId:row.page_id,sourceTitle:row.source_page_name,location:{type:row.source_kind,label:row.source_label},customer:row.customer_name,phone:row.customer_phone,created:dateVN(row.created_at),date:dateVN(row.created_at),status:row.status,label:row.status==='cancelled'?'Đã hủy':row.status==='confirmed'?'Đã tiếp nhận':'Chờ tiếp nhận',fulfillment:row.fulfillment,payment:row.payment_status==='paid'?'confirmed':'pending',note:row.note||'',items,total:row.total,employeeTotal:row.employee_total,employeePhone:row.employee_phone||row.collected_by_phone||'',revision:row.revision,raw:row};
  }
  function validCart(cart,products) {
    return cart.size>0&&Array.from(cart).every(([id,quantity])=>{const p=products.find(p=>p.id===id);return p&&p.orderable&&Number.isInteger(quantity)&&quantity>0&&quantity<=99&&(!p.trackStock||quantity<=p.stock);});
  }
  function orderItems(cart,products) {
    if(!validCart(cart,products))throw error('Giá hoặc số lượng đã thay đổi. Vui lòng kiểm tra lại.');
    return Array.from(cart,([id,quantity])=>({product_id:id,quantity,quoted_price:products.find(p=>p.id===id).quotedPrice})).sort((a,b)=>a.product_id.localeCompare(b.product_id));
  }
  class Client {
    constructor(role, context, options={}) {
      if (!reads[role] || !context || !/^IO[A-Za-z0-9]+$/.test(context.ioid||'') || !(role==='owner'&&sharedContext(context))&&!/^rc3-(owner|staff|shop)-[A-Za-z0-9_-]+$/.test(context.pageId||'')) throw error('Thiếu ngữ cảnh trang ROSA.');
      this.role=role;this.context={...context};this.fetch=options.fetch||globalThis.fetch.bind(globalThis);this.storage=options.storage||globalThis.sessionStorage;this.uuid=options.uuid||(()=>globalThis.crypto.randomUUID());this.pending={};
    }
    bindAccount(account) {
      if(!account||!account.email||(!account.phone&&!(sharedContext(this.context)&&this.context.accountRole==='chain-admin')))throw error('ROSA chưa xác minh tài khoản.');
      this.account=account;this.key='rc3-ui.'+this.context.ioid+'.'+(this.context.pageId||'rc3-owner-'+this.context.storeId)+'.'+account.email;
      const stored=this.storage.getItem(this.key);this.pending=stored?JSON.parse(stored):{};
      if(!this.pending||typeof this.pending!=='object'||Array.isArray(this.pending))throw error('Không thể đọc thao tác đang chờ. Kiểm tra lịch sử trước khi thử lại.');
      this.orderKey='rc3-order.'+this.context.ioid+'.'+this.context.pageId+'.'+account.email;
      this.employeeKey='rc3-employee.'+this.context.ioid+'.'+account.store_id+'.'+account.email;
    }
    async call(macro,params={}) {
      if (![...reads[this.role],...writes[this.role]].includes(macro)) throw error('Chức năng không thuộc trang này.');
      cleanParams(params);
      const response=await this.fetch(...macroRequest(this.context,macro,params));
      const data=await response.json();
      if(!response.ok){const e=error(response.status===401||response.status===403?'Kiểm tra đăng nhập ROSA và quyền cửa hàng.':'Chưa xác nhận kết quả. Vui lòng làm mới hoặc thử lại.');e.status=response.status;e.definiteRollback=data.definiteRollback===true||response.status===400&&String(data.message).includes('RETAIL_REQUEST_OR_INPUT_INVALID');throw e;}
      return responseRows(data.rows,writes[this.role].includes(macro));
    }
    persist() { if(!this.key)throw error('Chưa xác minh tài khoản.');this.storage.setItem(this.key,JSON.stringify(this.pending)); }
    async write(key,macro,body) {
      if(!writes[this.role].includes(macro))throw error('Trang này không được lưu dữ liệu đó.');
      cleanParams(body);const serialized=JSON.stringify(body);let record=this.pending[key];
      if(record&&(record.macro!==macro||JSON.stringify(record.body)!==serialized))throw error('Lần lưu trước chưa xác nhận. Làm mới để kiểm tra trước khi đổi nội dung.');
      if(!record){record={macro,body,request_id:this.uuid()};this.pending[key]=record;this.persist();}
      try{const result=await this.call(macro,{...record.body,request_id:record.request_id});delete this.pending[key];this.persist();return result;}catch(e){if(e.definiteRollback){delete this.pending[key];this.persist();}throw e;}
    }
    acknowledgeOrders(rows) {
      for(const row of rows) if(row.payment_status==='paid'||row.status==='cancelled') {delete this.pending['collect:'+row.order_id];delete this.pending['action:'+row.order_id];}
      this.persist();
    }
    async collect(row) {
      const body=this.pending['collect:'+row.order_id]?.body||{order_id:row.order_id,revision:row.revision,amount:row.employee_total};
      // Import a pending request from the previously deployed client, if present.
      const old=JSON.parse(this.storage.getItem(this.employeeKey)||'{}');const prior=old[row.order_id];
      if(prior&&!this.pending['collect:'+row.order_id]){this.pending['collect:'+row.order_id]={macro:'rc3-employee-collect',body:{order_id:prior.order_id,revision:prior.revision,amount:prior.amount},request_id:prior.request_id};this.persist();}
      const pendingBody=this.pending['collect:'+row.order_id]?.body||body;
      const result=await this.write('collect:'+row.order_id,'rc3-employee-collect',pendingBody);
      if(prior){delete old[row.order_id];this.storage.setItem(this.employeeKey,JSON.stringify(old));}
      return result;
    }
    pendingOrder() { const raw=this.storage.getItem(this.orderKey);return raw?JSON.parse(raw):null; }
    rememberOrder(body) { this.storage.setItem(this.orderKey,JSON.stringify(body)); }
    clearOrder() { this.storage.removeItem(this.orderKey); }
    orderingUrl(id,origin) { if(!/^[a-f0-9]{32}$/.test(id))throw error('Trang chưa được lưu.');const u=new URL('/iot-page/'+encodeURIComponent(this.context.ioid)+'/rc3-shop-'+id,origin);if(!['http:','https:'].includes(u.protocol))throw error('Liên kết cần địa chỉ ROSA.');return u.href; }
  }
  return {Client,cleanParams,safeImage,presetUrl,pictureKey,picture,product,page,order,validCart,orderItems,localDate,assets,dateVN,linkedOrder,orderDestination,sharedContext,validOwnerContext,macroRequest,responseRows,jsonArray,jsonObject};
});
