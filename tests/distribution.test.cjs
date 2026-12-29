'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const meta = require('../plugin/package.json')
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
test('repository, entry point, version and bundle config agree', () => {
  assert.equal(require('../package.json').version, meta.version)
  assert.equal(require('../plugin/scripts/core/package.json').version, meta.version)
  assert.equal(meta.repository.directory, 'plugin')
  assert.ok(meta.repository.url.endsWith('/9558427691/dsh-node-one.git'))
  for (const field of ['.', './client', './icon']) assert.ok(read('plugin/' + meta.exports[field]))
  const patch = read('plugin/' + meta.dsh.bundle.patch)
  assert.match(patch, /name: dsh-node-one/)
  assert.match(patch, /sourceDir: ''/)
  assert.doesNotMatch(patch, /[a-z]:[\\/]|\/Users\/|\/home\//i)
})
test('the two benchmark fixtures match their frozen hashes', () => {
  const {createHash} = require('node:crypto')
  for (const suite of ['night-market', 'shipyard']) {
    const dir = path.join(root, 'benchmarks', suite)
    const hashes = JSON.parse(fs.readFileSync(path.join(dir, 'design', 'sha256.json')))
    assert.ok(Object.keys(hashes).length > 5)
    for (const [file, hash] of Object.entries(hashes)) {
      const bytes = fs.readFileSync(path.join(dir, file))
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, file)
    }
  }
})
