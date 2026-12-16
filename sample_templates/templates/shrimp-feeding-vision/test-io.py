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
        snprintf(data,sizeof(data),"%d,%s,12",outputs[a][sub],getenv("STALL")&&a==0&&sub==2?"STALL":"IDLE");
    }else if(index>=30&&index<=33){
        int a=index-30;
        if(payload&&*payload){
            if(!strcmp(payload,"GOHOME"))pos[a]=0;
            else if(strcmp(payload,"STOP"))pos[a]=atoi(payload);
        }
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
        strcpy(r->data,(getenv("STUCK")&&index==30&&now>=1780279340)?"RUNNING":"STOPPED");
        return status;
    }
    fprintf(stderr,"full %d at %u %u %u %u\n",index,*id,host->entries[0].state,host->entries[1].state,host->entries[2].state);abort();
}
'''+src[e:]+r'''
int main(void){
 start(); scan(1);
 char buf[8192];
 while(fgets(buf,sizeof(buf),stdin)){
   buf[strcspn(buf,"\r\n")]=0;
   if(!buf[0])continue;
   if(buf[0]=='!'){int sec=atoi(buf+1);while(sec-->0){scan(1000);now++;}continue;}
   if(buf[0]=='+'){scan(atoi(buf+1));continue;}
   command(buf,NULL);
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
    if(!strcmp(payload,"GOHOME"))pos[index-30]=0;
    else if(strcmp(payload,"STOP"))pos[index-30]=atoi(payload);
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
def instructions():
    code=subprocess.check_output(['node','-e',"""const compact=require(process.argv[1]).compactVlogicRuntimeSource;
    const data=JSON.parse(require('fs').readFileSync(process.argv[2],'utf8'));
    for(const n of data.io_programs.flatMap(g=>g.io_n_list))console.log('N'+n.n_id+'='+compact(n.n_content));""",str(client),str(template)],text=True)
    seq=code.splitlines()+['#904','#911','#912','#913']
    seq.append(f'#803=http://127.0.0.1:{port}/api')
    for j in range(4):
        seq.append(f'#{804+j}=http://io:mock@127.0.0.1:{port}/bw/test/nha-0{j+1}')
        seq.extend([f'#{1101+j*20}=1,17,60,70,120,1,32460,36000,{2000+j*100},OFF',
            f'#{1102+j*20}=0,22,1,8,6000',f'N63,{j+1},"ARM","CHECKED"','+200',f'#{201+20*j}'])
    read=['#201','#202','#203','#204','#207','#208','#209','#210','#211','#212','#213','#214','#1101']
    seq+=['N72,0,85,0','+200','#1101','!61',*read,'!78',*read,'!6',*read,'!28',*read,'N72,2,85,0','+100','N72,2,85,0','+100','N73,0,87,0','+100','N74,2,83,1','+100','N63,4,"SET",1,20,62,71,120,1,32460,36000,2600','+200','N75,2,85,0','+200','!9',*read,'#1121','#1141','#1161','!29',*read]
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
    for case in (['normal','STUCK','STALL'] if mode=='all' else [mode]):
        work=tmp/case
        work.mkdir()
        calls.clear()
        p=subprocess.run([str(tmp/'test')],input=instructions(),cwd=work,capture_output=True,text=True,timeout=60,env={**os.environ,case:'1'})
        bus=p.stderr
        triggers=[row for row in calls if row[0].startswith('/bw/')]
        if os.getenv('SHOW'):print(bus[-3200:],triggers,[row for row in calls if row[0]=='/api'][:1])
        assert p.returncode==0,(p.stderr[-400:],p.returncode)
        assert '61 #1101 -> 1,17,' in bus
        assert '182 #1121 -> 2,18,' in bus and '182 #1141 -> 1,17,' in bus
        assert '182 #1161 -> 2,20,62,71,120,1,32460,36000,2600,OFF' in bus
        if case=='normal':
            assert '182 #1101 -> 2,16,' in bus
            for j in range(4):
                motor=str(121+j)
                steps=[f'BUS 60 {motor}.2=70', f'BUS 62 {motor}.1=60', f'BUS 79 {motor}.1=0', f'BUS 82 {motor}.2=0',
                       f'BUS 140 {131+j}.0=GOHOME',f'BUS 161 {131+j}.0={2000+j*100}',f'BUS 180 {motor}.2={71 if j==3 else 70}']
                assert all(x in bus for x in steps),steps
        else:
            assert '182 #214 -> 1' in bus and 'BUS 180 121.2=70' not in bus
            if case=='STALL':assert '121.1=60' not in bus
            if case=='STUCK':assert '131.0=STOP' in bus
        assert {u for u,b,h in triggers}=={f'/bw/test/nha-0{i}' for i in range(1 if case=='normal' else 2,5)},triggers
        assert len(triggers)==(4 if case=='normal' else 3),triggers
        for url,body,auth in triggers:
            assert body=={'c1':1780279341,'c2':17} and auth=='Basic '+base64.b64encode(b'io:mock').decode(),(url,body,auth)
        for i in range(1,5):
            assert any(b.get('c1')=='telemetry' and f'P{i}_rev' in b for u,b,h in calls if u=='/api')
        print(case, 'OK',len(triggers),'POST',len(calls),'HTTP total',flush=True)
    server.shutdown()
