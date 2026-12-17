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
  v(201,'Vận hành','Trạng thái, số lượt, rải cuối, giây đã rải, bận, cần gửi, lỗi, lượt kế, vị trí đã hạ');
  v(202,'Đọc nhá','Thời điểm chụp, phiên bản, đã nhận, lúc kéo');
  v(203,'Động cơ','Mức đẩy, mức đĩa, đang kiểm tra dừng');
  variable(803+pond,'Ao '+pond+' · Gọi chụp','Cài tại IO với khóa backend riêng cho /bw/<IOID>/nha-0'+pond);
}
let current;
function group(io_group_id,io_group,io_group_desc){
  current={io_group_id,io_group,io_group_desc,io_n_list:[]};
  data.io_programs.push(current);
}
const pointers=['Địa chỉ cài đặt','Địa chỉ giới hạn','Địa chỉ vận hành','Địa chỉ đọc nhá',
  'Địa chỉ động cơ','Số U267','Số U567','Địa chỉ gọi chụp'];
const map='D6,#20,N64,#1';
const checkPond='[#1<1|#1>4|#1%1<>0](D9,"INVALID")';
const openPond=checkPond+'\n'+map;
function add(id,n_name,code,locals=[],single=false,reply=false){
  const n_content=code.trim().split('\n').map(x=>x.trimEnd()).join('\n');
  const names=['Số ao',...locals];
  const used=new Set(Array.from(n_content.matchAll(/#(\d+)/g),m=>+m[1]).filter(x=>x<100));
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
add(61,'Khởi tạo bốn ao',`D4#2,68
L4(
  [N#2<>"RUNNING"](D5N#2)(D4#3,#2+24 D5N#3)
  D4#2,#2+1
  W0.15
)`,['Chương trình ao','Chương trình gửi'],true);
for(const i of ponds)add(67+i,'Ao '+i+' · Chạy lịch',`D6N62,${i}
D6N80,${i}`,[],true);
add(64,'Địa chỉ theo số ao',`${checkPond}
D4#2,(#1-1)*20
D9,#2+1101,#2+1102,#2+201,#2+202,#2+203,#1+120,#1+130,#1+803`,['Độ dời ô nhớ']);
add(62,'Khởi tạo và kiểm tra',`${openPond}
[##20=""](
  D4#2,1900+#1*100
  D4##20,"1,17,60,70,300,4,21600,64800,"#2",ON"
)
[##21=""](D4##21,"0,22,1,180,6000")
D4##22,"TAM DUNG,0,0,0,0,1,0,0,0"
D4##23,"0,0,1,0"
D4##24,"0,0,0"
D6,#3,N76,#1,##20.2,##20.3,##20.4,##20.5,##20.6,##20.7,##20.8,##20.9
[#3<>1|##20.1<1|##20.10<>"ON"&##20.10<>"OFF"](D4##22.7,1 D4##22.1,"LOI" D8)
[##20.10="OFF"](
  D6,#3,N77,#1
  [#3<>1](D4##20.10,"ON" D4##22.1,"KIEM TRA")
)`,['Độ sâu mẫu','Kết quả kiểm tra']);

group(63,'Cho ăn · Điều khiển','N63 nhận lệnh từ dashboard');
const settings=['Giây rải','Mức đẩy','Mức đĩa','Chu kỳ','Số lượt','Mở','Đóng','Độ sâu'];
add(63,'Lệnh từ ROSA',`${openPond}
[#2="STOP"](D6N79,#1 D9,"OK")
[##22.1=""|##22.7<>0](D9,"LOCK")
[#3<>##20.1](D9,"STALE")
[#2="SET"](D6,#12,N65,#1,#4,#5,#6,#7,#8,#9,#10,#11,#3 D9,#12)
[#2="RESUME"](D6,#12,N78,#1,#3 D9,#12)
D9,"INVALID"`,['Lệnh','Phiên bản',...settings,'Kết quả'],false,true);
add(65,'Lưu cài đặt',`${openPond}
D6,#11,N76,#1,#2,#3,#4,#5,#6,#7,#8,#9
[#11<>1](D9,"INVALID")
[#10<>##20.1](D9,"STALE")
D4#11,#10+1
D4##20,#11","#2","#3","#4","#5","#6","#7","#8","#9","##20.10
D4##23.3,1
[#2=0](D4##22.2,0)
D4##22.6,1
D9,"OK"`,[...settings,'Phiên bản','Kiểm tra, phiên bản mới']);
add(76,'Kiểm tra giới hạn',`${openPond}
[##21.1=""|##21.1<0|##21.2<##21.1|##21.2>600|##21.3<1|##21.4<0|##21.5<1|##21.5>999999](D9,0)
[#2=""|#2<##21.1|#2>##21.2|#3<45|#3>100|#4<45|#4>100](D9,0)
[#5<60|#5>86400|#5%60<>0|#5<##21.2+##21.4+42|#5<##21.2+45](D9,0)
[#6<1|#6>1440|#7=""|#7<0|#8<=#7|#8>86400|#7%60<>0|#8%60<>0](D9,0)
[#9<1|#9>##21.5|#2%1<>0|#3%1<>0|#4%1<>0|#6%1<>0|#9%1<>0](D9,0)
D9,1`,settings);
add(77,'Kiểm tra trước khi chạy',`${openPond}
D6,#2,N88,#1,0,0
[#2<>1](D9,0)
D4#3,##22.9
[#3<1](D4#3,##20.9)
D6,#2,N85,#26,#3
[#2<>1](D9,0)
D1O#26'T'
D4##22.9,#3
D4##22.1,"SAN SANG"
D9,1`,['Kết quả kiểm tra','Vị trí hạ cần kiểm tra']);
add(78,'Tiếp tục',`${openPond}
[##22.5<>0|##24.3<>0|##20.2=0|##22.7<>0|##20.10<>"ON"](D9,"LOCK")
D6,#3,N77,#1
[#3<>1](D9,"LOCK")
[#2<>##20.1](D9,"STALE")
D4##20.10,"OFF"
D4##20.1,#2+1
D4##22.6,1
D9,"OK"`,['Phiên bản','Đã kiểm tra']);
add(79,'Dừng hai động cơ',`${openPond}
D4##20.10,"ON"
D1O#25.1'0'O#25.2'0'
D4##24,"0,0,1"
[##22.7=0](D4##22.1,"TAM DUNG")
D4##23.3,1
D4##20.1,##20.1+1
D4##22.6,1`);

group(80,'Cho ăn · Lịch và bảo vệ','Tính mốc rải và kiểm tra động cơ độc lập với HTTP');
// N76 requires whole-minute boundaries. Only those boundaries and T−40 need a scheduling task.
add(80,'Đồng hồ từng ao',`${openPond}
D4#2,#1+91
L(
  W0.2
  [##24.3>0|##24.1>0&#3<>#904](D6N82,#1)
  [#3<>#904|##22.6=1](
    D4#3,#904
    D4#4,#911*3600+#912*60+#913
    D4#5,##20.7
    [#4>=#5&##20.5>0](D4#5,#4+##20.5-((#4-##20.7)%##20.5))
    [#5>=##20.8](D4#5,##20.7)
    D4##22.8,#5
    [#6<>#3&##22.7=0&##22.5=0&##20.10="OFF"&##20.2>0](
      D4#6,#3
      [#4%60=0|#5-#4=40](D6N81,#1,#4,#5)
    )
  )
  [##22.6=1|#904-#7>=40](
    [N#2<>"RUNNING"](D4#7,#904 D4##22.6,0 D5N#2)
  )
)`,['Chương trình gửi','Giây kiểm tra','Giờ hiện tại','Mốc rải kế','Giây xét lịch','Lần gửi cuối']);
add(81,'Chọn rải hoặc kéo nhá',`${openPond}
[##22.5<>0|##22.7<>0|##20.10<>"OFF"|##20.2<1](D8)
[#2>=##20.7&#2<##20.8&(#2-##20.7)%##20.5=0](
  D4##22.5,1
  D5N89,#1,##20.2,##20.3,##20.4
  D8
)
[#3-#2=40&##22.2>=##20.6&##22.3>0&#904-##22.3>=##21.4](
  D4##22.2,0
  D4##22.5,1
  D4##23.4,#904
  D5N84,#1,##20.9,##20.1
)`,['Giây trong ngày','Mốc kế']);
add(82,'Giám sát khi chạy và khi dừng',`${openPond}
[##24.3>0](
  D6,#2,N88,#1,0,0
  [#2=1](D4##24.3,0 D8)
  [#2<0|##24.3>=20](D6N83,#1 D8)
  D4##24.3,##24.3+1
  D8
)
D6,#2,N88,#1,##24.1,##24.2
[##24.1>0&##20.10="OFF"&#2<>1](D6N83,#1)`,['Kết quả U267']);
add(83,'Ngắt và khóa ao lỗi',`${openPond}
D1O#25.1'0'O#25.2'0'
D4##24,"0,0,0"
D4##23.3,1
D4##22.7,1
D4##22.1,"LOI"
D4##22.6,1`);

group(84,'Cho ăn · Kéo nhá U567','STEP1 lên HOME và hạ về vị trí cài đặt');
const trayFail='D6N87,#1 D8';
add(84,'Kéo, giữ chụp và hạ',`${openPond}
[##22.5<>1|##22.7<>0](D8)
[#2<>##20.9](D4##22.5,0 D8)
D6,#4,N85,#26,##22.9
[#4<>1|##22.9<1](${trayFail})
[##20.10<>"OFF"|#3<>##20.1](D4##22.5,0 D8)
D4##23.3,1
D4##22.1,"GOHOME"
D4##22.6,1
D1O#26'GOHOME'
D6,#4,N86,#26,0,32,##23.4+9
[#4<>1](${trayFail})
W1
D6,#4,N85,#26,0
[#4<>1](${trayFail})
[##20.10="OFF"&#3=##20.1&#904-##23.4<=11](
  D4##22.1,"CHUP"
  D4##22.6,1
  D4##23,#904","#3",0,"##23.4
  D5N96,#1,##23.1,##22.4
  W20
)
D6,#4,N85,#26,0
[#4<>1](${trayFail})
D4##22.1,"HA NHA"
D4##22.6,1
D4O#26,#2
D6,#4,N86,#26,#2,24,##23.4+39
[#4<>1](${trayFail})
D4##22.9,#2
D4##22.1,"SAN SANG"
D4##22.5,0
D4##22.6,1`,['Vị trí hạ','Phiên bản','Đã tới vị trí']);
add(85,'Đã dừng đúng vị trí',`D4#3,I#1
D4#4,O#1
[#3="STOPPED"&#4=#2"/"#2](D9,1)
D9,0`,['Vị trí','Trạng thái','Bộ đếm và đích'])[0].l_natural='Số U567';
add(86,'Đợi hành trình có giới hạn',`L#3(
  W0.25
  D6,#5,N85,#1,#2
  [#5=1](D9,1)
  [#904>=#4](D9,0)
)
D9,0`,['Vị trí','Số lần thử','Hạn cuối','Đã tới vị trí'])[0].l_natural='Số U567';
add(87,'Dừng do lỗi hành trình',`${openPond}
D1O#26'STOP'
D6N83,#1`);

group(88,'Cho ăn · Rải U267','Kênh 1 đẩy cám, kênh 2 đĩa rải');
add(88,'Kiểm tra hai kênh',`${openPond}
D6,#4,N91,#25,1,#2
D6,#5,N91,#25,2,#3
[#4<0|#5<0](D9,-1)
[#4=1&#5=1](D9,1)
D9,0`,['Mức đẩy','Mức đĩa','Đẩy đã đạt','Đĩa đã đạt']);
// D7,2 leaves the test and the single-pass block. A manual pause has its own stop check.
add(89,'Lấy đà, đẩy cám và rải vét',`${openPond}
[##22.5<>1|##22.7<>0](D8)
[#2<1|#2<>##20.2|#3<>##20.3|#4<>##20.4](D4##22.5,0 D8)
L1(
  D6,#5,N88,#1,0,0
  [#5<>1|##20.10="ON"](D7,2)
  D4##22.1,"LAY DA"
  D4##22.6,1
  D6,#5,N90,#1,2,#4
  [#5<>1](D7,2)
  W2
  D6,#5,N88,#1,0,#4
  [#5<>1|##20.10="ON"](D7,2)
  D4##22.1,"CAP CAM"
  D4##22.6,1
  D6,#5,N90,#1,1,#3
  [#5<>1|##20.10="ON"](D7,2)
  D4##24,#3","#4",0"
  L#2(W1 [##20.10="ON"|##22.7<>0](D7,3))
  D4##24.1,0
  D6,#5,N90,#1,1,0
  [#5<>1](D7,2)
  D4##22.3,#904
  D4##22.1,"RAI VET"
  W3
  D6,#5,N90,#1,2,0
  [#5<>1](D7,2)
  D6,#5,N88,#1,0,0
  [#5<>1|##20.10="ON"](D7,2)
  D4##24.2,0
  D4##22.4,#2
  D4##22.2,##22.2+1
  D4##22.5,0
  D4##22.1,"SAN SANG"
  D4##22.6,1
  D8
)
[##20.10="OFF"&##22.7=0](D6N83,#1)
D4##22.5,0`,['Giây rải','Mức đẩy','Mức đĩa','Kết quả U267']);
add(90,'Đặt mức và chờ ổn định',`${openPond}
[##22.5<>1|##20.10<>"OFF"|##22.7<>0](D9,0)
[#2<>1&#2<>2|#3<>0&#3<45|#3>100](D9,0)
D4O#25.#2,#3
L20(
  W0.2
  D6,#4,N91,#25,#2,#3
  [#4<>0](D9,#4)
  [##20.10="ON"|##22.7=1](D9,0)
)
D9,0`,['Kênh','Mức đặt','Kết quả']);
add(91,'Đọc núm, sai số một mức',`D4#4,O#1.#2
[#4.1=""|#4.1="NA"|#4.1<0|#4.1>100|#4.2<>"IDLE"&#4.2<>"MOVING"](D9,-1)
[#4.2="IDLE"&#4.1>=#3-1&#4.1<=#3+1](D9,1)
D9,0`,['Kênh','Mức đặt','Phản hồi núm'])[0].l_natural='Số U267';

group(72,'Cho ăn · Kết quả Vision','ROSA lưu lịch sử rồi gửi dư, kích thước và bệnh');
for(const i of ponds){
  const defs=add(71+i,'Ao '+i+' · Nhận ba số',`[#1=""|#2=""|#3=""|#4<>""](D9,"IGNORE")
D6,#4,N97,${i},#1,#2,#3
D9,#4`,['Kích thước','Bệnh','Kết quả'],true,true);
  defs[0].l_natural='Thức ăn dư';
}
add(97,'Lọc kết quả trùng và quá hạn',`${openPond}
[##22.7<>0|##23.3<>0|##23.1<=0|##20.10<>"OFF"|##23.2<>##20.1](D9,"IGNORE")
[#904<##23.1|#904-##23.1>=90](D9,"IGNORE")
[#2<0|#2>3|#3<1|#3>999|#4<0|#4>3|#2%1<>0|#3%1<>0|#4%1<>0](D9,"INVALID")
D4##23.3,1
[#4<>0|#2=1|##20.2=0|##22.3<=0](D9,"HOLD")
D6,#5,N98,#1,#2
D9,#5`,['Thức ăn dư','Kích thước','Bệnh','Kết quả']);
add(98,'Tăng hoặc giảm một bước',`${openPond}
D4#3,##20.2
[#2=0](D4#3,#3+##21.3)(D4#3,#3-##21.3)
[#3<##21.1](D4#3,##21.1)
[#3>##21.2](D4#3,##21.2)
[#3=##20.2|##23.2<>##20.1|##20.10<>"OFF"](D9,"HOLD")
D4##20.2,#3
D4##20.1,##20.1+1
[#3=0](D4##22.2,0)
D4##22.6,1
D9,"OK"`,['Thức ăn dư','Giây mới']);

group(92,'Cho ăn · Kết nối ROSA','Gửi độc lập với lịch rải');
for(const i of ponds)add(91+i,'Ao '+i+' · Gửi trạng thái','D6N99,'+i,[],true);
add(96,'Yêu cầu chụp một lần',`${openPond}
[##23.3=0&#2=##23.1&#904-#2<3&##27<>""](
  D23,##27,,#2,#3
)`,['Lúc chụp','Giây đã rải']);
const fields={T:'20.2',feed:'20.3',scatter:'20.4',period:'20.5',N:'20.6',start:'20.7',end:'20.8',down:'20.9',
  downMax:'21.5',min:'21.1',max:'21.2',step:'21.3',rest:'21.4',count:'22.2',next:'22.8',state:'22.1',stop:'20.10',rev:'20.1'};
const payload=Object.entries(fields).map(([key,ref])=>'"P"#1"_'+key+'="##'+ref).join(',');
add(99,'Trạng thái và cài đặt',`${openPond}
[#803=""](D8)
D4#2,"FEED1"
[##22.7=1](D4#2,"FAULT")
D23,#803,,"telemetry",${payload},"P"#1"_ready="#2`,['Trạng thái IO']);
fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
