(function(){
  'use strict';
  const $=id=>document.getElementById(id), query=new URLSearchParams(location.search);
  const token=query.get('tem')||'', binding=query.get('k')||'';
  const status={NOT_FOUND:'Không tìm thấy tem hoặc tem chưa được cấu hình.',UNKNOWN_UNIT:'Kiểm tra mã IO hoặc nhập đủ 6 chữ số trên lò.',
    ALREADY_USED:'Tem đã dùng cho giao dịch khác.',NOT_CONFIGURED:'Lò chưa có cấu hình thanh toán.',CREDIT_LIMIT:'Số phút vượt giới hạn.',
    SERIAL_LIMIT:'Lò đã hết lượt cấp mã.',PAYMENT_REVIEW:'Giao dịch đang chờ đối soát.',PENDING:'Chưa nhận được kết quả. Bấm lại với cùng mã lò để kiểm tra.'};
  async function run(action,unit){
    const ctx = JSON.parse($('rosa-backend-context').textContent);
    const response = await fetch('/api/iot-page-macro/'+encodeURIComponent(ctx.ioid)+'/nap-nhien-lieu',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({macro:'biomass-sim-'+action,params:{token,binding,...(action==='redeem'?{unit}:{})}})
    });
    if (!response.ok) throw new Error('Simulator');
    return (await response.json()).rows[0];
  }
  $('unit').placeholder='6 chữ số hoặc mã IO';
  let faceMinutes=0;
  function showOffer(){if(!faceMinutes)return;const offline=/^[0-9]{6}$/.test($('unit').value.trim());
    const actual=offline?Math.ceil(faceMinutes/10)*10:faceMinutes;
    $('offer').textContent='Tem nhiên liệu · '+actual.toLocaleString('vi-VN')+' phút';
  }
  $('unit').addEventListener('input',showOffer);
  $('form').onsubmit=async e=>{
    e.preventDefault();
    const unit=$('unit').value.trim();if(!/^(?:[0-9]{6}|IO[A-Za-z0-9._-]{1,62})$/.test(unit)){$('message').textContent='Nhập 6 chữ số trên lò hoặc mã IO của lò online.';return;}
    $('submit').disabled=true;$('message').textContent='Đang xử lý…';
    try{
      const r=await run('redeem',unit);
      if(r.status!=='credited'){$('message').textContent=status[r.status]||status.PENDING;return;}
      $('form').hidden=true;$('offer').hidden=true;
      $('message').textContent='Đã mua '+Number(r.added_minutes).toLocaleString('vi-VN')+' phút cho lò '+unit+'.';
      if(r.voucher){$('voucher').textContent=r.voucher;$('result').hidden=false;}
    }catch{$('message').textContent=status.PENDING;}finally{$('submit').disabled=false;}
  };
  $('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('voucher').textContent);$('copy').textContent='Đã sao chép';}catch{const r=document.createRange();r.selectNodeContents($('voucher'));const s=getSelection();s.removeAllRanges();s.addRange(r);$('message').textContent='Đã chọn mã. Chạm Sao chép.';}};
  (async()=>{try{const r=await run('inspect','');if(r.status!=='ready'){throw Error();}
    faceMinutes=Number(r.minutes);showOffer();$('submit').disabled=false;
  }catch{$('message').textContent='Chưa đọc được tem. Kiểm tra kết nối rồi mở lại QR.';}})();
})();
