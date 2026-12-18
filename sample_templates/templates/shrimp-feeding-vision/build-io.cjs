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
  v(202,'Ưu tiên chỉnh tay','Giữ cài đặt tay tới lần chụp kế');
  v(203,'Lượt đang rải','Thời điểm bật hai kênh, 0 khi đã tắt');
  variable(803+pond,'Ao '+pond+' · Gọi chụp','Cài tại IO với khóa backend riêng cho /bw/<IOID>/nha-0'+pond);
}
let current;
function group(io_group_id,io_group,io_group_desc){
  current={io_group_id,io_group,io_group_desc,io_n_list:[]};
  data.io_programs.push(current);
}
const pointers=['Địa chỉ cài đặt','Địa chỉ giới hạn','Địa chỉ vận hành','Địa chỉ ưu tiên tay',
  'Địa chỉ động cơ','Số U267','Số U567','Địa chỉ gọi chụp'];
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
D9,#2+1101,#2+1102,#2+201,#2+202,#2+203,#1+120,#1+130,#1+803`,['Độ dời ô nhớ']);
add(62,'Khởi tạo và kiểm tra',`${map}
[##20=""](
  D4#2,1900+#1*100
  D4##20,"1,17,60,70,300,4,21600,64800,"#2",ON"
)
[##21=""](D4##21,"0,22,1,180,6000")
D4##22,"TAM DUNG,0,0,0,0,1,0,0,0"
D4##23,0
D4##24,0
[##20.10="OFF"](
  D6,#3,N77,#1
  [#3<>1](D4##20.10,"ON" D4##22.1,"KIEM TRA")
)`,['Độ sâu mẫu','Kết quả kiểm tra']);

group(63,'Cho ăn · Điều khiển','N63 nhận lệnh từ dashboard');
const settings=['Giây rải','Mức đẩy','Mức đĩa','Chu kỳ','Số lượt','Mở','Đóng','Độ sâu'];
add(63,'Lệnh từ ROSA',`${entry}
[#2="STOP"](D6N79,#1 D9,"OK")
[##22.1=""|##22.7<>0](D9,"LOCK")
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
[##22.5<>0|##20.2=0|##20.10<>"ON"](D9,"LOCK")
D6,#12,N77,#1
[#12<>1](D9,"LOCK")
[#3<>##20.1](D9,"STALE")
D4##20.10,"OFF"
D4##20.1,#3+1
D4##22.6,1
D9,"OK"`,['Lệnh','Phiên bản',...settings,'Phiên bản mới hoặc kết quả kiểm tra'],false,true);
add(77,'Kiểm tra trước khi chạy',`${map}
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
add(79,'Tạm dừng',`${map}
D4##20.10,"ON"
D4##23,1
D4##20.1,##20.1+1
D4#2,##24
D6N90,#1
[#2>0](D4##22.5,0)
[##22.7=0](D4##22.1,"TAM DUNG")
D4##22.6,1`,['Lượt bị ngắt']);

group(80,'Cho ăn · Lịch và bảo vệ','Một đồng hồ cho mỗi ao');
add(80,'Lịch rải và đọc nhá',`${map}
D6N62,#1
L(
  W0.2
  [#2<>#904](
    D4#2,#904
    D4#3,#911*3600+#912*60+#913
    D4##22.8,##20.7
    [#3>=##20.7&#3<##20.8&##20.5>0](
      D4#4,(#3-##20.7)%##20.5
      D4#5,#3+##20.5-#4
      [#5<##20.8](D4##22.8,#5)
      [##20.10="OFF"&##20.2>0&##22.5=0&##22.7=0](
        [#4=0](D4##22.5,1 D5N89,#1,##20.2,##20.3,##20.4)
        [##22.8-#3=40&##22.2>=##20.6&#2-##22.3>=##21.4](
          D4##22.2,0 D4##22.5,1 D5N84,#1,##20.9,##20.1
        )
      )
    )
    [##22.6=1|#2-#6>=40](D4#6,#2 D4##22.6,0 D5N92,#1)
  )
)`,['Giây hiện tại','Giây trong ngày','Giây trong chu kỳ','Mốc kế','Lần gửi cuối']);
add(82,'Theo dõi U267 trong lúc rải',`${map}
L(
  D6,#5,N88,#1,#2,#3
  [##24<>#4](D8)
  [#5<>1](D6N83,#1 D8)
  W1
)`,['Mức đẩy','Mức đĩa','Lượt đang rải','Phản hồi']);
add(83,'Ngắt và khóa ao lỗi',`${map}
D4##24,0
D1O#25.1'0'O#25.2'0'
D4##22.7,1
D4##22.1,"LOI"
D4##22.6,1`);

group(84,'Cho ăn · Kéo nhá U567','STEP1 lên HOME và hạ về vị trí cài đặt');
const trayFail='D6N87,#1 D8';
add(84,'Kéo, giữ chụp và hạ',`${map}
[##22.5<>1|##22.7<>0](D8)
[#2<>##20.9](D4##22.5,0 D8)
D6,#4,N85,#26,##22.9
[#4<>1|##22.9<1](${trayFail})
[##20.10<>"OFF"|#3<>##20.1](D4##22.5,0 D8)
D4#5,#904
D4##22.1,"GOHOME"
D4##22.6,1
D1O#26'GOHOME'
D6,#4,N86,#26,0,32,#5+9
[#4<>1](${trayFail})
W1
D6,#4,N85,#26,0
[#4<>1](${trayFail})
[##20.10="OFF"&#3=##20.1&#904-#5<=11](
  D4##22.1,"CHUP"
  D4##22.6,1
  D4##23,0
  D5N92,#1,#904,##22.4
  W20
)
D6,#4,N85,#26,0
[#4<>1](${trayFail})
D4##22.1,"HA NHA"
D4##22.6,1
D4O#26,#2
D6,#4,N86,#26,#2,24,#5+39
[#4<>1](${trayFail})
D4##22.9,#2
D4##22.1,"SAN SANG"
D4##22.5,0
D4##22.6,1`,['Vị trí hạ','Phiên bản','Đã tới vị trí','Lúc kéo nhá']);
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
add(87,'Dừng do lỗi hành trình',`${map}
D1O#26'STOP'
D6N83,#1`);

group(88,'Cho ăn · Rải U267','Kênh 1 đẩy cám, kênh 2 đĩa rải');
add(88,'Xác nhận hai kênh',`${map}
L20(
  D6,#4,N91,#25,1,#2
  D6,#5,N91,#25,2,#3
  [#4<0|#5<0](D9,0)
  [#4=1&#5=1](D9,1)
  W0.2
)
D9,0`,['Mức đẩy','Mức đĩa','Phản hồi đẩy','Phản hồi đĩa']);
add(89,'Rải trong thời gian cài đặt',`${map}
D6,#5,N88,#1,0,0
[##20.10<>"OFF"|##22.7<>0](D4##22.5,0 D8)
[#5<>1](D6N83,#1 D8)
D4#5,#904
D4##24,#5
D4##22.1,"DANG RAI"
D4##22.6,1
D4O#25.2,#4
D4O#25.1,#3
D5N82,#1,#3,#4,#5
W#2
[##24<>#5](D8)
D4##22.3,#904
D6N90,#1
D4##22.5,0
[##22.7=1|##20.10="ON"](D8)
D4##22.4,#2
D4##22.2,##22.2+1
D4##22.1,"SAN SANG"
D4##22.6,1`,['Giây rải','Mức đẩy','Mức đĩa','Kiểm tra và thời điểm bật']);
add(90,'Tắt cả hai kênh',`${map}
D4##24,0
D1O#25.1'0'O#25.2'0'
D6,#2,N88,#1,0,0
[#2<>1](D6N83,#1)`,['Đã dừng']);
add(91,'Đọc núm, sai số một mức',`D4#4,O#1.#2
[#4.1=""|#4.1="NA"|#4.1<0|#4.1>100|#4.2<>"IDLE"&#4.2<>"MOVING"](D9,-1)
[#4.2="IDLE"&#4.1>=#3-1&#4.1<=#3+1](D9,1)
D9,0`,['Kênh','Mức đặt','Phản hồi núm'])[0].l_natural='Số U267';

group(72,'Cho ăn · Kết quả Vision','N72 nhận số ao, thức ăn dư, kích thước và bệnh');
add(72,'Chỉnh liều theo kết quả',`[#4=""](D9,"INVALID")
${entry}
[##20.10<>"OFF"|##22.7=1|##23=1|##20.2=0|#4<>0|#2=1](D9,"HOLD")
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
  downMax:'21.5',min:'21.1',max:'21.2',step:'21.3',rest:'21.4',count:'22.2',next:'22.8',state:'22.1',stop:'20.10',rev:'20.1'};
const payload=Object.entries(fields).map(([key,ref])=>'"P"#1"_'+key+'="##'+ref).join(',');
add(92,'Gửi trạng thái hoặc gọi chụp',`${map}
[#2>0](
  [##27<>""](D23,##27,,#2,#3)
  D8
)
[#803=""](D8)
D4#4,"FEED1"
[##22.7=1](D4#4,"FAULT")
D23,#803,,"telemetry",${payload},"P"#1"_ready="#4`,['Lúc chụp','Giây đã rải','Trạng thái IO']);
fs.writeFileSync(file,JSON.stringify(data,null,2)+'\n');
