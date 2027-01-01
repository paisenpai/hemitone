import {execFileSync} from 'node:child_process'
import {mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=fileURLToPath(new URL('../',import.meta.url))
const out=resolve(root,'tests/tmp/native',process.platform+'-'+process.arch)
const windows=process.platform==='win32'
const library=resolve(out,windows?'hemitone.dll':'libhemitone.a')
const host=resolve(out,windows?'host.exe':'host')
const source=resolve(root,'tests/native.c')
const run=(cmd,args,cwd=out)=>execFileSync(cmd,args,{cwd,stdio:'inherit'})
mkdirSync(out,{recursive:true})

run(process.env.BLOOD || 'blood',['build','--emit',windows?'cdylib':'staticlib',
  '--emit-header',resolve(out,'hemitone.h'),'-o',library,'--opt','2'],resolve(root,'engine'))
if(windows) {
  run('cl',['/nologo','/W4','/I.',source,'hemitone.lib','/Fehost.exe'])
} else {
  const libs=process.platform==='linux'?['-lm','-ldl','-pthread']:[]
  run(process.env.CC || 'cc',['-std=c11','-Wall','-Wextra','-I.',source,library,...libs,'-o',host])
}
run(host,[])
console.log('Native audio checks passed on',process.platform,process.arch)
console.log('Engine:',library)
