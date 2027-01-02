import {packager} from '@electron/packager'
import {mkdirSync,mkdtempSync,copyFileSync,writeFileSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve,join} from 'node:path'
import {types} from '../../assets.mjs'
import {fileURLToPath} from 'node:url'

process.chdir(fileURLToPath(new URL('../../',import.meta.url)))
const {platform,arch}=process
const run=(cmd,args)=>execFileSync(cmd,args,{stdio:'inherit'})
const stage=process.argv.includes('--stage')
if(!stage && !['linux-x64','darwin-arm64'].includes(platform+'-'+arch)) throw Error('Build on Linux x64 or macOS ARM64.')
run(process.execPath,['build-site.mjs'])
mkdirSync('desktop/obj',{recursive:true})
const dir=mkdtempSync(resolve('desktop/obj/source-'))
mkdirSync(join(dir,'editor/fonts'),{recursive:true})
const {name,productName,version,main}=JSON.parse(readFileSync('desktop/electron/package.json'))
writeFileSync(join(dir,'package.json'),JSON.stringify({name,productName,version,main}))
writeFileSync(join(dir,'assets.json'),JSON.stringify(types))
copyFileSync('desktop/electron/'+main,join(dir,main))
for(const file of [...Object.keys(types),'LICENSE.txt','BLOOD-LICENSE.txt','LAME-LICENSE.txt','whisper-license.txt','fonts/syne-LICENSE.txt','fonts/space-grotesk-LICENSE.txt'])
  copyFileSync('dist/'+file,join(dir,'editor',file))
if(stage) process.exit(0)
const mac=platform==='darwin'
const [out]=await packager({dir,out:resolve('desktop/obj'),name:productName,arch,platform,
  appBundleId:'dev.hemitone.editor',electronVersion:'45.8.3',prune:false,overwrite:true,
  extendInfo:{NSMicrophoneUsageDescription:'Record a microphone track in your local project.'}})
if(mac) {
  const bundle=join(out,'Hemitone.app')
  run('codesign',['--force','--deep','--sign','-',bundle])
  run('codesign',['--verify','--deep','--strict',bundle])
  run('ditto',['-c','-k','--keepParent',bundle,'desktop/Hemitone-macOS-arm64.zip'])
} else run('tar',['-czf','desktop/Hemitone-linux-x64.tar.gz','-C',out,'.'])
