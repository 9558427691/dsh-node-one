"""Usage: BROWSER=/path/to/chromium python collect.py ORIGINAL_COPY FIXED_COPY"""
import json,os,socket,subprocess,sys,time,shutil
from pathlib import Path
from playwright.sync_api import sync_playwright
def probe(browser,folder,case,start,manual):
 with socket.socket() as sock:
  sock.bind(('127.0.0.1',0)); port=sock.getsockname()[1]
 root=f'http://127.0.0.1:{port}'
 server=subprocess.Popen(['node','server.js'],cwd=folder,env={**os.environ,'HOST':'127.0.0.1','PORT':str(port)},stdout=subprocess.DEVNULL)
 p=browser.new_page()
 try:
  p.set_default_timeout(6500)
  for _ in range(70):
   with socket.socket() as s:
    if not s.connect_ex(('127.0.0.1',port)):break
   time.sleep(.1)
  p.route('**/*',lambda r:r.continue_() if r.request.url.startswith(root+'/') else r.abort())
  p.goto(root+'/#/watch/'+start)
  p.locator('.big-play').click()
  v=p.locator('video.player-video')
  for _ in range(70):
   if v.evaluate('v=>v.currentTime')>0.1:break
   p.wait_for_timeout(80)
  else:raise RuntimeError('first video failed')
  target=p.locator('.rel-item').first.get_attribute('href')
  if manual:
   v.hover(force=True);p.locator('.next-btn').click()
  else:v.evaluate('v=>v.currentTime=v.duration-0.4')
  p.wait_for_url(root+'/'+target)
  p.wait_for_timeout(500)
  v.evaluate("""v=>{window.framesSeen=[];function count(_,m){window.framesSeen.push(m.mediaTime);v.requestVideoFrameCallback(count)}v.requestVideoFrameCallback(count)}""")
  p.wait_for_timeout(400)
  t1=v.evaluate('v=>v.currentTime')
  p.wait_for_timeout(950)
  t2,paused,frames,ready,err,current=v.evaluate('v=>[v.currentTime,v.paused,window.framesSeen,v.readyState,!!v.error,location.hash]')
  assert not err and ready>=1 and current==target and target!='#/watch/'+start
  row={'caseId':case,'expected':len(set(frames))>=3,'facts':{'target':current==target,'progress':t2-t1>0.1 and not paused},'evidence':'frames.json#'+case}
  return dict(row=row,t1=t1,t2=t2,paused=paused,frames=frames,fromId=start,target=target,manual=manual)
 finally:
  p.close();server.terminate();server.wait(timeout=5)
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.getenv('BROWSER') or shutil.which('chromium'))
 results={}
 for group,start,manual in [('first','big-buck-bunny',False),('second','sintel',True)]:
  for label,folder in zip(['old','fixed'],sys.argv[1:3]):
   key=group+'-'+label
   results[key]=probe(b,folder,key,start,manual)
   print(key,results[key]['row'],flush=True)
 Path('frames.json').write_text(json.dumps(dict(browser=b.version,records=results),indent=2))
 Path('replay.json').write_text(json.dumps(dict(action='replay',actor='Codex',id='K1',testSet='flow-frames-01',observations=[r['row'] for r in results.values()]),indent=2))
 b.close()
