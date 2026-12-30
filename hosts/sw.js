// Cache only this project's public shell. Never cache case files or other projects.
const root = new URL(self.registration.scope)
const cacheName = 'clinical-workstation-blood-shell-' + root.pathname
const assets = ['index.html','manifest.webmanifest','blood-64.png','blood-192.png','blood-512.png','apple-touch-icon.png','icon.svg','pdf-lib.js']
const urls = assets.map(name => new URL(name, root).href)
const index = urls[0]

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll(urls.map(url => new Request(url, {cache:'reload'})))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== root.origin) return
  url.search = ''
  const asset = url.pathname === root.pathname ? index : url.href
  if (!urls.includes(asset)) return
  if (asset === index && req.mode !== 'navigate') return
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    let response
    try {
      response = await fetch(asset, {cache:'no-cache'})
      if (response.ok && !response.redirected) {
        try { await cache.put(asset, response.clone()) } catch {}
        return response
      }
    } catch {}
    return (await cache.match(asset)) || response || Response.error()
  })())
})
