'use strict'
// Build the field host over the pinned Blood Pages release. Node built-ins only.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { Script } = require('node:vm')
const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8')
const baseline = path.resolve(process.argv[2] || path.join(__dirname, '..', 'baseline'))
const out = path.join(__dirname, 'dist')
if (out === baseline) throw Error('Choose separate baseline and output directories.')

const files = new Map()
for (const row of read('pages.sha256').trim().split(/\r?\n/)) {
  const [digest, name] = row.split(/ +/)
  const data = fs.readFileSync(path.join(baseline, name))
  if (hash(data) !== digest) throw Error('Input differs from pinned Pages release: ' + name)
  files.set(name, data)
}
function replaceOnce(text, anchor, replacement) {
  const at = text.indexOf(anchor)
  if (at === -1 || at !== text.lastIndexOf(anchor)) throw Error('Expected one occurrence of ' + anchor)
  return text.slice(0, at) + replacement + text.slice(at + anchor.length)
}
let html = require('./src/host.cjs')(files.get('index.html').toString())
for (const [source, marker] of [
  ['field.css', '</style>'], ['navigation.css', '</style>'],
  ['fast.css', '</style>'], ['workspace.css', '</style>'], ['mast.css', '</style>'],
  ['freestyle.css', '</style>'],
  ['field.html', '<script src="./pdf-lib.js">'],
  ['field.js', "start('H4sI"], ['navigation.js', "start('H4sI"],
  ['fast.js', "start('H4sI"], ['workspace.js', "start('H4sI"], ['mast.js', "start('H4sI"],
  ['block-storage.js', "start('H4sI"], ['native-med.js', "start('H4sI"],
  ['native-worksheets.js', "start('H4sI"], ['native-exam.js', "start('H4sI"],
  ['block-catalog.js', "start('H4sI"], ['native-entry.js', "start('H4sI"],
  ['sub-blocks.js', "start('H4sI"],
  ['block-record.js', "start('H4sI"], ['freestyle.js', "start('H4sI"]
]) {
  html = replaceOnce(html, marker, '\n' + read('src/' + source) + '\n' + marker)
}
require('./src/launcher.cjs')(files)
// PDF generation embeds the 64px mark, independent of the manifest.
html = replaceOnce(html, html.match(/bloodMark\.src='data:image\/png;base64,[^']+'/)[0],
  "bloodMark.src='data:image/png;base64," + files.get('blood-64.png').toString('base64') + "'")
for (const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
  new Script(code, { filename: 'index.html' })
}
files.set('index.html', Buffer.from(html))

// Every change to the host produces a new worker and a separate cache.
// Keep the old shell usable until installation has fetched the complete new one.
const version = hash(Buffer.concat([...files.values()])).slice(0, 24)
let sw = files.get('sw.js').toString()
sw = replaceOnce(sw, "const cacheName = 'clinical-workstation-blood-shell-' + root.pathname",
  "const prefix = 'blood-field-shell:' + encodeURIComponent(root.pathname) + ':'\n" +
  "const cacheName = prefix + '" + version + "'")
sw = replaceOnce(sw, "{cache:'reload'}", "{cache:'reload',redirect:'error'}")
sw = replaceOnce(sw, "event.waitUntil(self.clients.claim())", `event.waitUntil((async () => {
  await self.clients.claim()
  const names = await caches.keys()
  await Promise.all(names.filter(n => n.startsWith(prefix) && n !== cacheName).map(n => caches.delete(n)))
})())`)
// Preserve online updates without mixing responses into a previously complete offline release.
sw = replaceOnce(sw, '        try { await cache.put(asset, response.clone()) } catch {}\n', '')
new Script(sw, { filename: 'sw.js' })
files.set('sw.js', Buffer.from(sw))
fs.mkdirSync(out, {recursive:true})
for (const [name, data] of files) fs.writeFileSync(path.join(out, name), data)
console.log('Built Blood field preview ' + version + ' in dist/')
