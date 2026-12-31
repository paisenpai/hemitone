// Dedicated job. Releasing the worker also releases the Wasm heap.
const block = 16384
self.onmessage = async ({data:{planes, rate, format, bitrate, effect}}) => {
  try {
    const {instance:{exports:e}} = await WebAssembly.instantiateStreaming(fetch('./engine.wasm'))
    e.__wasm_call_ctors?.()
    const count = planes.length, frames = planes[0].length
    const size = frames * count * 2
    const ptr = e.blood_alloc(block * 8, 16) >>> 0
    if (!ptr || !e.hemora_header(ptr,11,rate,count,size)) throw Error('Invalid parameters')
    const memory = e.memory.buffer
    const dest = ptr + block * 4
    const input = new Float32Array(memory,ptr,block)
    if (effect) {
      const {from,to,mode}=effect
      if (to-from<2 || from<0 || to>frames) throw Error('Select a longer range on this track.')
      let maximum=0
      if (mode===3) {
        for(const plane of planes)
          for(let j=from;j<to;j++) maximum=Math.max(maximum,Math.abs(plane[j]))
      }
      const factor=maximum>0 ? .89125094/maximum : 0
      for(const plane of planes) {
        if(mode===4) plane.subarray(from,to).reverse()
        else for(let j=from;j<to;j+=block) {
          const chunk=plane.subarray(j,Math.min(j+block,to))
          input.set(chunk)
          if(!e.hemora_effect(ptr,chunk.length,j-from,to-from,mode,factor)) throw Error('Invalid effect')
          chunk.set(input.subarray(0,chunk.length))
        }
      }
    }
    const peaks = new Float32Array(memory,dest,8192)
    const output = new Uint8Array(format==='peaks' ? 0 : 44+size)
    if (format==='peaks') peaks.fill(0)
    else output.set(new Uint8Array(memory,ptr,44))
    for (let start=0; start<frames; start+=block) {
      const n = Math.min(block,frames-start)
      for (const [channel,plane] of planes.entries()) {
        input.set(plane.subarray(start,start+n))
        const ok = format==='peaks'
          ? e.hemora_peaks(ptr,n,dest,peaks.length,start,frames)
          : e.hemora_pcm(ptr,n,dest,n*count,BigInt(count),BigInt(channel))
        if (!ok) throw Error('Invalid audio block')
      }
      if (format!=='peaks') output.set(new Uint8Array(memory,dest,n*count*2),44+start*count*2)
    }
    let bytes
    switch(format) {
      case 'peaks': bytes=peaks.slice(); break
      case 'wav': bytes=output; break
      case 'flac': {
        const capacity = size*2+65536
        const src = e.blood_alloc(size,16)>>>0
        const dst = e.blood_alloc(capacity,16)>>>0
        if (!src || !dst) throw Error('Insufficient memory')
        new Uint8Array(e.memory.buffer,src,size).set(output.subarray(44))
        const n = e.hemora_flac(src,size,dst,capacity,rate,count)
        if (!n) throw Error('FLAC encoding failed')
        bytes = new Uint8Array(e.memory.buffer,dst,n).slice()
        break
      }
      case 'mp3': {
        const {Mp3Encoder} = await import('./lame.js')
        const encoder = new Mp3Encoder(count,rate,bitrate)
        const pcm = new Int16Array(output.buffer,44)
        const chunks = []
        const left = new Int16Array(1152), right = new Int16Array(1152)
        for (let i=0;i<frames;i+=1152) {
          const n = Math.min(1152,frames-i)
          for (let j=0;j<n;j++) {
            left[j]=pcm[(i+j)*count]
            if (count===2) right[j]=pcm[(i+j)*2+1]
          }
          chunks.push(encoder.encodeBuffer(left.subarray(0,n),right.subarray(0,n)))
        }
        chunks.push(encoder.flush())
        bytes = new Uint8Array(await new Blob(chunks).arrayBuffer())
        break
      }
      case 'aiff': {
        bytes = new Uint8Array(54+size)
        const view = new DataView(bytes.buffer)
        const tag = (offset,s)=>bytes.set(new TextEncoder().encode(s),offset)
        tag(0,'FORM')
        view.setUint32(4,bytes.length-8)
        tag(8,'AIFFCOMM')
        view.setUint32(16,18)
        view.setUint16(20,count)
        view.setUint32(22,frames)
        view.setUint16(26,16)
        const exponent = Math.floor(Math.log2(rate))
        view.setUint16(28,16383+exponent)
        view.setUint32(30,rate*2**(31-exponent))
        tag(38,'SSND')
        view.setUint32(42,size+8)
        for(let i=0;i<size;i+=2) {
          bytes[54+i]=output[45+i]
          bytes[55+i]=output[44+i]
        }
        break
      }
      default: throw Error('Unknown format')
    }
    if(effect) postMessage({planes,peaks:bytes},[bytes.buffer,...planes.map(p=>p.buffer)])
    else postMessage(bytes,[bytes.buffer])
  } catch(error) {
    postMessage({error:error.message})
  }
}
