import {createHash} from 'node:crypto'
import {readFile} from 'node:fs/promises'
export const types = {'index.html':'text/html','app.js':'text/javascript','audio.js':'text/javascript','worker.js':'text/javascript','lame.js':'text/javascript','style.css':'text/css','engine.wasm':'application/wasm'}
types['analysis.css']='text/css'
types['portable.js']=types['analysis.js']=types['pro-worker.js']=types['editing.js']=types['opus.js']=types['pro-dsp.mjs']=types['quick.js']=types['recovery.js']=types['export.js']=types['menus.js']=types['projects.js']='text/javascript'
types['fonts/syne.woff2']=types['fonts/space-grotesk.woff2']='font/woff2'
types['icon-192.png']=types['icon-512.png']='image/png'
types['manifest.webmanifest']='application/manifest+json'
types['sw.js']='text/javascript'
export function asset(file) {
  if(file==='sw.js') return serviceWorker()
  const path=file==='lame.js'?'./node_modules/@breezystack/lamejs/dist/lamejs.js':'./web/'+file
  return readFile(new URL(path,import.meta.url))
}
async function serviceWorker() {
  const hash=createHash('sha256')
  for(const file of Object.keys(types)) if(file!=='sw.js') hash.update(await asset(file))
  const script=await readFile(new URL('./web/sw.js',import.meta.url),'utf8')
  return script.replace('hemitone-shell-v1','hemitone-shell-'+hash.update(script).digest('hex').slice(0,16))
}
