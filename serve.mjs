import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const types = {'index.html':'text/html','app.js':'text/javascript','audio.js':'text/javascript','worker.js':'text/javascript','lame.js':'text/javascript','style.css':'text/css','engine.wasm':'application/wasm'}
types['menus.js']=types['projects.js']='text/javascript'
types['fonts/syne.woff2']=types['fonts/space-grotesk.woff2']='font/woff2'
export const server = createServer(async (req,res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1)
  if (req.method !== 'GET' || !Object.hasOwn(types,file)) return res.writeHead(404).end()
  try {
    const path = file==='lame.js' ? './node_modules/@breezystack/lamejs/dist/lamejs.js' : './web/'+file
    const bytes = await readFile(new URL(path,import.meta.url))
    res.writeHead(200,{'Content-Type':types[file]}).end(bytes)
  } catch {
    res.writeHead(404).end()
  }
}).listen(Number(process.env.PORT || 4173),'127.0.0.1',function(){
  console.log('http://127.0.0.1:'+this.address().port)
})
