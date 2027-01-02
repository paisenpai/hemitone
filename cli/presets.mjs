import {formats,probe} from './audio.mjs'

export const presets={
  voice:{to:'mp3',bitrate:'128k','sample-rate':'44100',channels:'1'},
  music:{to:'mp3',bitrate:'320k','sample-rate':'44100'},
  archive:{to:'flac','sample-rate':'48000'},
  video:{to:'wav','sample-rate':'48000'}
}

export function applyPreset(values,usage) {
  if(values.preset===undefined) return
  const key=values.preset.toLowerCase()
  if(!Object.hasOwn(presets,key)) usage('Choose a preset: '+Object.keys(presets).join(', ')+'.')
  const defaults=presets[key]
  if(values.to && values.to.toLowerCase()!==defaults.to)
    usage('The '+key+' preset requires '+defaults.to+' output. Omit --to or choose another preset.')
  for(const [option,value] of Object.entries(defaults)) values[option]??=value
}

// Only probe stream headers. Compressed sizes depend on content and encoder settings.
export async function estimate({input,output,format,channels,rate,bitrate,edits}) {
  const source=await probe(input)
  const count=Number(channels)||Math.min(2,source.channels)
  const sampleRate=Number(rate)||(formats[format].rates.includes(String(source.sampleRate))?source.sampleRate:48000)
  const durationSeconds=source.durationSeconds>0?source.durationSeconds*100/(edits?.tempo??100):null
  let estimatedBytes=null,basis='unknown duration'
  if(durationSeconds) {
    const pcm=Math.round(durationSeconds*sampleRate)*count*2
    if(format==='wav' || format==='aiff') {
      estimatedBytes=pcm+(format==='wav'?44:54)
      basis='16-bit PCM plus standard header'
    } else if(format==='flac') {
      estimatedBytes=Math.round(pcm*.6)
      basis='roughly 60% of 16-bit PCM, varies by content'
    } else if(bitrate) {
      estimatedBytes=Math.round(parseInt(bitrate)*125*durationSeconds)
      basis='target bitrate excluding container overhead'
    } else basis='specify --bitrate for a target size'
  }
  return {input,output,format,sampleRate,channels:count,durationSeconds,estimatedBytes,basis}
}
