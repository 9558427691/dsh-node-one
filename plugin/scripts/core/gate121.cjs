'use strict'

// A small set of explicit tool contracts. Keep unknown fields and executable
// prompts in the existing guard. Description text never selects a file.
const fs = require('node:fs')
const path = require('node:path')
const copyNames = new Set(['copy', 'copy_file', 'copy_directory'])
const metaNames = new Set(['pwsh', 'bash', 'subagent', 'subagent_codex', 'write', 'edit', ...copyNames])

function operationArguments(name, args) {
  if (!metaNames.has(name)) return args
  if (typeof args === 'string' && args.trim().startsWith('{')) {
    try { args = JSON.parse(args) } catch { return args }
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args
  const { description, ...rest } = args
  if (name === 'write' || name === 'edit') {
    const target = rest.path || rest.filePath || rest.file_path
    if (typeof target === 'string' && path.isAbsolute(target)) {
      if (name === 'write') delete rest.content
      if (name === 'edit') {
        for (const key of ['oldString', 'newString', 'old_string', 'new_string']) delete rest[key]
      }
    }
  }
  return rest
}

function contains(root, item) {
  const rel = path.relative(root, item)
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep))
}

function localPath(value) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || /[?*\[\]\0]/.test(value)) return false
  if (process.platform !== 'win32') return true
  return /^[a-z]:[\\/]/i.test(value) && !value.slice(2).includes(':') &&
    !value.split(/[\\/]/).some(part => /[. ]$/.test(part))
}

// Only export to a fresh target or an empty, external directory. Resolve
// existing parents as well as lexical paths, so a linked target stays guarded.
function exportOnly(root, source, destination) {
  if (typeof source !== 'string') return false
  const from = source.replace(/[\\/]\*$/, '')
  if (!localPath(from) || !localPath(destination) || !contains(root, from) ||
      contains(root, destination) || contains(destination, root)) return false
  const canonicalRoot = fs.realpathSync(root)
  if (!contains(canonicalRoot, fs.realpathSync(from))) return false
  let place = path.resolve(destination)
  while (true) {
    const info = fs.lstatSync(place, { throwIfNoEntry: false })
    if (info) {
      if (info.isSymbolicLink() || !info.isDirectory()) return false
      if (place === path.resolve(destination) && fs.readdirSync(place).length > 0) return false
      const actual = path.resolve(fs.realpathSync(place), path.relative(place, destination))
      return !contains(canonicalRoot, actual) && !contains(actual, canonicalRoot)
    }
    const parent = path.dirname(place)
    if (parent === place) return false
    place = parent
  }
}

// This is an allowlist of literal commands, not a general shell parser.
// Composite scripts, expressions, variables and redirection are never
// interpreted here. Their normal guard still applies.
function powershell(root, command) {
  if (typeof command !== 'string' || command.length > 8192 ||
      /[\r\n\0$\x60\u2018-\u201f]/.test(command)) return false
  const tokens = []
  const text = command.trim()
  const literal = /("[^"]*"|'[^']*'|[^\s"'|&;<>@(){}#,]+)(?:[ \t]+|$)/y
  while (literal.lastIndex < text.length) {
    const match = literal.exec(text)
    if (!match) return false
    tokens.push(match[1])
  }
  if (!tokens.length) return false
  const verb = tokens.shift().toLowerCase()
  const read = ['get-content', 'get-item', 'get-childitem', 'get-filehash', 'test-path', 'resolve-path'].includes(verb)
  if (!read && verb !== 'copy-item') return false
  const positional = []
  const switches = read ? ['-raw', '-force', '-recurse', '-file', '-directory', '-name'] : ['-force', '-recurse', '-passthru']
  let source, destination
  const unquote = token => /^["']/.test(token) ? token.slice(1, -1) : token
  while (tokens.length) {
    const token = tokens.shift()
    const flag = token.toLowerCase()
    if (switches.includes(flag)) continue
    if (flag === '-literalpath' || flag === '-path') {
      if (source !== undefined || !tokens.length) return false
      source = unquote(tokens.shift())
    } else if (!read && flag === '-destination') {
      if (destination !== undefined || !tokens.length) return false
      destination = unquote(tokens.shift())
    } else if (read && ['-encoding', '-algorithm', '-totalcount', '-tail'].includes(flag)) {
      if (!tokens.length || !/^[a-z0-9]+$/i.test(unquote(tokens.shift()))) return false
    } else if (flag.startsWith('-')) return false
    else positional.push(unquote(token))
  }
  source ??= positional.shift()
  if (read) return !positional.length && !!source && path.isAbsolute(source)
  destination ??= positional.shift()
  return !positional.length && exportOnly(root, source, destination)
}

function isReadOrExport(name, args, root) {
  if (!args) return false
  if (name === 'pwsh') {
    if (typeof args === 'string') return powershell(root, args)
    return Object.keys(args).every(k => ['command', 'timeout', 'timeoutMs', 'cwd', 'workdir'].includes(k)) &&
      powershell(root, args.command)
  }
  if (!copyNames.has(name) || typeof args !== 'object') return false
  for (const [src, dst] of [['source', 'destination'], ['src', 'dst'], ['from', 'to'], ['sourcePath', 'destinationPath']]) {
    if (Object.keys(args).every(k => [src, dst, 'recursive', 'force'].includes(k)) &&
        exportOnly(root, args[src], args[dst])) return true
  }
  return false
}
module.exports = { isReadOrExport, operationArguments }
