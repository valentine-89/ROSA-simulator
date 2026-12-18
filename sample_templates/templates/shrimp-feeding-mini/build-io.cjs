// IO Mini AVR (IO262). One device, one pond. Limits from IO lite V3/config.h.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const data={io_id:'<<ioid>>',io_source:'<<io_source>>',io_objects:[],io_programs:[]};
function variable(addr,ob_name,ob_desc,ob_value=''){
  data.io_objects.push({ob_id:addr,ob_name,ob_type:'variable',ob_content:'#'+addr,ob_value,ob_desc,ob_state:1});
}
variable(801,'ROSA · Trạng thái','Đường gửi telemetry','https://rosa.technology/api/<<sessionid>>/<<syncid>>');
variable(802,'ROSA · Đọc nhá','Đặt tại IO. https://rosa.technology/bw/<IOID>/nha-01,X-API-Key: <khóa backend>');
variable(1001,'Cài đặt','Giây, đẩy, đĩa, chu kỳ, số lượt, mở, đóng, độ sâu, tạm dừng','17,60,70,300,4,21600,64800,2000,ON');
variable(1002,'Giới hạn','Giây tối thiểu, tối đa, bước, độ sâu tối đa','0,22,1,6000');
variable(1009,'Hẹn buổi sáng','HHMM, cập nhật khi đặt lịch','0600');
variable(101,'Vận hành','Trạng thái, số lượt, giây đã rải, lượt đang chạy, lượt kế','TAM DUNG,0,0,0,21600');
variable(102,'Ưu tiên chỉnh tay','Giữ cài đặt tay tới lần kéo nhá','0');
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
group(1,'Khởi động','Nạp giá trị biến mẫu rồi chạy N1.');
add(1,'Khởi tạo và gửi trạng thái',`I99-1
W5
D4#101,"TAM DUNG,0,0,0,"#1001.6
D4#102,0
[#1001.9="OFF"](
  ${off}
  D1O102'T'
  D4#101.1,"SAN SANG"
)
D4#1,#911*3600+#912*60+#913
[#1>=#1001.6&#1<#1001.7](D5N4,1)
L(D5N8 W40)`,['Giờ khi có điện']);

group(3,'Điều khiển','Lệnh từ dashboard');
add(3,'Cài đặt, tạm dừng, tiếp tục',`[#1="STOP"](
  D4#1001.9,"ON"
  [#101.4>0](D4#101.4,0)
  ${off}
  D4#101.1,"TAM DUNG"
)([#1="SET"](
  [#10<>""](D9,"INVALID")
  D4#1001,#2","#3","#4","#5","#6","#7","#8","#9","#1001.9
  D4#10,(((#7-(#7%3600))/3600)*100)+((#7%3600)/60)
  [#10<10](D4#1009,"000"#10)([#10<100](D4#1009,"00"#10)([#10<1000](D4#1009,"0"#10)(D4#1009,#10)))
  [#2=0](D4#101.2,0)
)(
  [#1<>"RESUME"|#101.4<>0|#1001.1=0](D9,"INVALID")
  D1O102'T'
  D4#1001.9,"OFF"
  D4#101.1,"SAN SANG"
))
D4#102,1
D5N8
D9,"OK"`,['Lệnh','Giây rải','Mức đẩy','Mức đĩa','Chu kỳ','Số lượt','Mở','Đóng','Độ sâu','Giờ mở HHMM'],true);

group(4,'Lịch cho ăn','Hẹn buổi sáng, chờ theo chu kỳ');
add(4,'Rải và đọc nhá',`T#1009
[#1=1](W#1001.4)
L(
  D4#2,#911*3600+#912*60+#913
  [#2<#1001.6|#2>=#1001.7](D8)
  D4#3,#1001.4-60
  D4#101.5,#2+#1001.4
  [#101.5>=#1001.7](D4#101.5,#1001.6)
  [#1001.9="OFF"&#1001.1>0&#101.4=0](
    D4#101.4,#904 D5N7,#1001.1,#1001.2,#1001.3,#101.4
  )
  [#3>0](
    W#3
    [#1001.9="OFF"&#101.4=0&#101.2>=#1001.5&#101.5>#2](
      D4#101.2,0 D4#101.4,-1 D5N5
    )
  )
  W60
)`,['Khởi động giữa ngày','Giây trong ngày','Chờ trước khi kéo nhá']);

// Hold the current pulse count on timeout. HW567 STOP would copy the
// GOHOME destination (-10000000) into the current counter.
group(5,'Nhá · U567','STEP1 O102 và DES1 I102');
add(5,'Kéo nhá, chụp và hạ',`D4#1,#1001.8
D4#102,0
D4#101.1,"GOHOME"
D1O102'GOHOME'
D4#3,#904+30
L30(
  W1
  [I102="STOPPED"&O102="0/0"](D4#2,1 D7,2)
  [#904>=#3](D7,2)
)
[#2<>1](D4O102,O102+0)
[#1001.9="OFF"](
  [#2=1](D4#101.1,"CHUP")(D4#101.1,"HOME TIMEOUT")
  D5N8,#904,#101.3
  D5N8
  W20
)
D4O102,#1
[#1001.9="OFF"](D4#101.1,"SAN SANG")
D4#101.4,0 D5N8`,['Vị trí hạ','Đã về HOME','Hạn chờ HOME']);

group(6,'Kết quả Vision','ROSA gửi cám dư, chiều dài tôm và mức bệnh');
add(6,'Điều chỉnh thời gian',`[#3=""](D9,"INVALID")
[#1001.9<>"OFF"|#102=1|#1001.1=0|#3<>0|#1=1](D9,"HOLD")
[#1=0](D4#4,#1001.1+#1002.3)(D4#4,#1001.1-#1002.3)
[#4<#1002.1](D4#4,#1002.1)
[#4>#1002.2](D4#4,#1002.2)
[#4=#1001.1](D9,"HOLD")
D4#1001.1,#4
[#4=0](D4#101.2,0)
D5N8
D9,"OK"`,['Thức ăn dư','Kích thước','Bệnh','Giây mới'],true);

group(7,'Rải · U267','O101.1 đẩy cám, O101.2 quay đĩa');
add(7,'Bật hai kênh, chờ và tắt',`[#101.4<>#4](D8)
D4#101.1,"DANG RAI" D5N8
D4O101.2,#3
D4O101.1,#2
W#1
[#101.4<>#4](D8)
${off}
D4#101.3,#1
D4#101.2,#101.2+1
D4#101.1,"SAN SANG"
D4#101.4,0 D5N8`,['Giây rải','Mức đẩy','Mức đĩa','Mốc lượt rải']);

group(8,'ROSA','Trạng thái và yêu cầu chụp');
const fields={T:'1001.1',feed:'1001.2',scatter:'1001.3',period:'1001.4',N:'1001.5',start:'1001.6',end:'1001.7',down:'1001.8',
  downMax:'1002.4',min:'1002.1',max:'1002.2',step:'1002.3',count:'101.2',next:'101.5',state:'101.1',stop:'1001.9'};
const payload=Object.entries(fields).map(([key,ref])=>'"'+key+'="#'+ref).join(',');
add(8,'Gửi trạng thái hoặc gọi chụp',`[#1>0](
  [#802<>""](D23,#802,,#1,#2)
  D8
)
[#801=""](D8)
D23,#801,,"telemetry",${payload},"ready=MINI2"`,['Lúc chụp','Giây đã rải'],false,true);
fs.writeFileSync(path.join(__dirname,'shrimp-feeding-mini.iodata'),JSON.stringify(data,null,2)+'\n');
