// Dedicated job. Releasing the worker also releases the Wasm heap.
const block = 16384
let e,ptr,encoder
self.onmessage = async ({data:{planes, rate, format, bitrate, effect, final=true}}) => {
  try {
    if(!e) {
      const {instance}=await WebAssembly.instantiateStreaming(fetch('./engine.wasm'))
      e=instance.exports
      e.__wasm_call_ctors?.()
      ptr=e.blood_alloc(block * 8 + (rate+4)*4, 16) >>> 0
    }
    const count = planes.length, frames = planes[0].length
    const size = frames * count * 2
    if (!ptr || !e.hemitone_header(ptr,11,rate,count,size)) throw Error('Invalid parameters')
    const memory = e.memory.buffer
    const dest = ptr + block * 4
    const input = new Float32Array(memory,ptr,block)
    if (effect) {
      const {from,to,mode,value}=effect
      if (to-from<2 || from<0 || to>frames) throw Error('Select a longer range on this track.')
      if(mode==='analyze') {
        let peak=0,energy=0,clipped=0
        for(const plane of planes) for(let i=from;i<to;i++) {
          const magnitude=Math.abs(plane[i])
          peak=Math.max(peak,magnitude)
          energy+=magnitude*magnitude
          if(magnitude>=1) clipped++
        }
        postMessage({peak,rms:Math.sqrt(energy/((to-from)*count)),clipped})
        return
      }
      function filter(segment,id,amount,coefficient=0,delay=0) {
        const length=4+Math.round(rate*delay)
        const state=new Float32Array(memory,dest,length)
        state.fill(0)
        if(id===8) state[1]=1
        for(let i=0;i<segment.length;i+=block) {
          const chunk=segment.subarray(i,i+block)
          input.set(chunk)
          if(!e.hemitone_filter(ptr,chunk.length,dest,length,id,amount,coefficient))
            throw Error('Invalid filter settings')
          chunk.set(input.subarray(0,chunk.length))
        }
      }
      let maximum=0
      if (mode===3) {
        for(const plane of planes)
          for(let j=from;j<to;j++) maximum=Math.max(maximum,Math.abs(plane[j]))
      }
      const factor=maximum>0 ? .89125094/maximum : 0
      for(const plane of planes) {
        const segment=plane.subarray(from,to)
        if(mode===4) segment.reverse()
        else if(mode===19) {
          // Parallel feedback delays, with the wet signal confined to the selection.
          const dry=segment.slice()
          const line=new Float32Array(dry.length)
          for(const delay of [.0297,.0371,.0411,.0437]) {
            line.set(dry)
            filter(line,16,value/400,.72,delay)
            for(let i=0;i<segment.length;i++) segment[i]+=line[i]-dry[i]
          }
        } else if(mode>=5) {
          let amount=value,coefficient=0,delay=0
          if(mode>=6 && mode<=9) {
            amount=10**(value/20)
            coefficient=Math.exp(-1/(rate*.08))
          }
          if(mode>=10 && mode<=13) {
            const hz=mode===12?220:mode===13?3500:value
            coefficient=1-Math.exp(-2*Math.PI*hz/rate)
            if(mode>=12) amount=10**(value/20)
          }
          if(mode===15) {amount=.7;coefficient=value/rate}
          if(mode===16) {amount=.45;coefficient=.4;delay=value/1000}
          if(mode===17) {amount=2*Math.cos(2*Math.PI*value/rate);coefficient=.9995}
          if(mode===18) amount=segment.reduce((sum,x)=>sum+x,0)/segment.length
          filter(segment,mode,amount,coefficient,delay)
        }
        else for(let j=from;j<to;j+=block) {
          const chunk=plane.subarray(j,Math.min(j+block,to))
          input.set(chunk)
          if(!e.hemitone_effect(ptr,chunk.length,j-from,to-from,mode,factor)) throw Error('Invalid effect')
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
          ? e.hemitone_peaks(ptr,n,dest,peaks.length,start,frames)
          : e.hemitone_pcm(ptr,n,dest,n*count,BigInt(count),BigInt(channel))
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
        const n = e.hemitone_flac(src,size,dst,capacity,rate,count)
        if (!n) throw Error('FLAC encoding failed')
        bytes = new Uint8Array(e.memory.buffer,dst,n).slice()
        break
      }
      case 'mp3': {
        if(!encoder) {
          const {Mp3Encoder}=await import('./lame.js')
          encoder=new Mp3Encoder(count,rate,bitrate)
        }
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
        if(final) chunks.push(encoder.flush())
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
