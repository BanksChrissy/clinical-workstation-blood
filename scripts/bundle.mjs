// Bundle only drawing/input code, the compiled Blood library, and inert resources.
import {readFileSync, writeFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
const path = name => new URL('../' + name, import.meta.url)
const pack = name => gzipSync(readFileSync(path('build/' + name)), {level: 9}).toString('base64')
const html = readFileSync(path('hosts/canvas.html'), 'utf8')
  .replace('/*HOST*/', () => readFileSync(path('hosts/canvas.js'), 'utf8'))
  .replace('/*WASM*/', () => pack('station.wasm'))
  .replace('/*ASSETS*/', () => pack('assets.json'))
writeFileSync(path('build/Clinical_Workstation_Blood.html'), html)
console.log('Standalone build/Clinical_Workstation_Blood.html', Buffer.byteLength(html), 'bytes')
