// IO Mini AVR (IO262). One device, one pond. Limits from IO lite V3/config.h.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const data={io_id:'<<ioid>>',io_source:'<<io_source>>',io_objects:[],io_programs:[]};
function variable(addr,ob_name,ob_desc,ob_value=''){
  data.io_objects.push({ob_id:addr,ob_name,ob_type:'variable',ob_content:'#'+addr,ob_value,ob_desc,ob_state:1});
}
variable(801,'ROSA · API chung','Gửi telemetry và gọi AI Count','rosa.technology/api/<<sessionid>>/<<syncid>>');
variable(1001,'Cài đặt','Giây, đẩy, đĩa, chu kỳ, số lượt, mở và đóng Unix (s), độ sâu, tạm dừng','17,60,70,300,4,1780268400,1780311600,2000,ON');
variable(1002,'Giới hạn','Giây tối thiểu, tối đa, bước, độ sâu tối đa, số lần dư mức 1','0,22,1,6000,3');
variable(101,'Vận hành','Trạng thái, số lượt, giây đặt khi bắt đầu lượt rải, bận (1 rải, -1 tự đọc, -2 đọc tay), lượt kế Unix (s)','TAM DUNG,0,0,0,0');
variable(102,'Ưu tiên chỉnh tay','Giữ cài đặt tay tới lần kéo nhá','0');
variable(103,'Chuỗi cám dư','1 là một lần mức 0. Số âm đếm các lần liên tiếp mức 1.','0');
let current;
function group(io_group_id,io_group,io_group_desc){
  current={io_group_id,io_group,io_group_desc,io_n_list:[]};
  data.io_programs.push(current);
}
function add(id,n_name,n_content,names=[],multi=false){
  // D9 returns the result to the caller. Background tasks such as N1 never reply.
  const reply=/\bD9\b/.test(n_content);
  const n_local_def=names.map((l_natural,k)=>({l_id:k+1,l_type:'variable',l_cm:'#'+(k+1),l_natural}));
  if(id>50||Buffer.byteLength(n_content)>792||names.length>20)throw Error('Giới hạn IO262 · N'+id);
  // #100 is the task timeout flag, not a local variable.
  for(const [,k] of n_content.matchAll(/#(\d+)/g))if(+k<100&&!names[k-1])throw Error('Thiếu #'+k);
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
  D5N4
)
L(D5N9 W40)`);

group(2,'Tắt cho ăn','Dừng lịch và đưa cơ cấu về trạng thái nghỉ');
add(2,'Ngừng lịch, tắt hai động cơ và hạ nhá',`D4#1001.9,"ON"
D14N4 D14N5 D14N7 D14N8
D4#102,1
${off}
D4O102,#1001.8
D4#101.4,0
D4#101.1,"TAM DUNG"
D5N9`);

group(3,'Điều khiển','Lệnh từ dashboard');
add(3,'Cài đặt, bật, tắt, đọc nhá',`[#1="STOP"](D5N2 D9,"OK")
[#1="READ"](
  [#101.4<>0|N2="RUNNING"](D9,"BUSY")
  D4#101.4,-2 D5N5 D9,"OK"
)
[#1="SET"](
  [#7<1000000000|#8<=#7](D9,"INVALID")
  [#7<>#1001.6|#5<>#1001.4](D4#101.5,0)
  D4#1001,#2","#3","#4","#5","#6","#7","#8","#9","#1001.9
  [#10>0](D4#1002.5,#10)
  [#2=0](D4#101.2,0)
)(
  [#1<>"RESUME"|#101.4<>0|#1001.1=0|N2="RUNNING"](D9,"INVALID")
  D1O102'T'
  D4#1001.9,"OFF"
  D4#101.1,"SAN SANG"
  D5N4
)
D4#102,1 D4#103,0
D5N9
D9,"OK"`,['Lệnh','Giây rải','Mức đẩy','Mức đĩa','Chu kỳ','Số lượt','Mở Unix (s)','Đóng Unix (s)','Độ sâu','Số lần dư mức 1']);

group(4,'Lịch cho ăn','Kiểm tra giờ mở và giờ đóng mỗi giây');
add(4,'Rải và đọc nhá',`D4#101.5,0
L(
  [#904>=1000000000](
    D4#1,#904-(#904+#914*3600)%86400
    [#1001.6<#1|#1001.6>=#1+86400](D4#1001.6,#1+(#1001.6+#914*3600)%86400)
    [#1001.7<#1|#1001.7>=#1+86400](D4#1001.7,#1+(#1001.7+#914*3600)%86400)
    [#904<#1001.6|#904>=#1001.7](
      [#101.5<>#1001.6](D4#101.5,#1001.6)
    )(
      [#101.5=0&#904>#1001.6](D4#101.5,#904+#1001.4)
      [#904>=#101.5](
        D4#101.5,#904+#1001.4
        [#1001.1>0&#101.4=0](D4#101.4,1 D5N7)
      )(
        [#1001.4>60&#101.5<#1001.7&#904>=#101.5-60&#904<#101.5-55&#101.4=0&#101.2>=#1001.5](
          D4#101.2,0 D4#101.4,-1 D5N5
        )
      )
    )
  )
  W1
)`,['Đầu ngày tại ao (Unix)']);

group(5,'Nhá · U567','STEP1 O102 và DES1 I102');
add(5,'Kéo nhá, chụp và hạ',`[#101.4>=0](D8)
D4#102,0
D4#101.1,"GOHOME"
[#101.4=-2](D1O102'T')
D5N9
D4O102,"GOHOME"
W30I102-1
[#100>0](D4O102,"SETHOME" D4#101.1,"HOME TIMEOUT")(D4#101.1,"CHUP")
D5N8 D5N9
W20
D4O102,#1001.8
[#1001.9="ON"](D4#101.1,"TAM DUNG")(D4#101.1,"SAN SANG")
D4#101.4,0 D5N9`);

group(6,'Kết quả Vision','ROSA gửi cám dư, chiều dài tôm và mức bệnh');
add(6,'Điều chỉnh theo cám dư',`[#1001.9<>"OFF"|#102=1|#1001.1=0](D9,"HOLD")
[#1=0](
  [#103+0<>1](D4#103,1 D9,"HOLD")
  D4#4,#1001.1+#1002.3
)(
  [#1=1](
    [#103+0>0](D4#103,0)
    D4#103,#103+0-1
    [#103+#1002.5>0](D9,"HOLD")
  )
  D4#4,#1001.1-#1002.3
  [#1=3](D4#4,#4-#1002.3)
)
D4#103,0
[#4<#1002.1](D4#4,#1002.1)
[#4>#1002.2](D4#4,#1002.2)
[#4=#1001.1](D9,"HOLD")
D4#1001.1,#4
[#4=0](D4#101.2,0)
D5N9
D9,"OK"`,['Thức ăn dư','Kích thước','Bệnh','Giây mới']);

group(7,'Rải · U267','O101.1 đẩy cám, O101.2 quay đĩa');
add(7,'Bật hai kênh, chờ và tắt',`[#101.4<>1|#1001.9="ON"](D8)
D4#1,#1001.1
D4#101.3,#1
D4#101.1,"DANG RAI" D5N9
D4O101.2,#1001.3
D4O101.1,#1001.2
W#1
${off}
D4#101.2,#101.2+1
D4#101.1,"SAN SANG"
D4#101.4,0 D5N9`,['Giây rải của lượt này']);

group(8,'ROSA','Đọc nhá và trạng thái');
add(8,'Yêu cầu chụp có flash',`[#801=""|#101.4>=0](D8)
D23,#801,,"ai-count","CAM01","ket-qua-nha",1,#1001.1,#904`);

const fields={T:'1001.1',feed:'1001.2',scatter:'1001.3',period:'1001.4',N:'1001.5',start:'1001.6',end:'1001.7',down:'1001.8',
  downMax:'1002.4',min:'1002.1',max:'1002.2',step:'1002.3',L1:'1002.5',count:'101.2',next:'101.5',state:'101.1',stop:'1001.9'};
const payload=Object.entries(fields).map(([key,ref])=>'"'+key+'="#'+ref).join(',');
add(9,'Gửi trạng thái ao và lịch',`[#801=""](D8)
D23,#801,,"telemetry",${payload},"run="N4,"tz="#914,"now="#904,"ready=MINI4"`,[],true);
fs.writeFileSync(path.join(__dirname,'shrimp-feeding-mini.iodata'),JSON.stringify(data,null,2)+'\n');
