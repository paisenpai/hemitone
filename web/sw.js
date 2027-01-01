const version='hemitone-shell-v1'
const assets=['./','./index.html','./style.css','./app.js','./audio.js','./export.js','./menus.js','./projects.js','./recovery.js',
  './engine.wasm','./worker.js','./lame.js','./fonts/syne.woff2','./fonts/space-grotesk.woff2',
  './manifest.webmanifest','./icon-192.png','./icon-512.png']
const urls=new Set(assets.map(path=>new URL(path,self.location.href).href))

self.addEventListener('install',event=>{
  event.waitUntil(caches.open(version).then(cache=>cache.addAll(assets.map(url=>new Request(url,{cache:'reload'})))))
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys()) {
      if(key.startsWith('hemitone-shell-') && key!==version) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const request=event.request
  if(request.method!=='GET' || !urls.has(request.url)) return
  // Prefer the local server during development. The cached shell also runs without it.
  event.respondWith(fetch(request).catch(async()=>{
    const cache=await caches.open(version)
    return await cache.match(request) || Response.error()
  }))
})
