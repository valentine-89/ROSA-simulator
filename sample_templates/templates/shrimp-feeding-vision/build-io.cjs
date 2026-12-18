// IOeasy/IO Pro. Generate the same source for the editor, restore and host tests.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'shrimp-feeding-vision.iodata');
const data={io_id:'<<ioid>>',io_source:'<<io_source>>',io_objects:[],io_programs:[]};
const ponds=[1,2,3,4];
function variable(addr,ob_name,ob_desc,ob_value=''){
  data.io_objects.push({ob_id:addr,ob_name,ob_type:'variable',ob_content:'#'+addr,ob_value,ob_desc,ob_state:1});
}
variable(803,'ROSA · Trạng thái','Đường gửi telemetry','https://rosa.technology/api/<<sessionid>>/<<syncid>>');
for(const pond of ponds){
  const offset=(pond-1)*20;
  const v=(base,name,desc)=>variable(base+offset,'Ao '+pond+' · '+name,desc);
  v(1101,'Cài đặt','Phiên bản, giây, đẩy, đĩa, chu kỳ, số lượt, mở, đóng, độ sâu, tạm dừng');
  v(1102,'Giới hạn','Giây tối thiểu, tối đa, bước, chờ ăn, độ sâu tối đa');
  v(201,'Vận hành','Trạng thái, số lượt, rải cuối, giây đã rải, lượt đang chạy, cần gửi, lượt kế');
  v(202,'Ưu tiên chỉnh tay','Giữ cài đặt tay tới lần chụp kế');
  variable(803+pond,'Ao '+pond+' · Gọi chụp','Cài tại IO với khóa backend riêng cho /bw/<IOID>/nha-0'+pond);
}
let current;
function group(io_group_id,io_group,io_group_desc){
  current={io_group_id,io_group,io_group_desc,io_n_list:[]};
  data.io_programs.push(current);
}
const pointers=['Địa chỉ cài đặt','Địa chỉ giới hạn','Địa chỉ vận hành','Địa chỉ ưu tiên tay',
  'Địa chỉ gọi chụp','Số U267','Số U567'];
const map='D6,#20,N64,#1';
const checkPond='[#1<1|#1>4|#1%1<>0](D9,"INVALID")';
const entry=checkPond+'\n'+map;
function add(id,n_name,code,locals=[],single=false,reply=false){
  const n_content=code.trim().split('\n').map(x=>x.trimEnd()).join('\n');
  const names=['Số ao',...locals];
  // Include named inputs even when a measurement is informational (N72, #3).
  const used=new Set(Array.from(n_content.matchAll(/#(\d+)/g),m=>+m[1]).filter(x=>x<100));
  locals.forEach((_,i)=>used.add(i+2));
  if(n_content.includes(map))pointers.forEach((name,i)=>{names[19+i]=name;used.add(20+i);});
  const n_local_def=Array.from(used).sort((a,b)=>a-b).map(k=>{
    const l_natural=names[k-1];
    if(!l_natural)throw Error('N'+id+' thiếu tên #'+k);
    return {l_id:k,l_type:'variable',l_cm:'#'+k,l_natural};
  });
  if(n_content.length>3800)throw Error('N'+id+' quá dài');
  current.io_n_list.push({n_id:String(id),n_name,n_mode:single?'1':'2',n_returncm:reply,n_disabledcm:false,n_content,n_natural:'',n_local_def});
  return n_local_def;
}
group(60,'Cho ăn · Khởi động','Cấp nguồn hoặc chạy N61 khi mới nạp');
add(60,'Khi IO có điện','I99-1\nW5\nD5N61',[],true);
add(61,'Khởi tạo bốn ao',`D4#1,1
D4#2,N80
L4(
  [#2="RUNNING"](D5N92,#1)(D5N80,#1)
  D4#1,#1+1
  W0.15
)`,['Trạng thái lịch'],true);
add(64,'Địa chỉ theo số ao',`${checkPond}
D4#2,(#1-1)*20
D9,#2+1101,#2+1102,#2+201,#2+202,#1+803,#1+120,#1+130`,['Độ dời ô nhớ']);
const stopMotors="D1O#25.1'0'O#25.2'0'";
add(62,'Khởi tạo ao',`${map}
[##20=""](
  D4#2,1900+#1*100
  D4##20,"1,17,60,70,300,4,21600,64800,"#2",ON"
)
[##21=""](D4##21,"0,22,1,180,6000")
D4##22,"TAM DUNG,0,0,0,0,1,0"
D4##23,0
[##20.10="OFF"](
  ${stopMotors}
  D1O#26'T'
  D4##22.1,"SAN SANG"
)`,['Độ sâu mẫu']);

group(63,'Cho ăn · Điều khiển','N63 nhận lệnh từ dashboard');
const settings=['Giây rải','Mức đẩy','Mức đĩa','Chu kỳ','Số lượt','Mở','Đóng','Độ sâu'];
add(63,'Lệnh từ ROSA',`${entry}
[#2="STOP"](
  D4##20.10,"ON"
  [##22.5>0](D4##22.5,0)
  ${stopMotors}
  D4##22.1,"TAM DUNG"
  D4##20.1,##20.1+1
  D4##23,1 D4##22.6,1
  D9,"OK"
)
[#3<>##20.1](D9,"STALE")
[#2="SET"](
  [#4<##21.1|#4>##21.2|#11<1|#11>##21.5](D9,"INVALID")
  D4#12,#3+1
  D4##20,#12","#4","#5","#6","#7","#8","#9","#10","#11","##20.10
  D4##23,1
  [#4=0](D4##22.2,0)
  D4##22.6,1
  D9,"OK"
)
[#2<>"RESUME"](D9,"INVALID")
[##22.5<>0|##20.2=0|##20.10<>"ON"](D9,"INVALID")
D1O#26'T'
D4##20.10,"OFF"
D4##20.1,#3+1
D4##22.1,"SAN SANG" D4##22.6,1
D9,"OK"`,['Lệnh','Phiên bản',...settings,'Phiên bản mới'],false,true);

group(80,'Cho ăn · Lịch','Một đồng hồ cho mỗi ao');
add(80,'Lịch rải và đọc nhá',`${map}
D6N62,#1
L(
  W0.2
  [#2<>#904](
    D4#2,#904
    D4#3,#911*3600+#912*60+#913
    D4##22.7,##20.7
    [#3>=##20.7&#3<##20.8&##20.5>0](
      D4#4,(#3-##20.7)%##20.5
      D4#5,#3+##20.5-#4
      [#5<##20.8](D4##22.7,#5)
      [##20.10="OFF"&##20.2>0&##22.5=0](
        [#4=0](D4##22.5,#2 D5N88,#1,##20.2,##20.3,##20.4,#2)
        [##22.7-#3=60&#4>0&##22.2>=##20.6&#2-##22.3>=##21.4](
          D4##22.2,0 D4##22.5,-1 D5N84,#1
        )
      )
    )
    [##22.6=1|#2-#6>=40](D4#6,#2 D4##22.6,0 D5N92,#1)
  )
)`,['Giây hiện tại','Giây trong ngày','Giây trong chu kỳ','Mốc kế','Lần gửi cuối']);

// HW567 GOHOME uses -10000000 as its target. STOP would copy that into the
// counter. On timeout, hold the numeric prefix of O#26 (current/target).
group(84,'Cho ăn · Kéo nhá U567','STEP1 lên HOME và hạ về vị trí cài đặt');
add(84,'Kéo nhá, chụp và hạ',`${map}
D4#2,##20.9
D4##23,0
D4##22.1,"GOHOME" D4##22.6,1
D1O#26'GOHOME'
D4#4,#904+30
L30(
  W1
  [I#26="STOPPED"&O#26="0/0"](D4#3,1 D7,2)
  [#904>=#4](D7,2)
)
[#3<>1](D4O#26,O#26+0)
[##20.10="OFF"](
  [#3=1](D4##22.1,"CHUP")(D4##22.1,"HOME TIMEOUT")
  D4##22.6,1
  D5N92,#1,#904,##22.4
  W20
)
D4O#26,#2
[##20.10="OFF"](D4##22.1,"SAN SANG")
D4##22.5,0 D4##22.6,1`,['Vị trí hạ','Đã về HOME','Hạn chờ HOME']);

group(88,'Cho ăn · Rải U267','Kênh 1 đẩy cám, kênh 2 đĩa rải');
add(88,'Bật hai kênh, chờ và tắt',`${map}
[##22.5<>#5](D8)
D4##22.1,"DANG RAI" D4##22.6,1
D4O#25.2,#4
D4O#25.1,#3
W#2
[##22.5<>#5](D8)
${stopMotors}
D4##22.3,#904 D4##22.4,#2
D4##22.2,##22.2+1
D4##22.1,"SAN SANG"
D4##22.5,0 D4##22.6,1`,['Giây rải','Mức đẩy','Mức đĩa','Mốc lượt rải']);

group(72,'Cho ăn · Kết quả Vision','N72 nhận số ao, thức ăn dư, kích thước và bệnh');
add(72,'Chỉnh liều theo kết quả',`[#4=""](D9,"INVALID")
${entry}
[##20.10<>"OFF"|##23=1|##20.2=0|#4<>0|#2=1](D9,"HOLD")
[#2=0](D4#5,##20.2+##21.3)(D4#5,##20.2-##21.3)
[#5<##21.1](D4#5,##21.1)
[#5>##21.2](D4#5,##21.2)
[#5=##20.2](D9,"HOLD")
D4##20.2,#5
D4##20.1,##20.1+1
[#5=0](D4##22.2,0)
D4##22.6,1
D9,"OK"`,['Thức ăn dư','Kích thước','Bệnh','Giây mới'],true,true);

group(92,'Cho ăn · Kết nối ROSA','N92 gửi trạng thái hoặc gọi chụp theo ao');
const fields={T:'20.2',feed:'20.3',scatter:'20.4',period:'20.5',N:'20.6',start:'20.7',end:'20.8',down:'20.9',
  downMax:'21.5',min:'21.1',max:'21.2',step:'21.3',rest:'21.4',count:'22.2',next:'22.7',state:'22.1',stop:'20.10',rev:'20.1'};
const payload=Object.entries(fields).map(([key,ref])=>'"P"#1"_'+key+'="##'+ref).join(',');
add(92,'Gửi trạng thái hoặc gọi chụp',`${map}
[#2>0](
  [##24<>""](D23,##24,,#2,#3)
  D8
)
[#803=""](D8)
D23,#803,,"telemetry",${payload},"P"#1"_ready=FEED1"`,['Lúc chụp','Giây đã rải']);
fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
