import {realpathSync,existsSync,readFileSync,cpSync,renameSync,copyFileSync,mkdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {homedir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
const src=fileURLToPath(new URL('./plugin/',import.meta.url))
const target=realpathSync(join(process.env.DSH_HOME||join(homedir(),'.dsh'),'profiles','desktop','node_modules','dsh-node-one'))
const pkg=JSON.parse(readFileSync(join(target,'package.json')))
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex')
if(pkg.name!=='dsh-node-one'||pkg.version!=='1.7.0'||existsSync(join(target,'lab'))||
   existsSync(join(target,'payload.enc'))||hash(join(target,'payload.cjs'))!==hash(join(src,'payload.cjs')))
  throw Error('Expected the original Node One 1.7.0 installation. No changes made.')
const backup=join(dirname(target),'node-one-backup-'+Date.now())
const files=['package.json','index.js','README.md','CHANGELOG.md','check-dsh.mjs','verify-dsh.mjs','lab']
for(const f of files.slice(4))if(existsSync(join(target,f)))throw Error('Existing '+f)
cpSync(target,backup,{recursive:true,errorOnExist:true,force:false})
console.log('Backup:',backup)
const done=[]
try{
  for(const f of [...files.slice(4),'index.js','README.md','CHANGELOG.md','package.json']){
    done.push(f)
    cpSync(join(src,f),join(target,f),{recursive:true,filter:p=>!['.lab-data','config.json','.git'].includes(p.split(/[\\/]/).at(-1))})
  }
  execFileSync(process.execPath,['verify-dsh.mjs'],{cwd:target,stdio:'inherit'})
  console.log('Node One 1.8.0 installed. Restart DeepSeek Harness.')
}catch(e){
  const failed=backup+'-failed'
  mkdirSync(failed)
  for(const f of done.reverse()){
    if(existsSync(join(target,f)))renameSync(join(target,f),join(failed,f))
    if(existsSync(join(backup,f)))copyFileSync(join(backup,f),join(target,f))
  }
  throw e
}
