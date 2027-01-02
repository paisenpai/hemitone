import {mkdirSync,copyFileSync} from 'node:fs'
mkdirSync('runtime',{recursive:true})
for(const path of ['web/pro-dsp.mjs','web/engine.wasm','BLOOD-LICENSE.txt','LICENSE']) {
  copyFileSync('../'+path,'runtime/'+path.split('/').at(-1))
}
