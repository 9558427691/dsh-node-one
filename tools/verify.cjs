'use strict'
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const root=path.resolve(__dirname,'..')
const rows=fs.readFileSync(path.join(root,'plugin-files.sha256'),'utf8').trim().split(/\r?\n/)
const files=new Set()
for(const line of rows){
  const match=/^([a-f0-9]{64})  (plugin\/[A-Za-z0-9._/-]+)$/.exec(line)
  assert.ok(match&&!match[2].split('/').includes('..'), 'Invalid manifest entry')
  const [,expected,name]=match
  assert.ok(!files.has(name))
  files.add(name)
  assert.equal(createHash('sha256').update(fs.readFileSync(path.join(root,name))).digest('hex'),expected,name)
}
for(const file of fs.readdirSync(path.join(root,'plugin'),{recursive:true})){
  const name='plugin/'+file.split(path.sep).join('/')
  if(!name.startsWith('plugin/node_modules/')&&fs.statSync(path.join(root,name)).isFile())assert.ok(files.has(name),'Unlisted file: '+name)
}
console.log('Verified SHA-256 for',files.size,'plugin files')
