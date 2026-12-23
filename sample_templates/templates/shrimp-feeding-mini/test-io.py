"""IO262 template regression on the IOeasy host interpreter. Mock bus and HTTP, not AVR execution."""
import time, json, os, re, shlex, subprocess, tempfile, threading, base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
ROOT=Path(__file__).resolve().parent
fw=Path.home()/'IO-luckfox'
client=Path.home()/'vsys-server-iot-control/ioeasy-server/server/core/vlogic-runtime.js'
template=ROOT/'shrimp-feeding-mini.iodata'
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
    if(index==0 && sub<=2){
        int a=0;
        if(payload&&*payload)outputs[a][sub]=atoi(payload);
        if(!payload || !*payload)fprintf(stderr,"READ U267 %u.%u\n",index+101,sub);
        if(getenv("STALL"))strcpy(data,"NA,ADC_ERROR,NA");
        else snprintf(data,sizeof(data),"%d,IDLE,12.04",outputs[a][sub]);
    }else if(index==1){
        int a=0;
        if(payload&&*payload){
            if(!strcmp(payload,"GOHOME"))go_home();
            else if(!strcmp(payload,"SETHOME"))pos[a]=0;
            else if(strcmp(payload,"STOP") && strcmp(payload,"T"))pos[a]=atoi(payload);
        }
        if(!a && (!payload||!*payload))fprintf(stderr,"READ %u O102\n",(unsigned)(now-1780279200));
        if(getenv("NO_U567"))return status;  // No peripheral reply or DES event.
        snprintf(data,sizeof(data),"%d/%d",pos[a],pos[a]);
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
        if(index==1)fprintf(stderr,"READ %u I102\n",(unsigned)(now-1780279200));
        strcpy(r->data,"STOPPED");
        return status;
    }
    fprintf(stderr,"full %d at %u %u %u %u\n",index,*id,host->entries[0].state,host->entries[1].state,host->entries[2].state);abort();
}
'''+src[e:]+r'''
static void input(unsigned index,unsigned event){
  fprintf(stderr,"EVENT %u I%u-%u\n",(unsigned)(now-1780279200),index,event);
  assert(io_service_runtime_context_push_input_event(
      &svc.runtime_context,index,0,event,"STOPPED")==IO_RUNTIME_STATUS_OK);
}
static void go_home(void){
  if(!getenv("HOME_CLOSED")&&!getenv("EARLY"))pos[0]=0;
  if(getenv("NOISE"))other_at=now+1;
  if(getenv("EARLY"))input(102,1);  // Inject before W registers, while GOHOME is still being sent.
  else if(getenv("HOME_CLOSED"))immediate=1;
  else if(!getenv("STUCK")&&!getenv("TIMEOUT_SET")&&!getenv("NO_U567")&&!getenv("REPEAT"))
    home_at=now+(getenv("HOME_DELAY")?29:getenv("LATE_HOME")?31:getenv("NOISE")?6:1);
}
int main(void){
 if(getenv("START_POS"))pos[0]=66;
 start(); scan(1);
 char buf[8192];
 while(fgets(buf,sizeof(buf),stdin)){
   buf[strcspn(buf,"\r\n")]=0;
   if(!buf[0])continue;
   if(buf[0]=='!'){int sec=atoi(buf+1);while(sec-->0){
     if(other_at && now>=other_at){
       input(101,1);input(102,2);other_at=0;
     }
     if(home_at && now>=home_at){
       input(102,1);home_at=0;
     }
     for(int ms=0;ms<1000;ms+=10){
       if(immediate){input(102,1);immediate=0;}
       scan(10);
     }
     now++;
   }continue;}
   if(buf[0]=='~'){now+=atoi(buf+1);continue;}
   if(buf[0]=='+'){scan(atoi(buf+1));continue;}
   if(!strncmp(buf,"@POWER",6)){
     scan(1000);
     io_service_bootstrap_close(&svc);
     now+=atoi(buf+6);  // Clock moves while IO has no power.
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
static int outputs[1][3],pos[1]={2000};
static long home_at,other_at;
static int immediate;
static void go_home(void);
"""+src+r"""
io_host_interface_status_t __wrap_io_host_interface_set_o(io_host_interface_t*,io_u16_t,io_u8_t,const char*);
io_host_interface_status_t __wrap_io_host_interface_set_o(io_host_interface_t *host,io_u16_t index,io_u8_t sub,const char *payload){
 (void)host;
 fprintf(stderr,"BUS %u %u.%u=%s\n",(unsigned)(now-1780279200),index+101,sub,payload);
 if(index==0 && sub<=2)outputs[0][sub]=atoi(payload);
 else if(index==1){
    if(!strcmp(payload,"GOHOME"))go_home();
    else if(!strcmp(payload,"SETHOME"))pos[0]=0;
    else if(strcmp(payload,"STOP") && strcmp(payload,"T"))pos[0]=atoi(payload);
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
    seq=[f'#801=http://127.0.0.1:{port}/api' if c.startswith('#801=') else c for c in installed]
    assert all('https:' not in cmd for cmd in seq)
    assert not any(c.startswith('#802=') for c in seq)
    if case=='MANUAL_OFF':return seq+['@POWER','!10','N3,"READ"','!2','N3,"READ"','!30','N6,0,85,""','!65','#1001','#101']
    if case=='MANUAL_SET':
        return seq+['@POWER','!10','N3,"SET",19,60,70,300,4,1780268400,1780311600,2000','N3,"READ"','!24',
                    'N3,"SET",13,60,70,300,4,1780268400,1780311600,2000','!40','#1001.1','#101.3']
    if case=='FRESH':
        return seq+['@POWER','!7','#1001','#1002','!3','#101']
    if case=='FARM':
        return seq+['@POWER','!7','N3,"RESUME"','!1432','#101.2','!31','N6,0,82,"Nghi ngờ đốm trắng"','N6,0,82,"Nghi ngờ đốm trắng"','!55','#1001','N3,"STOP"','!6','@POWER','!7','#1001']
    seq+=['#1001=17,60,70,120,1,1780279260,1780282800,2000,OFF','#1002=0,22,1,6000,3','@POWER','!7']
    if case=='NEXT_DAY':return seq+['N3,"SET",17,60,70,120,1,1780279260,1780279380,2000','!210','~86183','!210','#1001.7']
    if case=='MOVE_CLOSE':return seq+['!80','N3,"SET",17,60,70,120,1,1780279260,1780279380,2000','!145','#1001.7']
    if case=='EARLY_DAY':return seq+['N3,"STOP"','!4','~75589','N3,"SET",17,60,70,120,1,1780268460,1780268580,2000','N3,"RESUME"','!230','#1001.7']
    if case=='ROLLOVER':return seq+['N3,"SET",17,60,70,3900,4,1780279260,1780290000,2000','!82','#101.5']
    if case=='MID_FEED':return seq+['!60','#101.3','N3,"SET",15,52,68,120,1,1780279260,1780282800,2000','!80','#101.3','!70']
    if case=='TIMEOUT_SET':return seq+['!158','N3,"SET",17,60,70,120,1,1780279260,1780282800,2790','!42']
    if case=='UNIX':return seq+['N3,"SET",17,60,70,3600,4,"0902",1780286400,2000','N3,"SET",17,60,70,3600,4,1780279320,1780286400,2000','!140','#1001.6','#101.5']
    if case=='CLOSE':return seq+['N3,"SET",17,60,70,120,1,1780279260,1780279380,2000','!210','#101.5']
    if case=='MISSING':return seq+['!140','N6,0,85','#1001.1']
    if case=='SHORT':return seq+['N3,"SET",17,60,70,60,1,1780279260,1780282800,2000','!155','#101.2']
    if case=='DAYS_OFF':return seq+['!88','@POWER17280000','!204','#1001.6','#1001.7']
    if case=='EXTEND':return seq+['N3,"SET",17,60,70,120,1,1780279260,1780279380,2000','!201',
                                  'N3,"SET",17,60,70,120,1,1780279260,1780282800,2000','!150','#101.5']
    if case=='POWER_ON':return seq+['!88','@POWER','!153','#101.2','!62','#1001.9']
    if case=='REOPEN':return seq+['!210','N3,"SET",17,60,70,120,1,1780279560,1780282800,2000','!180','#101.5']
    if case=='PAUSE':return seq+['!58','N3,"STOP"','!8','#101.2','#101.3','N3,"RESUME"','!139','#101.2']
    if case=='MANUAL_ON':return seq+['!59','N3,"READ"','!25','N3,"READ"','!28','#101.2','!70','#101']
    if case=='STOP_PHOTO':return seq+['!119','N3,"STOP"','!175','#101','#1001']
    if case=='STOP_IDLE':return seq+['!33','N3,"STOP"','!320','#101','#1001']
    if case=='STOP_WAIT':return seq+['!113','+800','N3,"STOP"','!65','#101']
    if case.startswith('REDUCE'):
        n=int(case[6:])
        return seq+[f'N3,"SET",17,60,70,120,1,1780279260,1780282800,2000,{n}','!145','#1002']+[
            cmd for _ in range(n+1) for cmd in ['N6,1,85,""','#1001.1']]
    if case=='STREAK':
        return seq+['!145']+[s for x in [0,0,0,1,1,1,1,0,1,2,3,0,0] for s in [f'N6,{x},85,"Nghi ngờ đốm trắng"','#1001.1']]
    if case=='LIMITS':return seq+['!145','N6,1,85,""','N6,2,85,"Nghi ngờ đốm trắng"','N6,2,85,""','N6,0,85,""','#1001']
    if case=='SET':return seq+['!59','N3,"SET",15,52,68,120,1,1780279260,1780282800,2755','!138','#1001','#1001.6']
    if case=='DURING':return seq+['!118','N3,"SET",15,52,68,120,1,1780279260,1780282800,2777','!20','N6,2,85,""','!135','#1001']
    if case=='ONE':return seq+['N3,"SET",1,58,68,120,1,1780279260,1780282800,2000','!58','#101.2']
    if case=='ZERO':return seq+['N3,"SET",0,60,70,120,1,1780279260,1780282800,2000','!200','#101.2']
    if case=='REPEAT':return seq+['!320','#101','#1001']
    if case=='LATE':return seq+['!181','N6,2,85,""','!130','#1001']
    return seq+['!166','N6,2,85,""','!35','#101','#1001']
calls=[]
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        calls.append((self.path,b,self.headers.get('Authorization')))
        if case=='OFFLINE' and b.get('c1')=='ai-count':return
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b'{"c1":"OK"}')
with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server, tempfile.TemporaryDirectory(prefix='shrimp-io-') as d:
    port=server.server_port
    threading.Thread(target=server.serve_forever,daemon=True).start()
    tmp=Path(d)
    build(tmp)
    installed=restore()
    assert all(len(c.encode())<792 for c in installed)
    n4=next(c for c in installed if c.startswith('N4='))
    assert '#914' not in n4 and '%' not in n4 and 'D4#1001' not in n4
    assert 'T#' not in n4 and '#904<#1001.6' in n4 and '#904>=#1001.7' in n4 and 'D4#101.5,#904+#1001.4' in n4
    assert not re.search(r'#(?:10|1009)\b',' '.join(c for c in installed if not c.startswith('N3=')))
    n5=next(c for c in installed if c.startswith('N5='))
    assert 'D4O102,"GOHOME"W30I102-1[#100>0]' in n5 and 'L30(' not in n5,n5
    assert n5.count('D4O102,"SETHOME"')==1 and '[#100>0](D4O102,"SETHOME"' in n5,n5
    assert n5.index('"SETHOME"')<n5.index('D5N8')<n5.index('W20D4O102,#1001.8'),n5
    assert n5.count("O102")==4 and n5.count("D5N8")==1 and 'W20D4O102,#1001.8' in n5,n5
    assert not re.search(r'#1(?![0-9])',n5),n5
    programs=[p for group in json.loads(template.read_text())['io_programs'] for p in group['io_n_list']]
    assert {int(p['n_id']):len(p['n_local_def']) for p in programs if p['n_local_def']}=={3:10,4:2,6:4,7:1}
    n6=next(c for c in installed if c.startswith('N6='))
    # AVR 4.5.1 compares an empty text register incorrectly with negative literals.
    assert '#103+0>0' in n6 and '#103+#1002.5>0' in n6
    n7=next(c for c in installed if c.startswith('N7='))
    assert n7.index('D4#1,#1001.1')<n7.index('D4#101.3,#1')<n7.index('D4O101.2')<n7.index('W#1')<n7.index('D1O101.1')
    assert not re.search(r'W#\d+\.', n7), 'AVR N7 wait needs a scalar'
    assert set(re.findall(r'^N(\d+)=','\n'.join(installed),re.M))==set('123456789')
    assert not any(re.search(r'D[56]N(?:4|5|7|8|9),',c) for c in installed)
    assert 'N3^' in installed and 'N6^' in installed and 'N9:2' in installed
    cases='normal FRESH UNIX NEXT_DAY MOVE_CLOSE EARLY_DAY ROLLOVER MID_FEED TIMEOUT_SET CLOSE MISSING MANUAL_OFF MANUAL_SET MANUAL_ON STOP_PHOTO STOP_IDLE FARM ONE STUCK NO_U567 REPEAT HOME_CLOSED HOME_DELAY NOISE LATE_HOME EARLY STOP_WAIT STALL SHORT DAYS_OFF EXTEND POWER_ON REOPEN PAUSE SET DURING REDUCE1 REDUCE2 REDUCE5 STREAK LIMITS LATE OFFLINE ZERO'.split()
    for case in (cases if mode=='all' else [mode]):
        work=tmp/case;work.mkdir();calls.clear()
        p=subprocess.run([str(tmp/'test')],input='\n'.join(instructions(case))+'\n',cwd=work,capture_output=True,text=True,timeout=60,env={**os.environ,case:'1'})
        time.sleep(.04)  # Finish HTTP handlers from this process before reusing the mock.
        bus=p.stderr
        assert all(u=='/api' for u,b,h in calls)
        triggers=[b for u,b,h in calls if b.get('c1')=='ai-count']
        def exposure(at,seconds=17):
            return {'c1':'ai-count','c2':'CAM01','c3':'ket-qua-nha','c4':1,'c5':seconds,'c6':1780279200+at}
        if os.getenv('SHOW'):print(bus[-1500:],triggers,[(b.get('state'),b.get('run')) for u,b,h in calls])
        assert p.returncode==0,(p.stderr[-400:],p.returncode)
        assert 'READ U267' not in bus
        assert not re.search(r'READ \d+ I102',bus),bus
        assert not re.search(r'READ \d+ O102',bus),bus
        tray_bus=[(int(at),cmd) for at,cmd in re.findall(r'BUS (\d+) 102\.0=(\S+)',bus) if int(at)>5]
        assert all(v in ('101','102') for v in re.findall(r'BUS \d+ (\d+)',bus))
        assert any(b.get('ready')=='MINI4' and 'down' in b and 'rev' not in b for u,b,h in calls if u=='/api'),calls[:2]
        motors=[tuple(map(int,r)) for r in re.findall(r'BUS (\d+) 101\.([12])=(\d+)',bus) if int(r[0])>5]
        def cycle(at,seconds=17,feed=60,disc=70):
            return [(at,2,disc),(at,1,feed),(at+seconds,1,0),(at+seconds,2,0)]
        def check_motors(expected):
            assert len(expected)==len(motors) and all(abs(a-b)<=1 and x==y for (a,*x),(b,*y) in zip(expected,motors)),motors
        runs=[b.get('run') for u,b,h in calls if b.get('ready')=='MINI4']
        assert runs and all(r in ('RUNNING','POLLING','IDLE') for r in runs),runs
        if case=='UNIX':
            check_motors(cycle(120))
            assert ' -> INVALID' in bus and '#1001.6 -> 1780279320' in bus and '#101.5 -> 1780282920' in bus,bus
            assert any(int(b.get('start',0))==1780279320 and int(b.get('next',0))==1780282920 and int(b['tz'])==7 and int(b['end'])==1780286400 for _,b,_ in calls)
        elif case=='NEXT_DAY':
            check_motors(cycle(60)+cycle(86460))
            assert not triggers and '#1001.7 -> 1780279380' in bus,bus
        elif case=='EARLY_DAY':
            check_motors([(7,1,0),(7,2,0)]+cycle(75660))
            assert not triggers and '#1001.7 -> 1780268580' in bus,bus
        elif case=='MOVE_CLOSE':
            check_motors(cycle(60))
            assert not triggers and '#1001.7 -> 1780279380' in bus,bus
        elif case=='ROLLOVER':
            check_motors(cycle(60))
            assert '#101.5 -> 1780283160' in bus,bus
        elif case=='MID_FEED':
            check_motors(cycle(60)+cycle(180,15,52,68))
            assert '67 #101.3 -> 17' in bus and bus.count('#101.3 -> 17')==2 and triggers==[exposure(121,15)],(bus,triggers)
        elif case=='TIMEOUT_SET':
            check_motors(cycle(60)+cycle(180))
            assert triggers==[exposure(150)] and tray_bus==[(120,'GOHOME'),(150,'SETHOME'),(170,'2790')],(bus,triggers)
        elif case=='CLOSE':
            check_motors(cycle(60))
            assert not triggers and '#101.5 -> 1780365660' in bus,bus
        elif case=='MISSING':
            assert 'N6,0,85 -> HOLD' in bus and '#1001.1 -> 17' in bus,bus
        elif case=='MANUAL_OFF':
            assert not motors and 'BUSY' in bus and ' -> HOLD' in bus,bus
            assert tray_bus==[(10,'T'),(10,'GOHOME'),(31,'2000')],tray_bus
            assert triggers==[exposure(11)],triggers
            assert '#101 -> TAM DUNG' in bus and '#1001 -> 17,60,70,300,4,1780268400,1780311600,2000,ON' in bus,bus
            assert all(b.get('stop')=='ON' for u,b,h in calls if b.get('ready')=='MINI4')
        elif case=='MANUAL_SET':
            assert not motors and triggers==[exposure(11,19)],(motors,triggers)
            assert '#101.3 -> 0' in bus and '#1001.1 -> 13' in bus,bus
            assert any(b.get('T')==19 and b.get('stop')=='ON' for _,b,_ in calls)
        elif case=='MANUAL_ON':
            assert 'BUSY' in bus and '119 #101.2 -> 1' in bus,bus
            assert triggers[0]==exposure(92) and tray_bus[:3]==[(91,'T'),(91,'GOHOME'),(112,'2000')],(triggers,tray_bus)
        elif case=='STOP_PHOTO':
            assert triggers==[exposure(121)],triggers
            assert tray_bus==[(120,'GOHOME'),(126,'2000')],tray_bus
            check_motors(cycle(60)+[(126,1,0),(126,2,0)])
            assert 'TAM DUNG' in bus and runs[-1]!='RUNNING'
        elif case=='STOP_IDLE':
            assert not triggers and tray_bus==[(40,'2000')] and runs[-1]!='RUNNING',bus
            check_motors([(40,1,0),(40,2,0)])
        elif case=='FRESH':
            assert '7 #1001 -> 17,60,70,300,4,1780268400,1780311600,2000,ON' in bus
            assert '10 #101 -> TAM DUNG' in bus and 'BUS ' not in bus
        elif case=='FARM':
            for when in (300,600,900,1200,1500):
                assert all(x in motors for x in cycle(when+7,18 if when==1500 else 17))
            assert '1439 #101.2 -> 4' in bus and 'BUS 1447 102.0=GOHOME' in bus and bus.count('GOHOME')==1
            assert 'BUS 1468 102.0=2000' in bus and triggers==[exposure(1448)]
            assert '1538 #1001 -> 18,60,70,300,4,1780268400,1780311600,2000,ON' in bus
        elif case=='REPEAT':
            # Two consecutive missed HOME events and no AI replies must not lock the pond.
            check_motors(cycle(60)+cycle(180)+cycle(300))
            assert tray_bus==[(120,'GOHOME'),(150,'SETHOME'),(170,'2000'),(240,'GOHOME'),(270,'SETHOME'),(290,'2000')],tray_bus
            assert triggers==[exposure(at) for at in (150,270)],triggers
            assert '#101 -> SAN SANG,1,17,0,' in bus and '#1001 -> 17,60,70,120,1,1780279260,1780282800,2000,OFF' in bus,bus
        elif case=='ONE':check_motors(cycle(60,1,58,68))
        elif case=='ZERO':assert not motors and not triggers
        elif case=='SHORT':
            check_motors(cycle(60)+cycle(120))
            assert not triggers
        elif case=='DAYS_OFF':
            check_motors(cycle(60)+[(17280100,1,0),(17280100,2,0)]+cycle(17280220))
            assert '#1001.6 -> 1780279260' in bus and '#1001.7 -> 1780282800' in bus,bus
        elif case=='EXTEND':
            check_motors(cycle(60)+cycle(328))
        elif case=='POWER_ON':
            check_motors(cycle(60)+[(100,1,0),(100,2,0)]+cycle(220))
            assert '#1001.9 -> OFF' in bus and '#101.2 -> 1' in bus and triggers==[exposure(281)],(bus,triggers)
        elif case=='REOPEN':
            check_motors(cycle(60)+cycle(180)+cycle(360))
            assert triggers==[exposure(121)],(bus,triggers)
        elif case=='PAUSE':
            check_motors(cycle(60,5)+cycle(193))
            assert '73 #101.3 -> 17' in bus and '73 #101.2 -> 0' in bus and '212 #101.2 -> 1' in bus
        elif case=='STOP_WAIT':
            assert not triggers and tray_bus==[(120,'GOHOME'),(120,'2000')] and '#101 -> TAM DUNG' in bus,bus
            assert not any(when>=180 for when,*_ in motors)
        elif case.startswith('REDUCE'):
            n=int(case[6:])
            assert f'#1002 -> 0,22,1,6000,{n}' in bus,bus
            assert any(str(b.get('L1'))==str(n) for _,b,_ in calls),calls
            assert [int(x) for x in re.findall(r'#1001\.1 -> (\d+)',bus)]==[17]*(n-1)+[16,15 if n==1 else 16],bus
        elif case=='STREAK':
            assert [int(x) for x in re.findall(r'#1001\.1 -> (\d+)',bus)]==[17,18,18,18,18,17,17,17,17,16,14,14,15],bus
        elif case=='LIMITS':
            assert bus.count(' -> HOLD')==2 and '#1001 -> 15,' in bus
        elif case=='LATE':
            check_motors(cycle(60)+cycle(180)+cycle(300,16))
        elif case in ('SET','DURING'):
            check_motors(cycle(60)+cycle(180,15,52,68))
            assert 'BUS 141 102.0='+('2755' if case=='SET' else '2777') in bus
            if case=='SET':assert '#1001.6 -> 1780279260' in bus and triggers==[exposure(121,15)],(bus,triggers)
            if case=='DURING':assert 'BUS 261 102.0=2777' in bus and ' -> HOLD' in bus
            assert any(b.get('feed')==52 and b.get('scatter')==68 and b.get('down') in (2755,2777) for u,b,h in calls if u=='/api')
        else:
            timeout=case in ('STUCK','LATE_HOME','EARLY','NO_U567')
            at=150 if timeout else {'HOME_DELAY':149,'NOISE':126,'HOME_CLOSED':120}.get(case,121)
            check_motors(cycle(60)+cycle(180,16))
            assert 'BUS 120 102.0=GOHOME' in bus
            assert f'BUS {at+20} 102.0=2000' in bus
            assert '102.0=STOP' not in bus and '102.0=-10000000' not in bus
            expected=[(120,'GOHOME')]+([(150,'SETHOME')] if timeout else [])+[(at+20,'2000')]
            assert tray_bus==expected,tray_bus
            assert triggers==[exposure(at)],triggers
            states=[b.get('state') for u,b,h in calls if u=='/api' and b.get('stop')=='OFF']
            assert ('HOME TIMEOUT' in states)==timeout and ('CHUP' in states)!=timeout,states
        print(case,'OK',flush=True)
    server.shutdown()
