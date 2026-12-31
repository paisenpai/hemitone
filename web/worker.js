// Each job owns its Wasm heap until the host terminates this worker.
self.onmessage = async ({data:{planes,rate}}) => {
  try {
    const {instance:{exports:e}} = await WebAssembly.instantiateStreaming(fetch('./engine.wasm'))
    e.__wasm_call_ctors?.()
    const count = planes.length, frames = planes[0].length
    const size = frames * count * 2
    const block = 16384
    const ptr = e.blood_alloc(block * 8, 16) >>> 0
    if (!ptr || !e.hemora_header(ptr, 11, rate, count, size)) throw Error('Invalid WAV parameters')
    const output = new Uint8Array(44 + size)
    const memory = e.memory.buffer
    output.set(new Uint8Array(memory, ptr, 44))
    const dest = ptr + block * 4
    const input = new Float32Array(memory, ptr, block)
    for (let start = 0; start < frames; start += block) {
      const n = Math.min(block, frames - start)
      for (const [channel, plane] of planes.entries()) {
        input.set(plane.subarray(start, start+n))
        if (!e.hemora_pcm(ptr, n, dest, n*count, BigInt(count), BigInt(channel)))
          throw Error('Invalid channel layout')
      }
      output.set(new Uint8Array(memory, dest, n*count*2), 44 + start*count*2)
    }
    postMessage(output, [output.buffer])
  } catch {
    postMessage(null)
  }
}
