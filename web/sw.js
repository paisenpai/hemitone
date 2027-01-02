const version='hemitone-shell-v1'
const assets=['./','./index.html','./style.css','./app.js','./audio.js','./export.js','./quick.js','./bridge.js','./link.js','./link.css','./tags.js','./convert.css','./studio.js','./studio.css','./analysis.css','./analysis.js','./pro-worker.js','./editing.js','./opus.js','./pro-dsp.mjs','./menus.js','./projects.js','./portable.js','./recovery.js',
  './transcribe.js','./transcribe.css','./whisper-index.js','./whisper-node.js','./whisper-node.wasm',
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
  // Keep lazy workers and codecs on the editor's installed release.
  event.respondWith(caches.open(version).then(async cache=>
    await cache.match(request) || fetch(request)))
})
