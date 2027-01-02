// Build only fixed FFmpeg filters from validated numeric arguments.
export function editOptions(values,usage) {
  const edits={}
  if(values['trim-silence']) edits.trim=true
  for(const [key,min,max] of [['tempo',50,200],['pitch',-12,12],['denoise',1,30],['normalize',-36,-9],['limiter',-20,0]]) {
    if(values[key]===undefined) continue
    const value=Number(values[key])
    if(!values[key].trim() || !Number.isFinite(value) || value<min || value>max)
      usage('--'+key+' must be between '+min+' and '+max+'.')
    edits[key]=value
  }
  return Object.keys(edits).length?{edits}:{}
}

export function editFilters(edits,rate) {
  if(!edits) return []
  const {pitch=0,tempo=100,denoise}=edits
  const filters=[]
  if(denoise) filters.push('afftdn=nr='+denoise+':nf=-40:tn=1')
  const shifted=Math.round(rate*2**(pitch/12))
  if(shifted!==rate) filters.push('asetrate='+shifted,'aresample='+rate)
  // Counter the pitch shift's speed change before applying the requested
  // tempo. Keep each stage in the 0.5–2 range for overlap-add processing.
  let factor=tempo/100*rate/shifted
  while(factor<.5 || factor>2) {
    const stage=factor<.5 ? .5 : 2
    filters.push('atempo='+stage)
    factor/=stage
  }
  if(factor!==1) filters.push('atempo='+factor)
  if(edits.normalize!==undefined) filters.push('loudnorm=I='+edits.normalize+':TP=-1:LRA=11')
  if(edits.limiter!==undefined) filters.push('alimiter=limit='+10**(edits.limiter/20)+':level=0:latency=1')
  return filters
}
