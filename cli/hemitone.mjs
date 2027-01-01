#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {extname,parse,resolve,join} from 'node:path'
import {stat} from 'node:fs/promises'
import {analyze,convert,formats} from './audio.mjs'
import {readFileSync} from 'node:fs'

const pkg=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8'))
const help=`Hemitone ${pkg.version} · local audio tools

  hemitone convert <input> --to <format> [-o <output>] [options]
  hemitone analyze <input> [--json]

Formats: wav, aiff, flac, mp3, m4a, aac, ogg, opus
  -o, --output       Default: input directory and stem with new extension
      --bitrate      Lossy formats only, e.g. 192k
      --sample-rate  Output rate in Hz, e.g. 44100
      --channels     1 (mono) or 2 (stereo)
      --json         Write one JSON object to stdout
  -h, --help         Show this help
  -v, --version      Show version

  hemitone convert input.wav --to mp3 --bitrate 192k
  hemitone analyze input.wav --json

Requires ffmpeg and ffprobe on PATH. Existing files are never replaced.`

function usage(message) {
  throw Object.assign(Error(message+' Run hemitone --help.'),{usage:true})
}
function options() {
  const string={type:'string'}
  let args
  try {
    args=parseArgs({allowPositionals:true,options:{
      help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'},json:{type:'boolean'},
      to:string,output:{...string,short:'o'},bitrate:string,'sample-rate':string,channels:string
    }})
  } catch(e) {usage(e.message)}
  const {values:v,positionals:[command,path,...extra]}=args
  if(v.help || process.argv.length===2) return help
  if(v.version) return pkg.version
  if(!['analyze','convert'].includes(command) || !path || extra.length)
    usage('Expected convert or analyze and one local input file.')
  for(const p of [path,v.output]) {
    if(p!==undefined && (!p || /^[a-z][a-z0-9+.-]*:\/\//i.test(p) || /^[\\/]{2}/.test(p)))
      usage('Use local file paths only.')
  }
  const input=resolve(path)
  if(command==='analyze') {
    if(Object.keys(v).some(k=>k!=='json')) usage('Only --json applies to analyze.')
    return {command,input,json:v.json}
  }
  const format=v.to?.toLowerCase()
  if(!Object.hasOwn(formats,format)) usage('Choose an output format with --to.')
  const {dir,name}=parse(input)
  const output=v.output===undefined?join(dir,name+'.'+format):resolve(v.output)
  if(extname(output).toLowerCase()!=='.'+format) usage('Output extension must match --to.')
  if(output===input) usage('Choose a different path with --output.')
  const {bitrate,channels,'sample-rate':rate}=v
  if(channels!==undefined && !['1','2'].includes(channels)) usage('Channels must be 1 or 2.')
  const spec=formats[format]
  if(rate!==undefined && !spec.rates.includes(rate)) usage('Supported rates for '+format+': '+spec.rates.join(', ')+'.')
  if(bitrate!==undefined) {
    if(!spec.max) usage('Bitrate only applies to lossy output.')
    if(!/^[1-9]\d{1,2}k?$/.test(bitrate) || parseInt(bitrate)<32 || parseInt(bitrate)>spec.max)
      usage('Bitrate must be 32–'+spec.max+' kbps.')
    if(format==='mp3' && ![32,40,48,56,64,80,96,112,128,160,192,224,256,320].includes(parseInt(bitrate)))
      usage('Unsupported MP3 bitrate. Try 128k, 192k or 320k.')
  }
  return {command,input,output,format,channels,rate,bitrate:bitrate && parseInt(bitrate)+'k',json:v.json}
}

try {
  const args=options()
  if(typeof args==='string') console.log(args)
  else {
    const info=await stat(args.input)
    if(!info.isFile() || !info.size) throw Error('Expected a nonempty audio file: '+args.input)
    const result=await (args.command==='convert'?convert(args):analyze(args))
    const db=value=>value===null?'-inf':value.toFixed(2)
    if(args.json) console.log(JSON.stringify(result))
    else if(args.command==='convert') console.log(result.output)
    else console.log([
      result.input,
      result.codec+' · '+result.sampleRate+' Hz · '+result.channels+' channel(s)',
      'Duration: '+result.durationSeconds.toFixed(3)+' s',
      'Peak: '+db(result.peakDbfs)+' dBFS',
      'RMS: '+db(result.rmsDbfs)+' dBFS',
      'Full-scale samples: '+result.clippedSamples
    ].join('\n'))
  }
} catch(e) {
  console.error('hemitone: '+e.message)
  process.exitCode=e.usage?2:1
}
