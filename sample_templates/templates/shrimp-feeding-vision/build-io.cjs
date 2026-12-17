// The same V-logic is loaded by IOeasy and by the offline IO Pro interpreter tests.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const file=path.join(__dirname,'shrimp-feeding-vision.iodata');
const samples=JSON.parse(fs.readFileSync(file,'utf8'));
const group=samples.io_programs[0];
const helpers=[60,64,65,68,69,70,71];
group.io_n_list=group.io_n_list.filter(x=>helpers.includes(+x.n_id));
group.io_group='Cho tôm ăn · 4 ao';
samples.io_objects=[{ob_id:60,ob_name:'ROSA · trạng thái máy rải',ob_type:'variable',ob_content:'#803',ob_value:'https://rosa.technology/api/<<sessionid>>/<<syncid>>',ob_desc:'',ob_state:1}];
const add=(id,name,code,reply=false)=>{
  const n_content=code.trim().split('\n').map(s=>s.trim()).filter(Boolean).join('\n');
  if(n_content.length>3800)throw Error('N'+id+' oversized');
  group.io_n_list.push({n_id:String(id),n_name:name,n_mode:'1',n_returncm:reply,n_disabledcm:false,n_content,n_natural:'',n_local_def:[]});
};
const ponds=[1,2,3,4];
add(63,'Lệnh theo ao',ponds.map(i=>
  '[#1='+i+'](D6,#20,N'+(75+i)+',#2,#3,#4,#5,#6,#7,#8,#9,#10,#11,#12 D9#20)'
).join('\n')+'\nD9"INVALID"',true);
for(const i of ponds){
  const j=i-1;
  const m=k=>'#'+(201+20*j+k);
  const c='#'+(1101+20*j), lim='#'+(1102+20*j);
  const [armed,count,last,state,slot,pre,ready,base,dirty,checkingStop,lock,used,next,fail,runningLevels,boot,lastT,ver,attempt,goal]=Array.from({length:20},(_,k)=>m(k));
  const F='O'+(120+i)+'.1',S='O'+(120+i)+'.2',O='O'+(130+i),I='I'+(130+i);
  const n=(k)=>'N'+(k+j), label=' · Ao 0'+i;
  const closeFeed="D1"+F+"'0'"+S+"'0'";
  const trip=`${closeFeed} D4${fail},1 D4${state},"LOI" D4${dirty},1 D4${runningLevels},0 D4${checkingStop},0`;
  const fault=trip+' D8';
  // U267 returns knob position, motion status and 4–20 mA input, independently per channel.
  const invalid=x=>`${x}.1=""|${x}.1="NA"|${x}.1<0|${x}.1>100|${x}.2<>"IDLE"&${x}.2<>"MOVING"`;
  const atRest=x=>`${x}.2="IDLE"&${x}.1<=1`;
  const readBoth=`D4#13,${F} D4#14,${S}`;
  const bothRest=`${atRest('#13')}&${atRest('#14')}`;
  const badRead=`${invalid('#13')}|${invalid('#14')}`;
  const notRest=x=>`${x}.1=""|${x}.1="NA"|${x}.1<0|${x}.1>1|${x}.2<>"IDLE"`;
  const checkRest=onError=>`${readBoth}
    [${notRest('#13')}|${notRest('#14')}](${onError})`;
  // c: revision,seconds,feed,scatter,period,N,start,end,down,stop
  // lim: minimum,maximum,step,rest,maximum absolute down pulse
  add(76+j,'Cấu hình và khóa'+label,`
    [#1="ARM"](
      [${armed}=1|${fail}=1|#2<>"CHECKED"](D9"INVALID")
      [${lim}.1=""|${lim}.1<0|${lim}.2<${lim}.1|${lim}.2>600|${lim}.3<1|${lim}.4<0|${lim}.5<1|${lim}.5>999999](D9"INVALID")
      [${c}.1<1|${c}.2=""|${c}.2<${lim}.1|${c}.2>${lim}.2|${c}.3<45|${c}.3>100|${c}.4<45|${c}.4>100](D9"INVALID")
      [${c}.5<60|${c}.5>86400|${c}.5%60<>0|${c}.6<1|${c}.6>1440|${c}.7<0|${c}.8<=${c}.7|${c}.8>86400](D9"INVALID")
      [${c}.9<1|${c}.9>${lim}.5|${c}.10<>"ON"&${c}.10<>"OFF"|${c}.5<${lim}.2+${lim}.4+42|${c}.5<${lim}.2+45](D9"INVALID")
      ${checkRest('D9"LOCK"')}
      D4#15,${O}
      [${I}<>"STOPPED"|#15<>${c}.9"/"${c}.9](D9"LOCK")
      D1${O}'T'
      D4${goal},${c}.9 D4${checkingStop},0 D4${runningLevels},0
      D4${armed},1 D4${count},0 D4${fail},0 D4${lock},0 D4${used},1 D4${state},"SAN SANG"
      D4${dirty},1 D5${n(80)} D9"OK"
    )
    [${armed}<>1](D9"LOCK")
    [#1="STOP"](
      D4${c}.10,"ON" D4${runningLevels},0 ${closeFeed}
      D4${checkingStop},1 D4${used},1 D4${c}.1,${c}.1+1
      D4${dirty},1 D9"OK"
    )
    [${fail}=1|#2<>${c}.1](D9"STALE")
    [#1="RESUME"](
      [${lock}=1|${checkingStop}<>0|${c}.2=0](D9"LOCK")
      D4${state},"SAN SANG"
      D4${c}.10,"OFF" D4${c}.1,${c}.1+1 D4${dirty},1 D9"OK"
    )
    [#1<>"SET"|#3=""|#3<${lim}.1|#3>${lim}.2|#4<45|#4>100|#5<45|#5>100](D9"INVALID")
    [#6<60|#6>86400|#6%60<>0|#7<1|#7>1440|#8<0|#9<=#8|#9>86400|#10<1|#10>${lim}.5](D9"INVALID")
    [#6<${lim}.2+${lim}.4+42|#6<${lim}.2+45|#8%60<>0|#9%60<>0](D9"INVALID")
    [#3%1<>0|#4%1<>0|#5%1<>0|#7%1<>0|#10%1<>0](D9"INVALID")
    D4${used},1 D4#15,${c}.1+1
    D4${c},#15","#3","#4","#5","#6","#7","#8","#9","#10","${c}.10
    [#3=0](D4${count},0)
    D4${dirty},1 D9"OK"
  `,true);
  // Each result program has exactly three numeric arguments. No camera identifiers on the bus.
  add(72+j,'Nhận dư, mm, bệnh'+label,`
    [${armed}<>1|${fail}=1|${used}<>0|${ready}<=0|${c}.10<>"OFF"|${base}<>${c}.1](D9"IGNORE")
    [#904<${ready}|#904-${ready}>=90|#1=""|#2=""|#3=""|#4<>""](D9"IGNORE")
    [#1<0|#1>3|#2<1|#2>999|#3<0|#3>3|#1%1<>0|#2%1<>0|#3%1<>0](D9"INVALID")
    D4${used},1 D4#5,${c}.2
    [#3<>0|#1=1|#5=0](D9"HOLD")
    [#1=0]([ ${last}<=0 ](D9"HOLD") D4#5,#5+${lim}.3)(D4#5,#5-${lim}.3)
    [#5<${lim}.1](D4#5,${lim}.1)
    [#5>${lim}.2](D4#5,${lim}.2)
    [#5=${c}.2|${base}<>${c}.1](D9"HOLD")
    D4${c}.2,#5 D4${c}.1,${c}.1+1
    [#5=0](D4${count},0)
    D4${dirty},1 D9"OK"
  `,true);
  // Clock is independent of both HTTP workers. Never replay a missed slot.
  // Poll the two knobs separately from the feed timer. Recheck after bus reads
  // because the timed dose or a manual STOP may have ended in the meantime.
  const drift=(x,k)=>`${x}.2<>"IDLE"|${x}.1<${k}-1|${x}.1>${k}+1`;
  add(80+j,'Lịch theo giờ tại ao'+label,`
    L(
      W0.2
      [${armed}<>1](D8)
      [${runningLevels}.1>0&#4<>#904](
        D4#4,#904
        ${readBoth}
        [${runningLevels}.1>0&${c}.10="OFF"](
          [${drift('#13',runningLevels+'.1')}|${drift('#14',runningLevels+'.2')}](${trip})
        )
      )
      [${checkingStop}>0](
        ${readBoth}
        [${badRead}](${trip})(
          [${bothRest}](D4${checkingStop},0)(
            D4${checkingStop},${checkingStop}+1
            [${checkingStop}>20](${trip})
          )
        )
      )
      D4#1,#911*3600+#912*60+#913
      D4#2,${c}.7
      [#1>=#2](D4#2,#1+${c}.5-((#1-${c}.7)%${c}.5))
      [#2>=${c}.8](D4#2,${c}.7)
      D4${next},#2
      [${fail}=0&${c}.10="OFF"&${c}.2>0](
        [#1>=${c}.7&#1<${c}.8&(#1-${c}.7)%${c}.5=0&${slot}<>#904](
          D4${slot},#904
          [${lock}=0](D4${lock},1 D5${n(88)},${c}.2,${c}.3,${c}.4)
        )
        [#2-#1=40&${pre}<>#904&${count}>=${c}.6](
          D4${pre},#904 D4${count},0 D4${dirty},1
          [${lock}=0&${last}>0&#904-${last}>=${lim}.4](
            D4${lock},1 D5${n(84)},${c}.9,${c}.1
          )
        )
      )
      [${dirty}=1|#904-#3>=40](
        [${n(92)}<>"RUNNING"](D4#3,#904 D4${dirty},0 D5${n(92)})
      )
    )
  `);
  // goal stores the last confirmed down position, independent of any new SET.
  // Start 40 s before the next slot. The hoist holds for 20 s from the API trigger.
  // Network and AI stay on separate workers. The descent has a separate timeout.
  const trayFault="D1"+O+"'STOP' "+fault;
  add(84+j,'Kéo nhá và hạ theo vị trí'+label,`
    [${armed}<>1|${lock}<>1|${fail}=1](D8)
    [${c}.10<>"OFF"|#1<>${c}.9|#2<>${c}.1](D4${lock},0 D8)
    D4#5,${O}
    [${I}<>"STOPPED"|${goal}<1|#5<>${goal}"/"${goal}](${trayFault})
    [${c}.10<>"OFF"|#2<>${c}.1](D4${lock},0 D8)
    D4${state},"GOHOME" D4${dirty},1 D4${used},1
    D1${O}'GOHOME'
    D4#3,0
    L(W0.25 D4#3,#3+1
      D4#4,${I} D4#5,${O}
      [#4="STOPPED"&#5="0/0"](D7,2)
      [#3>=32|#904-${pre}>=9](${trayFault})
    )
    W1
    D4#4,${I} D4#5,${O}
    [#4<>"STOPPED"|#5<>"0/0"](${trayFault})
    [${c}.10="OFF"&#2=${c}.1&#904-${pre}<=11](
      D4${state},"CHUP" D4${dirty},1 D4${ready},#904 D4${base},#2 D4${used},0
      D5${n(96)},${ready},${lastT}
      W20
    )
    D4#4,${I} D4#5,${O}
    [#4<>"STOPPED"|#5<>"0/0"](${trayFault})
    D4${state},"HA NHA" D4${dirty},1
    D4${O},#1
    D4#3,0
    L(W0.25 D4#3,#3+1
      D4#4,${I} D4#5,${O}
      [#4="STOPPED"&#5=#1"/"#1](D7,2)
      [#3>=24|#904-${pre}>=39](${trayFault})
    )
    D4${goal},#1 D4${state},"SAN SANG" D4${lock},0 D4${dirty},1
  `);
  // Check the reported actuator position. External motor interlocks remain necessary.
  const stop=`[${c}.10="ON"|${fail}=1](${closeFeed} D4${runningLevels},0 D4${lock},0 D4${dirty},1 D8)`;
  const settle=(port,k)=>`
    D4#11,0
    L(W0.2 D4#11,#11+1
      D4#10,${port}
      ${stop}
      [${invalid('#10')}](${fault})
      [#10.2="IDLE"&#10.1>=${k}-1&#10.1<=${k}+1](D7,2)
      [#11>=20](${fault})
    )`;
  add(88+j,'Đĩa rải và đẩy cám'+label,`
    [${armed}<>1|${lock}<>1|${fail}=1](D8)
    [#1<1|#1<>${c}.2|#2<>${c}.3|#3<>${c}.4](D4${lock},0 D8)
    ${stop}
    ${checkRest(fault)}
    ${stop}
    D4${state},"LAY DA" D4${dirty},1
    D4${S},#3
    ${settle(S,'#3')}
    W2 ${stop}
    ${readBoth}
    ${stop}
    [${badRead}](${fault})
    [#13.2<>"IDLE"|#13.1>1|#14.2<>"IDLE"|#14.1<#3-1|#14.1>#3+1](${fault})
    D4${state},"CAP CAM" D4${dirty},1
    D4${F},#2
    ${settle(F,'#2')}
    D4${runningLevels},#2","#3
    D4#12,0
    L(W1 ${stop} D4#12,#12+1 [#12>=#1](D7,2))
    D4${runningLevels},0 D1${F}'0'
    ${settle(F,'0')}
    D4${last},#904 D4${state},"RAI VET"
    W3 D1${S}'0'
    ${settle(S,'0')}
    ${checkRest(fault)}
    ${stop}
    D4${lastT},#1 D4${count},${count}+1
    D4${lock},0 D4${state},"SAN SANG" D4${dirty},1
  `);
  const fields={T:c+'.2',feed:c+'.3',scatter:c+'.4',period:c+'.5',N:c+'.6',start:c+'.7',end:c+'.8',down:c+'.9',downMax:lim+'.5',min:lim+'.1',max:lim+'.2',step:lim+'.3',rest:lim+'.4',count,next,state,stop:c+'.10',rev:c+'.1'};
  const fieldsText=Object.entries(fields).map(([k,v])=>'"P'+i+'_'+k+'="'+v).join(',');
  add(92+j,'Trạng thái ROSA'+label,`
    [${armed}<>1|#803=""](D8)
    D4#1,"FEED1" [${fail}=1](D4#1,"FAULT")
    D23,#803,,"telemetry",${fieldsText},"P${i}_ready="#1
  `);
  add(96+j,'Gọi ROSA chụp một lần'+label,`
    [${armed}=1&${used}=0&#1=${ready}&#904-#1<3&#${804+j}<>""](
      D23,#${804+j},,#1,#2
    )
  `);
}
group.io_n_list.sort((a,b)=>a.n_id-b.n_id);
fs.writeFileSync(file,JSON.stringify(samples,null,2)+'\n');
