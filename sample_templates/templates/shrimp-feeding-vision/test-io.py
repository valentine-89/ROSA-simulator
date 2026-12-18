"""Offline IO Pro host test. Uses the real interpreter, simulated time and bus, no physical IO."""
import json, os, re, shlex, subprocess, tempfile, threading, base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
ROOT=Path(__file__).resolve().parent
fw=Path.home()/'IO-luckfox'
client=Path.home()/'vsys-server-iot-control/ioeasy-server/server/core/vlogic-runtime.js'
template=ROOT/'shrimp-feeding-vision.iodata'
mode=os.environ.get('SHRIMP_TEST','normal')
src=(fw/'tests/host/test_vlogic_avr.c').read_text().split('static void run(')[0]
src=src.replace('char line[1024]', 'char line[8192]')
w=src.index('    static const char *const expected[]')
e=src.index('static void start',w)
src=src[:w]+r'''
    io_host_interface_status_t status=__real_io_host_interface_request_o(host,index,sub,payload,id);
    if(status!=IO_HOST_INTERFACE_STATUS_OK)return status;

    char data[80]="";
    ++requests;
    if(payload && *payload)fprintf(stderr,"BUS %u %u.%u=%s\n",(unsigned)(now-1780279200),index+101,sub,payload);
    if(index>=20 && index<=23 && sub<=2){
        int a=index-20;
        if(payload&&*payload)outputs[a][sub]=atoi(payload);
        if(!payload || !*payload)fprintf(stderr,"READ U267 %u.%u\n",index+101,sub);
        if(getenv("STALL"))strcpy(data,"NA,ADC_ERROR,NA");
        else snprintf(data,sizeof(data),"%d,IDLE,12.04",outputs[a][sub]);
    }else if(index>=30&&index<=33){
        int a=index-30;
        if(payload&&*payload){
            if(!strcmp(payload,"GOHOME")){if(a || !getenv("HOME_CLOSED"))pos[a]=0;}
            else if(strcmp(payload,"STOP") && strcmp(payload,"T"))pos[a]=atoi(payload);
        }
        if(!a && (!payload||!*payload))fprintf(stderr,"READ %u O131\n",(unsigned)(now-1780279200));
        if(!a && now>=1780279320 && now<=1780279350 && (getenv("STUCK")||getenv("RECOVER")))
            strcpy(data,"-437/-10000000");
        else snprintf(data,sizeof(data),"%d/%d",pos[a],pos[a]);
    }else assert(!"unexpected output");
    for(unsigned i=0;i<IO_io_host_in_stack_count;++i){
        io_host_interface_entry_t *r=&host->entries[i];
        if(r->state!=IO_HOST_ENTRY_EMPTY&&r->state!=IO_HOST_ENTRY_ACKED)continue;
        r->state=IO_HOST_ENTRY_READY;r->type=IO_HOST_FRAME_REPLY;r->trans_id=*id;
        strcpy(r->data,data);
        return status;
    }
    fprintf(stderr,"full %d at %u %u %u %u\n",index,*id,host->entries[0].state,host->entries[1].state,host->entries[2].state);abort();
}
io_host_interface_status_t __real_io_host_interface_request_i(io_host_interface_t*,io_u16_t,io_u8_t,const char*,io_u16_t*);
io_host_interface_status_t __wrap_io_host_interface_request_i(io_host_interface_t*,io_u16_t,io_u8_t,const char*,io_u16_t*);
io_host_interface_status_t __wrap_io_host_interface_request_i(
 io_host_interface_t *host,io_u16_t index,io_u8_t sub,const char *payload,io_u16_t *id){
    io_host_interface_status_t status=__real_io_host_interface_request_i(host,index,sub,payload,id);
    if(status!=IO_HOST_INTERFACE_STATUS_OK)return status;
    for(unsigned i=0;i<IO_io_host_in_stack_count;++i){
        io_host_interface_entry_t *r=&host->entries[i];
        if(r->state!=IO_HOST_ENTRY_EMPTY&&r->state!=IO_HOST_ENTRY_ACKED)continue;
        r->state=IO_HOST_ENTRY_READY;r->type=IO_HOST_FRAME_REPLY;r->trans_id=*id;
        if(index==30)fprintf(stderr,"READ %u I131\n",(unsigned)(now-1780279200));
        const int moving=index==30 && now>=1780279320 &&
            (getenv("STUCK") || (getenv("RECOVER") && now<1780279360) || (getenv("HOME_DELAY") && now<1780279350));
        strcpy(r->data,moving?"RUNNING":"STOPPED");
        return status;
    }
    fprintf(stderr,"full %d at %u %u %u %u\n",index,*id,host->entries[0].state,host->entries[1].state,host->entries[2].state);abort();
}
'''+src[e:]+r'''
int main(void){
 if(getenv("START_POS"))pos[0]=66;
 start(); scan(1);
 char buf[8192];
 while(fgets(buf,sizeof(buf),stdin)){
   buf[strcspn(buf,"\r\n")]=0;
   if(!buf[0])continue;
   if(buf[0]=='!'){int sec=atoi(buf+1);while(sec-->0){scan(1000);now++;}continue;}
   if(buf[0]=='+'){scan(atoi(buf+1));continue;}
   if(!strcmp(buf,"@POWER")){
     scan(1000);
     io_service_bootstrap_close(&svc);
     start();
     io_service_runtime_context_update_power_source_sample(&svc.runtime_context,12000u,1u);
     continue;
   }
   command(buf,NULL);
   for(int i=0;i<5000 && svc.core_runtime.delayed_response_flag;++i)scan(1);
   assert(!svc.core_runtime.delayed_response_flag);
   if(!strchr(buf,'='))fprintf(stderr,"%u %s -> %s\n",(unsigned)(now-1780279200),buf,reply);
 }
 return 0;
}
'''
src=r"""
#include <stdlib.h>
static int outputs[4][3],pos[4]={2000,2100,2200,2300};
"""+src+r"""
io_host_interface_status_t __wrap_io_host_interface_set_o(io_host_interface_t*,io_u16_t,io_u8_t,const char*);
io_host_interface_status_t __wrap_io_host_interface_set_o(io_host_interface_t *host,io_u16_t index,io_u8_t sub,const char *payload){
 (void)host;
 fprintf(stderr,"BUS %u %u.%u=%s\n",(unsigned)(now-1780279200),index+101,sub,payload);
 if(index>=20 && index<=23 && sub<=2)outputs[index-20][sub]=atoi(payload);
 else if(index>=30&&index<=33){
    if(!strcmp(payload,"GOHOME")){if(index!=30 || !getenv("HOME_CLOSED"))pos[index-30]=0;}
    else if(strcmp(payload,"STOP") && strcmp(payload,"T"))pos[index-30]=atoi(payload);
 }else abort();
 return IO_HOST_INTERFACE_STATUS_OK;
}
"""
def run(cmd,**kw):return subprocess.run(cmd,check=True,text=True,**kw)
def build(tmp):
    make=['make','-f','Makefile.host']
    run(make+['build/host/vlogic_avr'],cwd=fw,stdout=subprocess.DEVNULL)
    lines=subprocess.check_output(make+['-n','-W','tests/host/test_vlogic_avr.c','run-vlogic-avr'],cwd=fw,text=True).replace('\\\n',' ').splitlines()
    cc,ld=[shlex.split(x) for x in lines if 'test_vlogic_avr.' in x and x.startswith('cc ')]
    (tmp/'test.c').write_text(src)
    run(cc[:cc.index('-c')]+['-c',str(tmp/'test.c'),'-o',str(tmp/'test.o')],cwd=fw)
    replacements={'build/host/vlogic_avr':str(tmp/'test'),'build/host/tests/host/test_vlogic_avr.o':str(tmp/'test.o')}
    run([replacements.get(x,x) for x in ld]+['-Wl,--wrap=io_host_interface_request_i,--wrap=io_host_interface_set_o'],cwd=fw)
# Use the IOeasy restore command builder, including mode and delayed response flags.
def restore():
    return subprocess.check_output(['node','-e',"""
    const fs=require('fs'),vm=require('vm');
    const compactVlogicRuntimeSource=require(process.argv[1]).compactVlogicRuntimeSource;
    const src=fs.readFileSync(require('path').join(require('path').dirname(process.argv[1]),'restore-runner.js'),'utf8');
    const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
    const build=vm.runInNewContext(src.slice(src.indexOf('const normalizeText ='),src.indexOf('const extractHardwareResponse ='))+';buildWriteCommands',{compactVlogicRuntimeSource});
    const {commands,values}=build(data);
    for(const spec of [...commands,...values])console.log(spec.command);
    """,str(client),str(template)],text=True).splitlines()

def instructions(case):
    seq=[f'#803=http://127.0.0.1:{port}/api' if c.startswith('#803=') else c for c in installed]
    assert all('https:' not in cmd for cmd in seq)
    if case=='FRESH_RUN':
        seq+=['@POWER','!7','N63,1,"RESUME",1',f'#804=http://io:mock@127.0.0.1:{port}/bw/test/nha-01',
            '!1432','#201.2','!31','N72,1,0,82,0','!55','#1101','N63,1,"STOP",3','!6','@POWER','!7','#1101']
        return '\n'.join(seq)+'\n'
    if case in ['COLD','HOT']:
        seq+=['@POWER' if case=='COLD' else 'N61','!7','#1101','#1161','N61','!1','#1101','#1121','#1141','#1161',
            'N63,1,"SET",1,18,53,64,300,4,21600,64800,2000','!1','N63,1,"RESUME",2','!1','#1101']
        return '\n'.join(seq)+'\n'
    for j in range(4):
        seq.append(f'#{804+j}=http://io:mock@127.0.0.1:{port}/bw/test/nha-0{j+1}')
        seq.extend([f'#{1101+j*20}=1,17,60,70,120,1,32460,36000,{2000+j*100},OFF',
            f'#{1102+j*20}=0,22,1,8,6000'])
    if case=='OFFLINE':
        seq=[c for c in seq if not c.startswith('#804=')]
    if case=='LIMITS':
        seq=[c.replace('=1,17,','=1,1,') if c.startswith('#1101=') else c.replace('=1,17,','=1,22,') if c.startswith('#1121=') else c for c in seq]
    seq+=['@POWER','!7']
    if case in ['ONE_SECOND','SHORT','WINDOW','RESTART']:
        if case=='ONE_SECOND':
            seq+=['N63,1,"SET",1,1,58,68,120,1,32460,36000,2000','!58','#201.2']
        if case=='SHORT':
            seq+=[r'N63,1,"SET",1,17,60,70,60,1,32460,36000,2000','!155','#201.2']
        if case=='WINDOW':
            seq+=['N63,1,"SET",1,17,60,70,120,1,32460,32580,2000','!205','#201.2','#201.7']
        if case=='RESTART':
            seq+=['!58','N61','!30','#201.2','!111','#201.2']
        return '\n'.join(seq)+'\n'
    if case=='TRUST':
        return '\n'.join(seq+['!145','N72,1,2,86,0','N72,1,2,86,0','N72,2,1,85,0','N72,3,2,86,3','N72,5,2,86,0','N72,2,86,0','!2','#1101','#1121','#1141','#1161'])+'\n'
    if case=='LATE':
        seq+=['!194','N72,1,2,85,0','N72,2,0,85,1','N72,3,1,86,0','!31','N72,4,0,87,0','#1101','#1121','#1141','#1161']
        return '\n'.join(seq)+'\n'
    if case=='OFFLINE':
        return '\n'.join(seq+['!205','#1101','#201'])+'\n'
    if case=='LIMITS':
        return '\n'.join(seq+['!151','N72,1,3,85,0','N72,2,0,86,0','!53','#1101','#1121'])+'\n'
    if case=='INVALID':
        return '\n'.join(seq+['N63,5,"STOP",1','N63,1,"SET",2,17,60,70,120,1,32460,36000,2000',
            'N63,1,"SET",1,23,60,70,120,1,32460,36000,2000','N63,1,"SET",1,17,60,70,120,1,32460,36000,6001','#1101'])+'\n'
    read=['#201','#202','#201.2','#201.5','#1101']
    if case=='PAUSE':
        return '\n'.join(seq+['!58','N63,1,"STOP",1','!8',*read,'N63,1,"RESUME",2','!1',*read,'!128',*read])+'\n'
    if case=='STOP_TRAY':
        return '\n'.join(seq+['!118','N63,1,"STOP",1','!82',*read,'N72,1,2,85,0'])+'\n'
    if case=='RECOVER':
        return '\n'.join(seq+['!315',*read])+'\n'
    if case=='SET_RUNNING':
        return '\n'.join(seq+['!59','N63,1,"SET",1,15,52,68,120,1,32460,36000,2000','!128',*read])+'\n'
    if case in ['DEPTH','DEPTH_DURING']:
        at=110 if case=='DEPTH' else 125
        return '\n'.join(seq+['!'+str(at-7),'N63,1,"SET",1,17,51,69,120,1,32460,36000,2777','!'+str(291-at),'#201.5'])+'\n'
    if case in ['START_POS','HOME_DELAY']:
        return '\n'.join(seq+['!195',*read])+'\n'
    seq+=['#1101','!54',*read,'!78',*read,'!6',*read,'!28',*read,'N72,1,2,85,0','+100','N72,2,0,87,0','+100','N72,3,2,83,1','+100','N63,4,"SET",1,20,62,71,120,1,32460,36000,2600','+200','N72,4,2,85,0','+200','!9',*read,'#1121','#1141','#1161','!29',*read]
    return '\n'.join(seq)+'\n'

calls=[]
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        calls.append((self.path,b,self.headers.get('Authorization')))
        self.send_response(202 if self.path.startswith('/bw') else 200)
        self.end_headers()
        self.wfile.write(b'{"c1":"OK"}')
with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server, tempfile.TemporaryDirectory(prefix='shrimp-io-') as d:
    port=server.server_port
    threading.Thread(target=server.serve_forever,daemon=True).start()
    tmp=Path(d)
    build(tmp)
    installed=restore()
    assert 'N72^' in installed and 'N72:2' not in installed and 'N92:2' in installed
    assert not any(re.search(r'N(?:7[34579]|8[235679]|9[013-9])\b',cmd) for cmd in installed)
    cases=['ONE_SECOND','SHORT','WINDOW','RESTART','FRESH_RUN','COLD','HOT','OFFLINE','LATE','TRUST','LIMITS','INVALID',
           'normal','STUCK','STALL','SET_RUNNING','PAUSE','STOP_TRAY','RECOVER','HOME_CLOSED','START_POS','HOME_DELAY','DEPTH','DEPTH_DURING']
    for case in (cases if mode=='all' else [mode]):
        work=tmp/case
        work.mkdir()
        calls.clear()
        p=subprocess.run([str(tmp/'test')],input=instructions(case),cwd=work,capture_output=True,text=True,timeout=60,env={**os.environ,case:'1'})
        bus=p.stderr
        triggers=[row for row in calls if row[0].startswith('/bw/')]
        if os.getenv('SHOW'):print(bus[-3200:],triggers,[row for row in calls if row[0]=='/api'][:1])
        assert p.returncode==0,(p.stderr[-400:],p.returncode)
        assert 'READ U267' not in bus
        assert not any(v=='FAULT' for _,b,_ in calls for v in b.values())
        def run_times(motor=121):
            return [(int(at),int(channel),int(val)) for at,channel,val in re.findall(
                rf'BUS (\d+) {motor}\.([12])=(\d+)',bus) if int(at)>5]
        def cycle(at,seconds=17,feed=60,disc=70):
            return [(at,2,disc),(at,1,feed),(at+seconds,1,0),(at+seconds,2,0)]
        if case=='ONE_SECOND':
            assert run_times()==cycle(60,1,58,68) and '65 #201.2 -> 1' in bus,bus[-1000:]
        elif case=='SHORT':
            assert run_times()==cycle(60)+cycle(120) and '131.0=GOHOME' not in bus
            assert '162 #201.2 -> 2' in bus
        elif case=='WINDOW':
            assert run_times()==cycle(60) and '131.0=GOHOME' not in bus
            assert '212 #201.7 -> 32460' in bus
        elif case=='RESTART':
            assert run_times()==cycle(60)+cycle(180) and bus.count('131.0=T')==1
            assert '95 #201.2 -> 1' in bus and '206 #201.2 -> 1' in bus
        elif case=='FRESH_RUN':
            for when in (300,600,900,1200,1500):
                assert all(x in run_times() for x in cycle(when,18 if when==1500 else 17))
            assert '1439 #201.2 -> 4' in bus and 'BUS 1440 131.0=GOHOME' in bus and bus.count('GOHOME')==1
            assert 'BUS 1461 131.0=2000' in bus and 'BUS 1518 121.1=0' in bus
            assert len(triggers)==1 and triggers[0][1]=={'c1':1780280641,'c2':17}
            assert '1525 #1101 -> 3,18,60,70,300,4,21600,64800,2000,OFF' in bus
            assert '1538 #1101 -> 4,18,60,70,300,4,21600,64800,2000,ON' in bus
            assert not re.search(r'BUS \d+ (?:12|13)[234]\.',bus)
        elif case in ['COLD','HOT']:
            assert '7 #1101 -> 1,17,' in bus and '7 #1161 -> 1,17,' in bus
            for j in range(4):
                assert f'8 #{1101+j*20} -> 1,17,60,70,300,4,21600,64800,{2000+100*j},ON' in bus
                assert any(b.get(f'P{j+1}_T')==17 and b.get(f'P{j+1}_stop')=='ON' and b.get(f'P{j+1}_ready')=='FEED1' for u,b,h in calls if u=='/api')
            assert 'BUS 9 131.0=T' in bus and bus.count('BUS ')==1
            assert '10 #1101 -> 3,18,53,64,300,4,21600,64800,2000,OFF' in bus
            assert not triggers
        elif case=='TRUST':
            # Inject two direct commands. Only ROSA filters duplicate jobs.
            assert bus.count('152 N72,1,2,86,0 -> OK')==2 and '154 #1101 -> 3,15,' in bus
            assert bus.count(' -> INVALID')==2 and bus.count(' -> HOLD')==2
            assert all(f'154 #{addr} -> 1,17,' in bus for addr in (1121,1141,1161))
        elif case=='LATE':
            assert '201 N72,1,2,85,0 -> OK' in bus and '201 N72,2,0,85,1 -> HOLD' in bus
            assert '201 N72,3,1,86,0 -> HOLD' in bus and '232 N72,4,0,87,0 -> OK' in bus
            assert '232 #1101 -> 2,16,' in bus and '232 #1161 -> 2,18,' in bus and all('232 #'+str(x)+' -> 1,17,' in bus for x in [1121,1141])
            assert 'BUS 180 121.2=70' in bus and 'BUS 197 121.1=0' in bus
        elif case=='OFFLINE':
            assert len(triggers)==3 and not any(url.endswith('01') for url,b,h in triggers)
            assert 'BUS 141 131.0=2000' in bus and 'BUS 180 121.2=70' in bus and '212 #1101 -> 1,17,' in bus
        elif case=='LIMITS':
            assert '211 #1101 -> 2,0,' in bus and '211 #1121 -> 1,22,' in bus
            assert 'BUS 180 121.2=70' not in bus and 'BUS 180 122.2=70' in bus
        elif case=='INVALID':
            assert bus.count(' -> INVALID')==3 and ' -> STALE' in bus and '7 #1101 -> 1,17,60,70,' in bus
        elif case=='PAUSE':
            assert run_times()==cycle(60,5)+cycle(180)
            assert '73 #201.2 -> 0' in bus and '73 #201.5 -> 0' in bus
            assert '73 #201 -> TAM DUNG' in bus and '74 #1101 -> 3,17,60,70,120,1,32460,36000,2000,OFF' in bus
            assert '202 #201.2 -> 1' in bus
        elif case=='STOP_TRAY':
            assert 'BUS 125 121.1=0' in bus and 'BUS 125 121.2=0' in bus
            assert '207 #201 -> TAM DUNG' in bus and '207 N72,1,2,85,0 -> HOLD' in bus
            assert 'BUS 180 121.2=70' not in bus and 'BUS 141 131.0=2000' in bus
        elif case=='RECOVER':
            assert run_times()==cycle(60)+cycle(180)+cycle(300)
            assert 'BUS 150 131.0=-437' in bus and 'BUS 170 131.0=2000' in bus
            assert 'BUS 240 131.0=GOHOME' in bus and 'BUS 261 131.0=2000' in bus
            assert [b['c1'] for u,b,h in triggers if u.endswith('01')]==[1780279350,1780279441]
        elif case=='SET_RUNNING':
            assert '194 #201.5 -> 1780279380' in bus and 'BUS 77 121.1=0' in bus
            assert 'BUS 180 121.2=68' in bus and 'BUS 180 121.1=52' in bus
        elif case in ['START_POS','HOME_DELAY']:
            photo=150 if case=='HOME_DELAY' else 121
            assert '202 #201.5 -> 0' in bus and run_times()==cycle(60)+cycle(180)
            assert bus.count('131.0=GOHOME')==1 and bus.count('131.0=2000')==1
            assert f'BUS {photo+20} 131.0=2000' in bus
            assert [b for u,b,h in triggers if u.endswith('01')]==[{'c1':1780279200+photo,'c2':17}]
            assert all(121<=int(x)<=photo for x in re.findall(r'READ (\d+) [IO]131',bus))
        elif case in ['DEPTH','DEPTH_DURING']:
            first=2777 if case=='DEPTH' else 2000
            assert bus.count('131.0=GOHOME')==2 and f'BUS 141 131.0={first}' in bus
            assert 'BUS 261 131.0=2777' in bus and '291 #201.5 -> 0' in bus
            assert 'BUS 180 121.2=69' in bus and 'BUS 180 121.1=51' in bus
            assert any(b.get('P1_down')==2777 and b.get('P1_feed')==51 and b.get('P1_scatter')==69 for u,b,h in calls if u=='/api')
        if case not in ['normal','STUCK','HOME_CLOSED','STALL']:
            print(case,'OK',flush=True)
            continue
        assert '61 #1101 -> 1,17,' in bus
        assert '182 #1121 -> 2,18,' in bus and '182 #1141 -> 1,17,' in bus
        assert '182 #1161 -> 2,20,62,71,120,1,32460,36000,2600,OFF' in bus
        timeout=case in ('STUCK','HOME_CLOSED')
        reads=list(map(str,range(121,151))) if timeout else ['121']
        assert re.findall(r'READ (\d+) I131',bus)==reads
        if case!='STUCK':assert re.findall(r'READ (\d+) O131',bus)==reads+(['150'] if timeout else [])
        assert '173 N72,4,2,85,0 -> HOLD' in bus and '182 #1101 -> 2,16,' in bus
        for j in range(4):
            expected=cycle(60)+cycle(180,[16,18,17,20][j],62 if j==3 else 60,71 if j==3 else 70)
            assert run_times(121+j)==expected,run_times(121+j)
            assert f'BUS 5 {121+j}.1=0' in bus and f'BUS 5 {121+j}.2=0' in bus
            assert f'BUS 5 {131+j}.0=T' in bus and f'BUS 120 {131+j}.0=GOHOME' in bus
            if timeout and j==0:
                hold=-437 if case=='STUCK' else 2000
                assert f'BUS 150 131.0={hold}\n' in bus and '131.0=STOP' not in bus
                assert 'BUS 170 131.0=2000' in bus and '131.0=-10000000' not in bus
                assert any(b.get('P1_state')=='HOME TIMEOUT' and b.get('P1_stop')=='OFF' for u,b,h in calls if u=='/api')
            else:assert f'BUS 141 {131+j}.0={2000+j*100}' in bus
            assert any(b.get(f'P{j+1}_state')=='DANG RAI' for u,b,h in calls if u=='/api')
        assert {u for u,b,h in triggers}=={f'/bw/test/nha-0{i}' for i in range(1,5)},triggers
        assert len(triggers)==4,triggers
        for url,body,auth in triggers:
            at=150 if timeout and url.endswith('01') else 121
            assert body=={'c1':1780279200+at,'c2':17} and auth=='Basic '+base64.b64encode(b'io:mock').decode(),(url,body,auth)
        for i in range(1,5):
            assert any(b.get('c1')=='telemetry' and f'P{i}_rev' in b for u,b,h in calls if u=='/api')
        print(case, 'OK',len(triggers),'POST',len(calls),'HTTP total',flush=True)
    server.shutdown()
