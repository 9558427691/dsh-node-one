'use strict'
// Verify the real archive offline. This command never publishes a package.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {execFileSync} = require('node:child_process')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'node-one-pack-'))
const root = path.resolve(__dirname, '..')
const plugin = path.join(root, 'plugin')
const meta = require('../plugin/package.json')
try {
  const cli = process.env.npm_execpath
  assert.ok(cli && cli.endsWith('npm-cli.js'), 'Run via npm run release:check')
  const [pkg] = JSON.parse(execFileSync(process.execPath, [cli, 'pack', '--offline', '--json', '--ignore-scripts', '--pack-destination', tmp], {cwd:plugin,encoding:'utf8'}))
  assert.equal(pkg.filename, meta.name + '-' + meta.version + '.tgz')
  const archive = path.join(tmp, pkg.filename)
  execFileSync('tar', ['-xzf', archive, '-C', tmp])
  const files = pkg.files.map(f=>f.path).sort()
  const expected = fs.readdirSync(plugin, {recursive:true})
    .map(f => f.split(path.sep).join('/'))
    .filter(f => !f.startsWith('node_modules/') && !f.startsWith('.') && fs.statSync(path.join(plugin, f)).isFile())
    .sort()
  assert.deepEqual(files,expected)
  for (const file of files) {
    const original = fs.readFileSync(path.join(plugin, file))
    const copy = fs.readFileSync(path.join(tmp, 'package', file))
    assert.ok(original.equals(copy), file + ' was modified by packing')
  }
  execFileSync('python', ['-X', 'utf8', path.join(root, 'tests/host.py'), path.join(tmp, 'package')], {stdio:'inherit'})
  console.log('Verified packaged files:', files.length)
  console.log(pkg.filename, 'SHA-256', crypto.createHash('sha256').update(fs.readFileSync(archive)).digest('hex'))
} finally {
  if (path.dirname(tmp)===path.resolve(os.tmpdir()) && path.basename(tmp).startsWith('node-one-pack-')) fs.rmSync(tmp, {recursive:true,force:true})
}
