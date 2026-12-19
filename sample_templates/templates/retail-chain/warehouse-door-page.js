(function () {
  'use strict';
  const start=async()=>{
    const button=document.getElementById('door-action'),status=document.getElementById('door-status'),result=document.getElementById('door-result');
    const context=JSON.parse(document.getElementById('rosa-iot-page-context').textContent),meta=JSON.parse(document.getElementById('rosa-iot-page-meta').textContent),door=meta.retailDoor;
    if(!door?.backend || !window.rosa?.backend){status.textContent='Trang điều khiển nội bộ. Vui lòng dùng mã QR của kho.';button.hidden=true;return;}
    if(!window.rosa.iotPage){status.textContent='Không tải được trang. Vui lòng tải lại.';return;}
    const action=door.operation || (new URLSearchParams(location.search).get('action')==='close'?'close':'open');
    if(!['open','close'].includes(action)){status.textContent='Thao tác không hợp lệ.';return;}
    const title=action==='open'?'Mở cửa kho':'Xác nhận đóng cửa';
    document.title=title;document.getElementById('door-title').textContent=title;button.textContent=action==='open'?'Mở cửa':'Đã đóng cửa · đếm hàng';
    document.getElementById('door-account').href='/iot-page/'+encodeURIComponent(context.ioid)+'/warehouse';
    const key='rosa.door.open.'+context.ioid+'.'+door.cameraId;
    let pending='',busy=false,uncertain=false,rows=[],timer=null,reading=false,healthy=false,completed=false;
    function closeSoon(){
      if(completed)return;completed=true;button.disabled=true;clearTimeout(timer);
      window.rosa.iotPage.closeLater();
    }
    try{pending=sessionStorage.getItem(key)||'';}catch{}
    const run=input=>window.rosa.backend.run(door.backend,input,{requestId:crypto.randomUUID()});
    const labels={opening:'Đang mở cửa',open:'Đã gửi yêu cầu mở cửa',closing:'Đang đếm hàng',settled:'Đã quyết toán',review:'Cần nhân viên kiểm tra'};
    function render(){
      const active=rows.find(r=>['opening','open','closing'].includes(r.state)||(r.state==='review'&&!r.review_resolved)),latest=rows[0];
      result.textContent=latest?[labels[latest.state]||latest.state,'Số dư: '+Number(latest.balance||0).toLocaleString('vi-VN')+' đ',latest.state==='settled'?'Quyết toán: '+Number(latest.amount||0).toLocaleString('vi-VN')+' đ':''].filter(Boolean).join('\n'):'';
      button.disabled=completed||!healthy||busy||uncertain||Boolean(active && (action==='open'||active.state!=='open'))||(action==='close'&&!active);
      if(!active&&!uncertain&&latest&&['settled','review'].includes(latest.state)){pending='';try{sessionStorage.removeItem(key);}catch{}}
    }
    async function refresh(){
      if(reading)return;reading=true;
      try{const d=await run({action:'status'});rows=Array.isArray(d.rows)?d.rows.filter(r=>r.session_id):[];healthy=true;render();return true;}
      catch{healthy=false;button.disabled=true;status.textContent='Không đọc được trạng thái kho. Tải lại để kiểm tra.';return false;}
      finally{reading=false;}
    }
    status.textContent=action==='open'?'':'Đóng cửa kho rồi nhấn xác nhận.';
    if(await refresh())render();
    button.onclick=async()=>{
      if(busy||button.disabled)return;busy=true;render();status.textContent='Đang gửi…';
      if(!pending){pending=crypto.randomUUID();try{sessionStorage.setItem(key,pending);}catch{}}
      try{
        const d=await run({action,requestId:pending});
        if(!d.ok){uncertain=d.reason!=='INSUFFICIENT_FUNDS_OR_BUSY';status.textContent=uncertain?'Chưa xác nhận kết quả. Cần nhân viên kiểm tra.':'Số dư chưa đủ hoặc kho đang có khách.';}
        else {status.textContent=d.already?'Thao tác đã được tiếp nhận trước đó.':action==='open'?'Đã gửi lệnh mở cửa.':'Đã nhận yêu cầu đếm hàng.';closeSoon();}
      }catch{uncertain=true;status.textContent='Chưa xác nhận kết quả. Cần nhân viên kiểm tra trước khi thao tác tiếp.';}
      finally{busy=false;await refresh();render();}
    };
    const until=Date.now()+180000;
    function poll(){if(completed)return;timer=setTimeout(async()=>{if(Date.now()>=until)return;if(!document.hidden)await refresh();poll();},10000);}
    poll();window.addEventListener('pagehide',()=>{clearTimeout(timer);},{once:true});
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
