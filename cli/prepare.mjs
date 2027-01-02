import {mkdirSync,copyFileSync,writeFileSync} from 'node:fs'
import {asset,types} from '../assets.mjs'
import {siteHeaders} from '../site-headers.mjs'
mkdirSync('runtime',{recursive:true})
for(const path of ['web/pro-dsp.mjs','web/engine.wasm','BLOOD-LICENSE.txt','LICENSE']) {
  copyFileSync('../'+path,'runtime/'+path.split('/').at(-1))
}

// Include the allowlisted browser build for the loopback companion.
mkdirSync('runtime/site/fonts',{recursive:true})
for(const file of Object.keys(types)) {
  writeFileSync('runtime/site/'+file,await asset(file))
}
for(const file of ['web/whisper-license.txt','web/fonts/syne-LICENSE.txt','web/fonts/space-grotesk-LICENSE.txt']) {
  copyFileSync('../'+file,'runtime/site/'+file.split('/').at(-1))
}
copyFileSync('../node_modules/@breezystack/lamejs/LICENSE','runtime/site/LAME-LICENSE.txt')
writeFileSync('runtime/site.json',JSON.stringify({types,siteHeaders}))
