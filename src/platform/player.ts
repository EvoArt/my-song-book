/**
 * Playback. One thing plays at a time; its layers start on the same sample.
 *
 * A layer with a shift goes through Signalsmith Stretch, which moves pitch and speed apart from each other. One without
 * plays as it is, so a recording nobody has shifted sounds exactly as it was made.
 */
import type { StretchNode } from 'signalsmith-stretch'
import workletUrl from 'signalsmith-stretch?url'
import type { Shift } from '../core/model'

export interface Layer {
  samples: Float32Array<ArrayBuffer>
  sampleRate: number
  gain?: number
  shift?: Shift
  /** A voice: kept sounding like the same person when its pitch moves. */
  voice?: boolean
}

export interface Playing {
  /** Seconds of playing since the start of the layers, never before zero. With a shift that is not the recording's own seconds. */
  position: () => number
}

export const isShifted = (s?: Shift): s is Shift => !!s && (s.semitones !== 0 || s.rate !== 1)

let context: AudioContext | null = null
let spectrum: AnalyserNode | null = null
const frequencyBins = new Uint8Array(1024)
let stopCurrent: (() => void) | null = null
/** Counts calls to `play`, so that one overtaken while it was getting ready does not start. */
let plays = 0
/** Stretch nodes not in use. Each keeps working while it exists, so they are kept and used again rather than made anew. */
const idle: StretchNode[] = []

export function stop(): void {
  stopCurrent?.()
}

export const spectrumBands = [63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const

/** Peak magnitude in the octave around each display frequency. The analyser passes audio through unchanged. */
export function readSpectrum(levels: Uint8Array): void {
  if (!spectrum || !stopCurrent) {
    levels.fill(0)
    return
  }
  spectrum.getByteFrequencyData(frequencyBins)
  const binsPerHz = spectrum.fftSize / spectrum.context.sampleRate
  for (let i = 0; i < spectrumBands.length; i++) {
    const center = spectrumBands[i] * binsPerHz
    const from = Math.max(1, Math.round(center / Math.SQRT2))
    const to = Math.min(frequencyBins.length, Math.round(center * Math.SQRT2))
    let peak = 0
    for (let bin = from; bin < to; bin++) peak = Math.max(peak, frequencyBins[bin])
    levels[i] = peak
  }
}

async function stretchNode(ctx: AudioContext): Promise<StretchNode> {
  const { default: create } = await import('signalsmith-stretch')
  // A file of the app's own rather than the blob URL it would otherwise make, which a web view may refuse.
  create.moduleUrl = workletUrl
  return idle.pop() ?? create(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
}

/** The stretch node reads its input at the context's rate, so a recording made at another one is converted first. */
export async function atRate(samples: Float32Array<ArrayBuffer>, from: number, to: number): Promise<Float32Array<ArrayBuffer>> {
  if (from === to) return samples
  const offline = new OfflineAudioContext(1, Math.ceil((samples.length * to) / from), to)
  const buffer = offline.createBuffer(1, samples.length, from)
  buffer.copyToChannel(samples, 0)
  const source = offline.createBufferSource()
  source.buffer = buffer
  source.connect(offline.destination)
  source.start()
  return (await offline.startRendering()).getChannelData(0)
}

/** A layer as it would be heard, at its own sample rate, worked out faster than it plays. For trials, and for measuring. */
export async function render(layer: Layer): Promise<Float32Array<ArrayBuffer>> {
  const { samples, sampleRate, shift = { semitones: 0, rate: 1 } } = layer
  const { default: create } = await import('signalsmith-stretch')
  create.moduleUrl = workletUrl
  const seconds = samples.length / sampleRate / shift.rate
  // The node needs its own delay's worth of time ahead, as when playing. A guess at it first, as it cannot be asked
  // before the node exists and the node cannot be made before the context.
  const ahead = 0.5
  const ctx = new OfflineAudioContext(1, Math.ceil((ahead + seconds) * sampleRate), sampleRate)
  const node = await create(ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
  if ((await node.latency()) > ahead) throw new Error('The stretch needs more time ahead than was allowed')
  await node.addBuffers([samples])
  await node.schedule({ output: ahead, active: true, input: 0, ...shift, formantCompensation: !!layer.voice })
  node.connect(ctx.destination)
  const out = (await ctx.startRendering()).getChannelData(0)
  return out.slice(Math.round(ahead * sampleRate))
}

/**
 * Resolves once sound has been scheduled. `from` is seconds of playing to skip, as `position` counts them; a shifted
 * layer at rate 2 starts `2 × from` seconds into its own audio.
 */
export async function play(layers: Layer[], onEnd: () => void, from = 0): Promise<Playing> {
  stop()
  const mine = ++plays
  context ??= new AudioContext()
  const ctx = context
  if (!spectrum) {
    spectrum = ctx.createAnalyser()
    spectrum.fftSize = frequencyBins.length * 2
    spectrum.connect(ctx.destination)
  }
  const output = spectrum
  await ctx.resume()
  const live = layers.filter((l) => l.samples.length)
  const nodes = await Promise.all(
    live.map(async (l) => {
      if (!isShifted(l.shift)) return null
      const node = await stretchNode(ctx)
      await node.addBuffers([await atRate(l.samples, l.sampleRate, ctx.sampleRate)])
      return node
    }),
  )
  const release = () => {
    for (const node of nodes) {
      if (!node) continue
      node.disconnect()
      void node.stop()
      void node.dropBuffers()
      idle.push(node)
    }
  }
  if (mine !== plays) {
    release()
    return { position: () => 0 }
  }
  // The stretch needs a little time ahead to make up for its own delay.
  const ahead = Math.max(0.05, ...(await Promise.all(nodes.map((n) => n?.latency() ?? 0))))
  const at = ctx.currentTime + ahead
  let end = at
  const sources: AudioScheduledSourceNode[] = []

  live.forEach((layer, i) => {
    const gain = ctx.createGain()
    gain.gain.value = layer.gain ?? 1
    gain.connect(output)
    const seconds = layer.samples.length / layer.sampleRate
    const node = nodes[i]
    if (node && layer.shift) {
      const { rate, semitones } = layer.shift
      node.connect(gain)
      // One change only, and no stop for the end: the node forgets any change still to come when it is given another, so
      // that would cancel the start and play nothing at all. Past the end of its audio it is silent anyway.
      void node.schedule({ output: at, active: true, input: from * rate, rate, semitones, formantCompensation: !!layer.voice })
      end = Math.max(end, at + Math.max(0, seconds / rate - from))
    } else {
      const buffer = ctx.createBuffer(1, layer.samples.length, layer.sampleRate)
      buffer.copyToChannel(layer.samples, 0)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.connect(gain)
      if (from < seconds) source.start(at, from)
      sources.push(source)
      end = Math.max(end, at + seconds - from)
    }
  })

  // One clock says when everything has finished, shifted or not.
  const clock = ctx.createConstantSource()
  const silent = ctx.createGain()
  silent.gain.value = 0
  clock.connect(silent).connect(ctx.destination)
  clock.start(at)
  clock.stop(end)

  const finish = () => {
    if (stopCurrent !== finish) return
    stopCurrent = null
    clock.onended = null
    clock.stop()
    for (const s of sources) {
      try {
        s.stop()
      } catch {
        // Never started: it began after its end.
      }
    }
    release()
    // A stretch node works on silence while the context runs, which a phone would feel.
    if (idle.length) void ctx.suspend()
    onEnd()
  }
  stopCurrent = finish
  clock.onended = finish
  return { position: () => from + Math.max(0, ctx.currentTime - at - (ctx.outputLatency || 0)) }
}
