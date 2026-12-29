"""Isolated DSH integration runner. Uses the installed host and never reads the user's profile."""
from pathlib import Path
import os, json, sys, tempfile, subprocess, shutil
here=Path(__file__).resolve().parent
def dispatch(package,base,calls,methods=None, selftest=False):
    base=Path(base).resolve()
    base.mkdir(parents=True,exist_ok=True)
    methods=Path(methods or base/'methods').resolve()
    methods.mkdir(exist_ok=True)
    if not (methods/'00_总纲.md').exists():
        (methods/'00_总纲.md').write_text('同一条复现 修的人不签自己的单 五段式声明 现实债 先加后减法 接力页\n',encoding='utf8')
        (methods/'README.md').write_bytes(b'fixture\n')
        (methods/'MANIFEST.sha256').write_bytes(('\ufeff'+'0'*64+'  README.md\r\n'+'0'*64+'  00_总纲.md\r\n').encode())
    patch=base/'config.yml'
    cfg={'auto':False,'activate':False,'storeDir':str(base/'store'),'sourceDir':str(methods),'lab':{'workspace':str(base/'lab')},'entry':(package/'index.js').as_uri(),'root':str(base),'calls':calls,'selftest':selftest}
    probe=base/'probe.mjs'
    cli=shutil.which('dsh.cmd')
    if not cli:raise RuntimeError('Host check needs Windows DeepSeek Harness and dsh.cmd on PATH')
    registry=(Path(cli).resolve().parents[3]/'app.asar/dsh/node_modules/@deepseek-ai/dsh-tool-registry-native/lib/index.js').as_uri()
    probe.write_text("import * as plugin from "+json.dumps(cfg['entry'])+"\n"+(here/'probe.mjs').read_text('utf8').replace('@deepseek-ai/dsh-tool-registry-native',registry).replace('@deepseek-ai/cordis',registry.replace('dsh-tool-registry-native','cordis')).replace('@deepseek-ai/dsh-tools',registry.replace('dsh-tool-registry-native','dsh-tools')),encoding='utf8')
    patch.write_text(json.dumps([{'insert':[{'id':'node-one','name':probe.as_posix(),'config':cfg}]}],ensure_ascii=False),encoding='utf8')
    tmp=base/'tmp'
    tmp.mkdir(exist_ok=True)
    report=base/'report.json'
    if report.exists(): report.unlink()
    p=subprocess.run([shutil.which('dsh.cmd') or 'dsh','headless','--patch',str(patch),'--help'],cwd=base,env=dict(os.environ,DSH_HOME=str(base/'home'),TMP=str(tmp),TEMP=str(tmp)),capture_output=True,timeout=90)
    if p.returncode or not report.exists():
        raise RuntimeError((p.stdout+p.stderr).decode('utf8','replace')[-1550:])
    data=json.loads(report.read_bytes())
    if 'error' in data:raise RuntimeError(data['error'][:1300])
    return data
def regression(package,base):
    test=base/'project'
    test.mkdir()
    (test/'ok.cjs').write_bytes(b'console.log(JSON.stringify({id:"a",observed:7}))\n')
    (test/'bad.cjs').write_bytes(b'console.log(JSON.stringify({id:"a",observed:6}))\n')
    (test/'fail.cjs').write_bytes(b'process.exitCode=1\n')
    (test/'oracle.jsonl').write_bytes(b'{"id":"a","expected":7}\n')
    d={'dir':str(test)}
    a={'mode':'equal','oracleFile':'oracle.jsonl','expectedCount':1}
    proposal={'path':'README.md','content':'fixture\nnew line\n','claim':'A new line','evidence':'fixture','dryRun':True}
    calls=[['status',{}],['iterate',{'syncManifest':True}],['status',{}],['iterate',{'syncManifest':True}],
      ['history',{'generation':'gen-0001','compareTo':'gen-0002'}],['restore',{'generation':'gen-0001'}],
      ['propose',proposal],['evaluate',proposal],['guide',{'topic':'start'}],['lab',{'action':'status'}],
      ['checkpoint',d]]
    for cmd,copy,assertions in [('ok',False,None),('fail',False,a),('ok',False,a),('bad',False,a),('ok',True,a),('ok',True,dict(a,oracleFile='absent')),('ok',False,dict(a,expectedCount=2))]:
        calls.append(['checkpoint',{**d,'verify':f'node {cmd}.cjs',**({'verifyInSnapshot':True} if copy else {}),**({'assertions':assertions} if assertions else {})}])
    calls.extend([['checkpoint_history',{**d,'checkpoint':'cp-0001'}],['checkpoint_restore',{**d,'checkpoint':'cp-0001'}],['review',{**d,'checkpoint':'cp-0001'}],['console',{}],['lab',{'action':'weekly_check'}],['lab',{'action':'weekly_history'}]])
    data=dispatch(package,base,calls,selftest=True)
    values=[]
    print('DSH native registry',data['tools'],'tools',data['skills'],'skills')
    for i,(row,(m,args)) in enumerate(zip(data['rows'],calls,strict=True)):
        result=row['results'][0]['result']
        text=result.get('content',[])
        v=result.get('value',{})
        print(i,m,'ERROR' if result['isError'] else v.get('ok'),v.get('code',''),v.get('verification',{}).get('assertionStatus',''),str(text)[:155] if result['isError'] or not v.get('ok') else '')
        assert not result['isError'] and text and all(t.get('type')=='text' and isinstance(t.get('text'),str) for t in text),str(text)[:220]
        assert v.get('ok') or (m=='review' and v.get('code') in ['reviewer_unavailable','llm_unavailable','reviewer_not_configured','reviewer_disabled']),str(v)[:200]
        values.append(v)
    assert data['tools']==len(set(x[0] for x in calls))==13 and data['skills']==11
    assert values[0]['version']=='1.12.2' and values[0]['methodManifest']['status']=='stale'
    assert values[1]['created'] and values[2]['methodManifest']['status']=='ok' and not values[3]['created']
    checksum=(base/'methods/MANIFEST.sha256').read_bytes()
    assert checksum.startswith(b'\xef\xbb\xbf') and checksum.count(b'\r\n')==2
    assert values[4]['selection']['changes']['modified']==['MANIFEST.sha256'] and values[5]['verified']
    assert all(x['dryRun'] and not x['applied'] and not x['wouldApply'] for x in values[6:8])
    assert (base/'methods/README.md').read_bytes()==b'fixture\n'
    assert len(json.loads((base/'store/index.json').read_bytes())['generations'])==2
    assert values[9]['current']=='local:1.12.2'
    assert [x['verification']['assertionStatus'] for x in values[11:18]]==['unknown','unknown','passed','failed','passed','unknown','unknown']
    assert values[13]['verification']['detailsVerified'] and values[15]['verification']['detailsVerified']
    assert 'copyTreeHash' not in values[13]['verification'] and 'oracleSha256' not in values[16]['verification']
    assert values[19]['verified']
    print('PASS',len(values),'host results. Reviewer deliberately offline.')
if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='node1122-') as td:
        regression(Path(sys.argv[1]).resolve() if len(sys.argv)>1 else here.parent/'plugin',Path(td))

