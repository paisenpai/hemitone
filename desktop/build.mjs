import {execFileSync} from 'node:child_process'
import {mkdirSync, readFileSync, writeFileSync, copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {types} from '../assets.mjs'

if(process.platform!=='win32') throw Error('Build the Windows package on Windows.')
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit'})
run(process.execPath,['build-site.mjs'])
mkdirSync('desktop/obj',{recursive:true})
const out=resolve('desktop/obj/windows')
// ICO can contain the original PNG without resampling.
const png=readFileSync('web/icon-192.png')
const header=Buffer.alloc(22)
header[2]=header[4]=header[10]=1
header[6]=header[7]=192
header[12]=32
header.writeUInt32LE(png.length,14)
header.writeUInt32LE(header.length,18)
writeFileSync('desktop/obj/Hemitone.ico',Buffer.concat([header,png]))
run('dotnet',['publish','desktop','-c','Release','-o',out,...process.argv.slice(2)])
mkdirSync(resolve(out,'editor/fonts'),{recursive:true})
for(const file of [...Object.keys(types),'LICENSE.txt','BLOOD-LICENSE.txt','LAME-LICENSE.txt','whisper-license.txt','fonts/syne-LICENSE.txt','fonts/space-grotesk-LICENSE.txt']) {
  copyFileSync(resolve('dist',file),resolve(out,'editor',file))
  if(!readFileSync(resolve(out,'editor',file)).equals(readFileSync(resolve('dist',file))))
    throw Error('Packaged asset mismatch: '+file)
}
run('tar.exe',['-a','-cf',resolve('desktop/Hemitone-win-x64.zip'),'-C',out,'.'])
console.log(out)
