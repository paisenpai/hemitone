import {mkdir,writeFile,copyFile} from 'node:fs/promises'
import {asset,types} from './assets.mjs'
import {siteHeaders} from './site-headers.mjs'

const output=new URL('./dist/',import.meta.url)
await mkdir(new URL('fonts/',output),{recursive:true})
const rules=Object.entries(siteHeaders).map(([key,value])=>'  '+key+': '+value)
await writeFile(new URL('_headers',output),['/*',...rules,''].join('\n'))
for(const file of Object.keys(types)) {
  await writeFile(new URL(file,output),await asset(file))
}
for(const [source,name] of [
  ['web/whisper-license.txt','whisper-license.txt'],
  ['LICENSE','LICENSE.txt'],
  ['BLOOD-LICENSE.txt','BLOOD-LICENSE.txt'],
  ['web/fonts/syne-LICENSE.txt','fonts/syne-LICENSE.txt'],
  ['web/fonts/space-grotesk-LICENSE.txt','fonts/space-grotesk-LICENSE.txt'],
  ['node_modules/@breezystack/lamejs/LICENSE','LAME-LICENSE.txt']
]) await copyFile(new URL(source,import.meta.url),new URL(name,output))
