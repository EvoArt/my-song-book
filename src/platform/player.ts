/** Playback. One thing plays at a time; its layers start on the same sample. */

export interface Layer {
  samples: Float32Array<ArrayBuffer>
  sampleRate: number
  gain?: number
}

let context: AudioContext | null = null
let stopCurrent: (() => void) | null = null

export function stop(): void {
  stopCurrent?.()
}

/** Resolves once sound has started. `position` is in seconds from the start, never before zero. */
export async function play(layers: Layer[], onEnd: () => void): Promise<{ position: () => number }> {
  stop()
  context ??= new AudioContext()
  const ctx = context
  await ctx.resume()
  const at = ctx.currentTime + 0.05
  const sources = layers.filter((l) => l.samples.length).map((layer) => {
    const buffer = ctx.createBuffer(1, layer.samples.length, layer.sampleRate)
    buffer.copyToChannel(layer.samples, 0)
    const source = ctx.createBufferSource()
    const gain = ctx.createGain()
    source.buffer = buffer
    gain.gain.value = layer.gain ?? 1
    source.connect(gain).connect(ctx.destination)
    source.start(at)
    return source
  })
  let left = sources.length
  const finish = () => {
    if (stopCurrent !== finish) return
    stopCurrent = null
    for (const s of sources) {
      s.onended = null
      s.stop()
    }
    onEnd()
  }
  stopCurrent = finish
  for (const s of sources) s.onended = () => --left === 0 && finish()
  if (!sources.length) finish()
  return { position: () => Math.max(0, ctx.currentTime - at - (ctx.outputLatency || 0)) }
}
