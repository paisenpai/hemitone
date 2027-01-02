// WebCodecs emits raw Opus packets. Ogg Opus needs a stream header, comment
// packet, page checksums, and the final sample position including pre-skip.
const rate=48000
const config=(channels,bitrate)=>({
  codec:'opus',sampleRate:rate,numberOfChannels:channels,bitrate:bitrate*1000,
  opus:{format:'opus',frameDuration:20000}
})

export async function opusSupported() {
  if(!globalThis.AudioEncoder || !globalThis.AudioData) return false
  try {return (await AudioEncoder.isConfigSupported(config(2,128))).supported}
  catch {return false}
}

const table=Uint32Array.from({length:256},(_,n)=>{
  let crc=n<<24
  for(let i=0;i<8;i++) crc=(crc<<1)^((crc>>>31)?0x04c11db7:0)
  return crc
})

function page(serial,index,flags,position,packets) {
  const laces=[]
  let size=0
  for(const packet of packets) {
    size+=packet.length
    for(let n=packet.length;n>=255;n-=255) laces.push(255)
    laces.push(packet.length%255)
  }
  if(laces.length>255) throw Error('Too many Opus segments')
  const output=new Uint8Array(27+laces.length+size)
  output.set([79,103,103,83,0,flags]) // OggS
  const view=new DataView(output.buffer)
  view.setBigUint64(6,BigInt(position),true)
  view.setUint32(14,serial,true)
  view.setUint32(18,index,true)
  output[26]=laces.length
  output.set(laces,27)
  let pos=27+laces.length
  for(const packet of packets) {output.set(packet,pos);pos+=packet.length}
  let crc=0
  for(const byte of output) crc=(crc<<8)^table[(crc>>>24)^byte]
  view.setUint32(22,crc,true)
  return output
}

export async function encodeOpus(buffer,bitrate,channels,signal,progress) {
  const serial=crypto.getRandomValues(new Uint32Array(1))[0]
  let index=0,preSkip,frames=0,failure
  const pages=[],pending=[]
  function emit(flags,position,packets) {
    pages.push(page(serial,index++,flags,position,packets))
  }
  const encoder=new AudioEncoder({
    error:error=>{failure=error},
    output:(chunk,metadata)=>{
      if(failure) return
      try {
        if(index===0) {
          const head=new Uint8Array(metadata.decoderConfig?.description)
          if(head.length<19 || new TextDecoder().decode(head.subarray(0,8))!=='OpusHead')
            throw Error('Opus encoder returned no header')
          preSkip=new DataView(head.buffer).getUint16(10,true)
          emit(2,0,[head])
          const tags=new Uint8Array(16)
          tags.set(new TextEncoder().encode('OpusTags'))
          emit(0,0,[tags])
        }
        // Keep the last page until flush, so its granule can trim padding.
        if(pending.length===25) emit(0,frames,pending.splice(0))
        const packet=new Uint8Array(chunk.byteLength)
        chunk.copyTo(packet)
        pending.push(packet)
        frames+=Math.round(chunk.duration*rate/1e6)
      } catch(error) {failure=error}
    }
  })
  try {
    encoder.configure(config(channels,bitrate))
    for(let start=0;start<buffer.length;start+=rate) {
      signal.throwIfAborted()
      const n=Math.min(rate,buffer.length-start)
      const chunk=buffer.read?await buffer.read(start,start+n):buffer
      const offset=buffer.read?0:start
      const data=new Float32Array(n*channels)
      chunk.copyFromChannel(data.subarray(0,n),0,offset)
      if(channels===2) {
        chunk.copyFromChannel(data.subarray(n),chunk.numberOfChannels-1,offset)
      } else if(chunk.numberOfChannels===2) {
        const right=chunk.getChannelData(1)
        for(let i=0;i<n;i++) data[i]=(data[i]+right[offset+i])*.5
      }
      const input=new AudioData({format:'f32-planar',numberOfChannels:channels,numberOfFrames:n,sampleRate:rate,
        timestamp:Math.round(start*1e6/rate),data})
      try {encoder.encode(input)} finally {input.close()}
      progress('Encoding',start/buffer.length)
      while(encoder.encodeQueueSize>=2 && !failure) {
        signal.throwIfAborted()
        await new Promise(resolve=>setTimeout(resolve,5))
      }
      if(failure) throw failure
    }
    await encoder.flush()
    signal.throwIfAborted()
    if(failure) throw failure
    if(!pending.length || frames<buffer.length+preSkip) throw Error('Incomplete Opus stream')
    emit(4,buffer.length+preSkip,pending)
    return new Blob(pages,{type:'audio/ogg; codecs=opus'})
  } finally {if(encoder.state!=='closed') encoder.close()}
}
