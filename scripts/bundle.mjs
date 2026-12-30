// Both targets contain the same Blood engine, drawing host and local collections.
// pdf-lib is the MIT-licensed PDF parser bundled in the preserved v59 tree.
import {mkdirSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
const path = name => new URL('../' + name, import.meta.url)
const read = name => readFileSync(path(name),'utf8')
const pack = name => gzipSync(readFileSync(path('build/' + name)), {level: 9}).toString('base64')
const pdfLib = '/*\n' + read('reference/v59/PDF-LIB-LICENSE.md') + '\n*/\n' +
  read('reference/v59/pdf-lib.min.js').replace(/\/\/# sourceMappingURL=.*$/m,'')
const html = read('hosts/canvas.html')
  .replace('/*HOST*/', () => read('hosts/canvas.js') + '\n' + read('hosts/device.js') + '\n' + read('hosts/reports.js'))
  .replace('/*MARK*/', () => readFileSync(path('hosts/blood-64.png')).toString('base64'))
  .replace('/*WASM*/', () => pack('station.wasm'))
  .replace('/*ASSETS*/', () => pack('assets.json'))
const standalone = html.replace('<!--PDF-->', () => '<script>\n' + pdfLib + '\n</script>')
writeFileSync(path('build/Blood.html'), standalone)
console.log('Standalone build/Blood.html', Buffer.byteLength(standalone), 'bytes')
mkdirSync(path('build/pages/'), {recursive:true})
for (const name of ['apple-touch-icon.png','blood-192.png','blood-512.png','blood-64.png','icon.svg', 'manifest.webmanifest', 'sw.js']) {
  copyFileSync(path('hosts/' + name), path('build/pages/' + name))
}
writeFileSync(path('build/pages/pdf-lib.js'),pdfLib)
const pages = html
  .replace("img-src data:;", "img-src data: 'self'; worker-src 'self'; manifest-src 'self';")
  .replace("script-src 'unsafe-inline'", "script-src 'self' 'unsafe-inline'")
  .replace('<!--PDF-->', '<script src="./pdf-lib.js"></script>')
  .replace('<title>', `<link rel="manifest" href="./manifest.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png">
<link rel="icon" href="./blood-64.png" type="image/png" sizes="64x64">
<title>`)
  .replace('</body>', `<script>
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'})
    .then(() => navigator.serviceWorker.ready)
    .then(() => { offlineReady = true; schedule() })
    .catch(() => { if (!storageNotice) inform('Offline startup unavailable in this browser.') })
}
</script>
</body>`)
writeFileSync(path('build/pages/index.html'), pages)
writeFileSync(path('build/pages/.nojekyll'), '')
console.log('Pages build/pages/index.html', Buffer.byteLength(pages), 'bytes')
