// Bundle only drawing/input code, the compiled Blood library, and inert resources.
import {mkdirSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs'
import {gzipSync} from 'node:zlib'
const path = name => new URL('../' + name, import.meta.url)
const pack = name => gzipSync(readFileSync(path('build/' + name)), {level: 9}).toString('base64')
const html = readFileSync(path('hosts/canvas.html'), 'utf8')
  .replace('/*HOST*/', () => readFileSync(path('hosts/canvas.js'), 'utf8'))
  .replace('/*WASM*/', () => pack('station.wasm'))
  .replace('/*ASSETS*/', () => pack('assets.json'))
writeFileSync(path('build/Clinical_Workstation_Blood.html'), html)
console.log('Standalone build/Clinical_Workstation_Blood.html', Buffer.byteLength(html), 'bytes')

// Pages has its own installation and offline support. Keep the standalone
// file self-contained and its stricter content policy intact.
mkdirSync(path('build/pages/'), {recursive:true})
for (const name of ['icon.svg', 'manifest.webmanifest', 'sw.js']) {
  copyFileSync(path('hosts/' + name), path('build/pages/' + name))
}
const pages = html
  .replace("default-src 'none';", "default-src 'none'; worker-src 'self'; manifest-src 'self'; img-src 'self';")
  .replace('<title>', `<meta name="theme-color" content="#102b3e">
<link rel="manifest" href="./manifest.webmanifest">
<link rel="icon" href="./icon.svg" type="image/svg+xml">
<title>`)
  .replace('</script>', `
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js', {scope:'./', updateViaCache:'none'})
    .then(() => navigator.serviceWorker.ready)
    .then(() => { if (!storageNotice && !output.textContent) inform('Ready offline · saved on this device') })
    .catch(() => { if (!storageNotice) inform('Offline startup unavailable in this browser.') })
}
</script>`)
writeFileSync(path('build/pages/index.html'), pages)
writeFileSync(path('build/pages/.nojekyll'), '')
console.log('Pages build/pages/index.html', Buffer.byteLength(pages), 'bytes')
