#!/usr/bin/env node
import {parseArgs} from 'node:util'
import {extname,parse,resolve,join} from 'node:path'
import {applyPreset,estimate,presets} from './presets.mjs'
import {editOptions} from './editing.mjs'
import {batch,discover} from './batch.mjs'
import {applyPipeline,metadata,pipelineKeys,watch} from './automation.mjs'
import {analyze,convert,formats,job} from './audio.mjs'
import {download,downloadOptions,downloadFlags} from './download.mjs'
import {readFileSync,statSync} from 'node:fs'

const pkg=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8'))
const help=`Hemitone ${pkg.version} · local audio tools

  hemitone convert <input...> (--to <format> | --preset <name>) [-o <output>] [options]
  hemitone batch <files, folders or globs...> (--to <format> | --preset <name>) [options]
  hemitone process interview.wav --denoise 12 --trim-silence --normalize -16 --to mp3
  hemitone extract recording.mp4 --to flac  (first audio stream)
  hemitone watch <folder> -d <separate folder> --pipeline recipe.json [--once]
  hemitone download "<URL>" [--inspect] [--playlist] [--to mp3] [-d folder]
  hemitone serve [--port 47837]  (local editor with URL imports)
  hemitone transcribe <input> --model <ggml.bin> [--language en] [--search text] [-o file.srt|file.vtt]
  hemitone analyze <input> [--json]
  hemitone spectrum <input> [-o plot.svg] [--json]
  hemitone spectrogram <input> -o plot.svg [--json]
  hemitone normalize <input> --lufs=-16 -o leveled.wav [--json]

Formats: wav, aiff, flac, mp3, m4a, aac, ogg, opus
  -o, --output       Single output file (default: beside the input)
  -d, --output-dir   Batch directory, created if needed (default: beside inputs)
      --name         Batch stem template, e.g. "{index}-{name}"
      --preset       voice, music, archive or video (sets format and quality)
      --estimate     Estimate output bytes without writing files
      --tempo        Speed in percent, 50 to 200, preserving pitch
      --pitch        Semitones, -12 to 12 (example: --pitch=-2)
      --denoise      Noise reduction in dB, 1 to 30
      --trim-silence Trim edges below -50 dBFS, preserving internal pauses
      --normalize    Target -36 to -9 LUFS (single-pass FFmpeg loudnorm)
      --limiter      Sample ceiling in dBFS before encoding, -20 to 0
      --pipeline     Local JSON, e.g. {"to":"mp3","normalize":-16,"trim-silence":true}
      --title, --artist, --album, --cover <PNG/JPEG>   MP3, FLAC or M4A
      --once         Watch one scan only. Continuous watch emits JSON per batch.
      --inspect      Preview items without saving media (download only)
      --playlist     Download up to 50 items in order (default: one)
      --quality      Source audio: best (default) or smallest
      --embed-thumbnail  Include available cover art in MP3, FLAC or M4A
      --transcribe --model <ggml.bin> [--language en]  Also save SRT
      --bitrate      Lossy formats only, e.g. 192k
      --sample-rate  Output rate in Hz, e.g. 44100
      --channels     1 (mono) or 2 (stereo)
      --json         JSON on stdout. Batch: succeeded, failed, results[]
  -h, --help         Show this help or use --help --json for agents
  -v, --version      Show version

  hemitone convert input.wav --to mp3 --bitrate 192k
  hemitone analyze input.wav --json

  hemitone batch downloads "takes/**/*.wav" --to flac -d out --json

Folders scan one level. Quote ** globs for nested files. Name conflicts get (2), (3)…
Exit: 0 success, 1 failed, 2 usage, 3 partial success, 130 interrupted, 143 terminated.
Requires ffmpeg and ffprobe on PATH. Transcription also requires local whisper-cli.
URL imports use yt-dlp on PATH and contact the source. Only use authorized URLs.
Downloads default to MP3 in the current folder. Quote URLs, including query strings.
Existing files are never replaced. Watch rescans existing files on restart.`

const commandHelp={
  download:`hemitone download "<URL>" [--playlist] [--inspect | conversion options] [--json]

  hemitone download "<URL>" --playlist --inspect --json
  hemitone download "<URL>" --to mp3 --bitrate 192k --embed-thumbnail
  hemitone download "<URL>" --playlist -d episodes --name "{index}-{name}"
  hemitone download "<URL>" --transcribe --model ggml-tiny.en.bin

Quote one public HTTP(S) URL you have permission to download. Requires yt-dlp
on PATH. Downloads contact the source directly. FFmpeg converts audio locally.

  --inspect          Preview source details without saving media
  --playlist         First 50 items, one at a time (default one item)
  --quality          Source stream, best (default) or smallest
  --to               Output format, default MP3. Accepts presets and pipelines.
  -o, --output       Exact output file for a single item. Must be new.
  -d, --output-dir   Folder for automatic names (default current directory)
  --name             Stem template with {index} and {name}. Conflicts get numbered.
  --embed-thumbnail  Add available artwork to MP3, FLAC or M4A with source tags
  --transcribe       Save SRT alongside audio. Requires whisper-cli and --model.
                     Choose --language en (default), auto or a language code.
  --json             Preview items or a report with succeeded, failed and results

See hemitone --help for conversion settings and exit codes.`,
  serve:`hemitone serve [--port 47837]

Open the printed address on this computer. Keep the terminal open while
importing links. Press Ctrl+C to stop. Choose a port from 1024 to 65535.
URL imports require yt-dlp, ffmpeg and ffprobe on PATH.`
}

function usage(message) {
  throw Object.assign(Error(message+' Run hemitone --help.'),{usage:true})
}
function options() {
  const string={type:'string'}
  let args
  try {
    const argv=process.argv.slice(2)
    for(let i=0;i<argv.length && argv[i]!=='--';i++) {
      if(['--pitch','--normalize','--limiter'].includes(argv[i]) && /^-\d/.test(argv[i+1]))
        argv.splice(i,2,argv[i]+'='+argv[i+1])
    }
    args=parseArgs({args:argv,allowPositionals:true,options:{
      help:{type:'boolean',short:'h'},version:{type:'boolean',short:'v'},json:{type:'boolean'},
      preset:string,estimate:{type:'boolean'},tempo:string,pitch:string,denoise:string,
      pipeline:string,'trim-silence':{type:'boolean'},normalize:string,limiter:string,once:{type:'boolean'},
      title:string,artist:string,album:string,cover:string,...downloadFlags,
      to:string,'output-dir':{...string,short:'d'},name:string,output:{...string,short:'o'},bitrate:string,'sample-rate':string,channels:string
    }})
  } catch(e) {usage(e.message)}
  const {values:v,positionals:[command,path,...extra]}=args
  if(v.help && !v.json && Object.hasOwn(commandHelp,command)) return commandHelp[command]
  if(v.help || process.argv.length===2) return v.json?JSON.stringify({
    version:pkg.version,localOnly:false,localProcessing:true,commands:['convert','batch','process','extract','watch','download','serve','transcribe','analyze','spectrum','spectrogram','normalize'],
    download:{source:'yt-dlp',quality:['best','smallest'],maxItems:50,defaultFormat:'mp3',
      flags:Object.keys(downloadFlags),artworkFormats:['mp3','flac','m4a'],report:['succeeded','failed','results']},
    serve:{host:'127.0.0.1',port:47837},
    formats,presets,pipelineKeys,editRanges:{tempo:[50,200],pitch:[-12,12],denoise:[1,30],normalize:[-36,-9],limiter:[-20,0]},
    normalize:{formats:['wav','flac','aiff'],lufs:[-36,-9]},
    exitCodes:{success:0,failure:1,usage:2,partial:3,interrupted:130,terminated:143},help
  }):help
  if(v.version) return pkg.version
  if(command==='download' && !path) usage('Supply a quoted HTTP or HTTPS URL for download.')
  if(command!=='download' && Object.keys(downloadFlags).some(k=>Object.hasOwn(v,k)))
    usage('URL options require the download command.')
  if(!['analyze','convert','batch','process','extract','watch','download'].includes(command) || !path || (command==='analyze' && extra.length))
    usage('Expected a command and local input.')
  if(v.once && command!=='watch') usage('Only watch accepts --once.')
  const remote=command==='download'
  for(const p of [remote?undefined:path,...extra,v.output,v['output-dir'],v.pipeline,v.cover,v.model]) {
    if(p!==undefined && (!p || /^[a-z][a-z0-9+.-]*:\/\//i.test(p) || /^[\\/]{2}/.test(p)))
      usage('Use local file paths only.')
  }
  const input=remote?null:resolve(path)
  const acquisition=remote?downloadOptions(path,extra,v,usage):null
  if(acquisition?.inspect) return {command,...acquisition,json:v.json}
  if(command==='analyze') {
    if(Object.keys(v).some(k=>k!=='json')) usage('Only --json applies to analyze.')
    const info=statSync(input)
    if(!info.isFile() || !info.size) throw Error('Expected a nonempty audio file: '+input)
    return {command,input,json:v.json}
  }
  applyPipeline(v,usage)
  applyPreset(v,usage)
  if(remote) v.to??='mp3'
  const format=v.to?.toLowerCase()
  if(!Object.hasOwn(formats,format)) usage('Choose an output format with --to.')
  const outputDir=v['output-dir'] && resolve(v['output-dir'])
  const template=v.name??'{name}'
  if(!template.trim() || /[<>:"/\\|?*\x00-\x1f{}]/.test(template.replace(/\{(name|index)\}/g,'')) || /^[.]+$/.test(template))
    usage('Use a filename stem with {name} and/or {index}, without directory separators.')
  const source=input && parse(input)
  const output=v.output!==undefined?resolve(v.output):source && join(source.dir,source.name+'.'+format)
  if(output && extname(output).toLowerCase()!=='.'+format) usage('Output extension must match --to.')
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
  const opts={...editOptions(v,usage),...metadata(v,format,usage),estimate:!!v.estimate,format,channels,rate,bitrate:bitrate && parseInt(bitrate)+'k',json:v.json}
  if(remote) {
    if(acquisition.artwork && !['mp3','flac','m4a'].includes(format))
      usage('Embedding thumbnails requires MP3, FLAC or M4A.')
    return {...opts,...acquisition,command,output,outputDir,template}
  }
  if(command==='watch') {
    if(extra.length || !outputDir || v.output || v.estimate) usage('Supply one folder and --output-dir for watch, without --estimate.')
    return {...opts,command,input,template,outputDir,once:v.once}
  }
  const {entries,expanded}=discover([path,...extra])
  if(command==='batch' || extra.length || outputDir || v.name!==undefined || expanded) {
    if(v.output!==undefined) usage('Use --output-dir for batch jobs.')
    return {...opts,command:'batch',entries,template,outputDir}
  }
  if(output===input) usage('Choose a different path with --output.')
  if(entries[0].error) throw Error(entries[0].error)
  return {...opts,command:'convert',input,output}
}

const interrupt=()=>job.abort(Object.assign(Error('Interrupted.'),{exitCode:130}))
const terminate=()=>job.abort(Object.assign(Error('Terminated.'),{exitCode:143}))
process.once('SIGINT',interrupt)
process.once('SIGTERM',terminate)
try {
  const showHelp=process.argv.slice(3).some(a=>['-h','--help','-v','--version'].includes(a))
  if(process.argv[2]==='serve' && !showHelp) {
    const {serve}=await import('./companion.mjs')
    await serve(process.argv.slice(3))
  } else if(process.argv[2]==='transcribe' && !showHelp) {
    const {transcribe}=await import('./transcribe.mjs')
    process.exitCode=await transcribe(process.argv.slice(3))
  } else if(['spectrum','spectrogram','normalize'].includes(process.argv[2]) && !showHelp) {
    const {pro}=await import('./pro.mjs')
    await pro(process.argv.slice(2))
  } else await main()
} catch(e) {
  console.error('hemitone: '+e.message)
  process.exitCode=e.usage?2:1
} finally {
  process.off('SIGINT',interrupt)
  process.off('SIGTERM',terminate)
  if(job.signal.aborted) process.exitCode=job.signal.reason.exitCode
}

async function main() {
  const args=options()
  if(typeof args==='string') console.log(args)
  else if(args.command==='download') await download(args)
  else if(args.command==='batch') await batch(args)
  else if(args.command==='watch') await watch(args)
  else {
    const operation=args.command==='analyze'?analyze:args.estimate?estimate:convert
    const result=await operation(args)
    const db=value=>value===null?'-inf':value.toFixed(2)
    if(args.json) console.log(JSON.stringify(result))
    else if(args.estimate) console.log(result.output+' · '+(result.estimatedBytes??'unknown')+' bytes')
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
}
