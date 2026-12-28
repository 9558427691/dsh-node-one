import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'

const cwd=mkdtempSync(join(tmpdir(),'lab-dsh-'))
try {
  const entry=fileURLToPath(new URL('./check-dsh.mjs',import.meta.url)).replaceAll('\\','/')
  const workspace=join(cwd,'records').replaceAll('\\','/')
  const config={project:'smoke',revision:'test',workspace,allowPublicSearch:false}
  writeFileSync(join(cwd,'check.yml'),JSON.stringify([{insert:[{id:'node-one-lab',name:entry,config}]}]))
  const args=['headless','--patch','check.yml','--help']
  const win=process.platform==='win32'
  const output=execFileSync(win?'cmd.exe':'dsh',win?['/d','/c','dsh',...args]:args,
    {cwd,env:{...process.env,DSH_HOME:cwd},timeout:30000,encoding:'utf8',stdio:['ignore','pipe','inherit']})
  const result=output.split(/\r?\n/).find(line=>line.startsWith('NODE_LAB_OK '))
  if(!result)throw Error('DeepSeek Harness did not confirm registration')
  console.log(result)
} finally {
  rmSync(cwd,{recursive:true,force:true})
}
