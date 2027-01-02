import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {asset,types} from './assets.mjs'
import {siteHeaders} from './site-headers.mjs'
export const server = createServer(async (req,res) => {
  const file = req.url === '/' ? 'index.html' : req.url==='/favicon.ico'?'icon-192.png':req.url.slice(1)
  if (req.method !== 'GET' || !Object.hasOwn(types,file)) return res.writeHead(404).end()
  try {
    const bytes=process.env.SERVE_DIST==='1'?await readFile(new URL('./dist/'+file,import.meta.url)):await asset(file)
    res.writeHead(200,{...siteHeaders,'Content-Type':types[file]}).end(bytes)
  } catch {
    res.writeHead(404).end()
  }
}).listen(Number(process.env.PORT || 4173),'127.0.0.1',function(){
  console.log('http://127.0.0.1:'+this.address().port)
})
