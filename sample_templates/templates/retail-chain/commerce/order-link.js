(function(){
 'use strict';
 const status=document.getElementById('status'),retry=document.getElementById('retry');
 async function open(){retry.hidden=true;status.textContent='Đang kiểm tra trang đơn của bạn…';
  try{const context=Object.fromEntries(new URLSearchParams(location.hash.slice(1)));location.replace(await RcUi.orderDestination(context));}
  catch(e){status.textContent=e.message;retry.hidden=false;}
 }
 retry.addEventListener('click',open);void open();
})();
