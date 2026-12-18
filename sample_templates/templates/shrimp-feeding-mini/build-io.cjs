// IO Mini AVR (IO262). One device, one pond. Limits from IO lite V3/config.h.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const data={io_id:'<<ioid>>',io_source:'<<io_source>>',io_objects:[],io_programs:[]};
function variable(addr,ob_name,ob_desc,ob_value=''){
  data.io_objects.push({ob_id:addr,ob_name,ob_type:'variable',ob_content:'#'+addr,ob_value,ob_desc,ob_state:1});
}
variable(801,'ROSA · Trạng thái','Đường gửi telemetry','https://rosa.technology/api/<<sessionid>>/<<syncid>>');
variable(802,'ROSA · Đọc nhá','Đặt tại IO. https://rosa.technology/bw/<IOID>/nha-01,X-API-Key: <khóa backend>');
variable(1001,'Cài đặt','Phiên bản, giây, đẩy, đĩa, chu kỳ, số lượt, mở, đóng, độ sâu, tạm dừng');
variable(1002,'Giới hạn','Giây tối thiểu, tối đa, bước, chờ ăn, độ sâu tối đa');
variable(101,'Vận hành','Trạng thái, số lượt, rải cuối, giây đã rải, lượt đang chạy, cần gửi, lượt kế');
variable(102,'Ưu tiên chỉnh tay','Giữ cài đặt tay tới lần chụp kế');
let current;
function group(io_group_id,io_group,io_group_desc){
  current={io_group_id,io_group,io_group_desc,io_n_list:[]};
  data.io_programs.push(current);
}
function add(id,n_name,n_content,names=[],reply=false,multi=false){
  const n_local_def=names.map((l_natural,k)=>({l_id:k+1,l_type:'variable',l_cm:'#'+(k+1),l_natural}));
  if(id>50||Buffer.byteLength(n_content)>792||names.length>20)throw Error('Giới hạn IO262 · N'+id);
  for(const [,k] of n_content.matchAll(/#(\d+)/g))if(+k<101&&!names[k-1])throw Error('Thiếu #'+k);
  current.io_n_list.push({n_id:String(id),n_name,n_mode:multi?'2':'1',n_returncm:reply,n_disabledcm:false,n_content,n_natural:'',n_local_def});
}
const off="D1O101.1'0'O101.2'0'";
group(1,'Khởi động','Tự chạy khi có điện. Chạy N2 sau khi nạp mẫu.');
add(1,'Khi IO có điện','I99-1\nW5\nD5N2');
add(2,'Khởi tạo ao',`[N4="RUNNING"](D5N8 D8)
[#1001=""](D4#1001,"1,17,60,70,300,4,21600,64800,2000,ON")
[#1002=""](D4#1002,"0,22,1,180,6000")
D4#101,"TAM DUNG,0,0,0,0,1,0"
D4#102,0
[#1001.10="OFF"](
  ${off}
  D1O102'T'
  D4#101.1,"SAN SANG"
)
D5N4`);

group(3,'Điều khiển','Lệnh từ dashboard');
add(3,'Cài đặt, tạm dừng, tiếp tục',`[#1="STOP"](
  D4#1001.10,"ON"
  [#101.5>0](D4#101.5,0)
  ${off}
  D4#101.1,"TAM DUNG"
  D4#1001.1,#1001.1+1
  D4#102,1 D4#101.6,1
  D9,"OK"
)
[#2<>#1001.1](D9,"STALE")
[#1="SET"](
  [#3<#1002.1|#3>#1002.2|#10<1|#10>#1002.5](D9,"INVALID")
  D4#11,#2+1
  D4#1001,#11","#3","#4","#5","#6","#7","#8","#9","#10","#1001.10
  D4#102,1
  [#3=0](D4#101.2,0)
  D4#101.6,1
  D9,"OK"
)
[#1<>"RESUME"|#101.5<>0|#1001.2=0|#1001.10<>"ON"](D9,"INVALID")
D1O102'T'
D4#1001.10,"OFF"
D4#1001.1,#2+1
D4#101.1,"SAN SANG" D4#101.6,1
D9,"OK"`,['Lệnh','Phiên bản','Giây rải','Mức đẩy','Mức đĩa','Chu kỳ','Số lượt','Mở','Đóng','Độ sâu','Phiên bản mới'],true);

group(4,'Lịch cho ăn','Rải theo giờ, đọc nhá theo số lượt');
add(4,'Lịch rải và đọc nhá',`L(
  W0.2
  [#1<>#904](
    D4#1,#904
    D4#2,#911*3600+#912*60+#913
    D4#101.7,#1001.7
    [#2>=#1001.7&#2<#1001.8&#1001.5>0](
      D4#3,(#2-#1001.7)%#1001.5
      D4#4,#2+#1001.5-#3
      [#4<#1001.8](D4#101.7,#4)
      [#1001.10="OFF"&#1001.2>0&#101.5=0](
        [#3=0](D4#101.5,#1 D5N7,#1001.2,#1001.3,#1001.4,#1)
        [#101.7-#2=60&#3>0&#101.2>=#1001.6&#1-#101.3>=#1002.4](
          D4#101.2,0 D4#101.5,-1 D5N5
        )
      )
    )
    [#101.6=1|#1-#5>=40](D4#5,#1 D4#101.6,0 D5N8)
  )
)`,['Giây hiện tại','Giây trong ngày','Giây trong chu kỳ','Mốc kế','Lần gửi cuối']);

// Hold the current pulse count on timeout. HW567 STOP would copy the
// GOHOME destination (-10000000) into the current counter.
group(5,'Nhá · U567','STEP1 O102 và DES1 I102');
add(5,'Kéo nhá, chụp và hạ',`D4#1,#1001.9
D4#102,0
D4#101.1,"GOHOME" D4#101.6,1
D1O102'GOHOME'
D4#3,#904+30
L30(
  W1
  [I102="STOPPED"&O102="0/0"](D4#2,1 D7,2)
  [#904>=#3](D7,2)
)
[#2<>1](D4O102,O102+0)
[#1001.10="OFF"](
  [#2=1](D4#101.1,"CHUP")(D4#101.1,"HOME TIMEOUT")
  D4#101.6,1
  D5N8,#904,#101.4
  W20
)
D4O102,#1
[#1001.10="OFF"](D4#101.1,"SAN SANG")
D4#101.5,0 D4#101.6,1`,['Vị trí hạ','Đã về HOME','Hạn chờ HOME']);

group(6,'Kết quả Vision','ROSA gửi cám dư, chiều dài tôm và mức bệnh');
add(6,'Điều chỉnh thời gian',`[#3=""](D9,"INVALID")
[#1001.10<>"OFF"|#102=1|#1001.2=0|#3<>0|#1=1](D9,"HOLD")
[#1=0](D4#4,#1001.2+#1002.3)(D4#4,#1001.2-#1002.3)
[#4<#1002.1](D4#4,#1002.1)
[#4>#1002.2](D4#4,#1002.2)
[#4=#1001.2](D9,"HOLD")
D4#1001.2,#4
D4#1001.1,#1001.1+1
[#4=0](D4#101.2,0)
D4#101.6,1
D9,"OK"`,['Thức ăn dư','Kích thước','Bệnh','Giây mới'],true);

group(7,'Rải · U267','O101.1 đẩy cám, O101.2 quay đĩa');
add(7,'Bật hai kênh, chờ và tắt',`[#101.5<>#4](D8)
D4#101.1,"DANG RAI" D4#101.6,1
D4O101.2,#3
D4O101.1,#2
W#1
[#101.5<>#4](D8)
${off}
D4#101.3,#904 D4#101.4,#1
D4#101.2,#101.2+1
D4#101.1,"SAN SANG"
D4#101.5,0 D4#101.6,1`,['Giây rải','Mức đẩy','Mức đĩa','Mốc lượt rải']);

group(8,'ROSA','Trạng thái và yêu cầu chụp');
const fields={T:'1001.2',feed:'1001.3',scatter:'1001.4',period:'1001.5',N:'1001.6',start:'1001.7',end:'1001.8',down:'1001.9',
  downMax:'1002.5',min:'1002.1',max:'1002.2',step:'1002.3',rest:'1002.4',count:'101.2',next:'101.7',state:'101.1',stop:'1001.10',rev:'1001.1'};
const payload=Object.entries(fields).map(([key,ref])=>'"'+key+'="#'+ref).join(',');
add(8,'Gửi trạng thái hoặc gọi chụp',`[#1>0](
  [#802<>""](D23,#802,,#1,#2)
  D8
)
[#801=""](D8)
D23,#801,,"telemetry",${payload},"ready=MINI1"`,['Lúc chụp','Giây đã rải'],false,true);
fs.writeFileSync(path.join(__dirname,'shrimp-feeding-mini.iodata'),JSON.stringify(data,null,2)+'\n');
