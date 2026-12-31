import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
const types = {'index.html':'text/html','app.js':'text/javascript','worker.js':'text/javascript','style.css':'text/css','engine.wasm':'application/wasm'}
types['player.js'] = types['workspace.js'] = 'text/javascript'
export const server = createServer(async (req,res) => {
  const file = req.url === '/' ? 'index.html' : req.url.slice(1)
  if (req.method !== 'GET' || !Object.hasOwn(types,file)) return res.writeHead(404).end()
  try {
    const bytes = await readFile(new URL('./web/'+file,import.meta.url))
    res.writeHead(200,{'Content-Type':types[file]}).end(bytes)
  } catch {
    res.writeHead(404).end()
  }
}).listen(4173,'127.0.0.1',()=>console.log('http://127.0.0.1:4173'))
