/** The microphone. */

import { isApp, keepAwake } from './native'

export type Fault = 'insecure' | 'refused' | 'noDevice' | 'failed' | 'noAudio' | 'silence' | 'quiet' | null

export interface Take {
  samples: Float32Array<ArrayBuffer>
  sampleRate: number
  peak: number
  fault: Fault
}

/** Below this nothing useful can be heard in the take. */
const QUIET_PEAK = 0.005

/** The only place these are worded. Each fault has a different fix, so they must not be lumped together. */
export function describeFault(fault: Exclude<Fault, null>): string {
  return {
    insecure: 'The browser only allows the microphone on a secure address. Open the app over https, or at localhost.',
    refused: isApp
      ? 'The app is not allowed to use the microphone. Allow it in Android’s Settings > Apps > My Song Book > Permissions.'
      : 'The microphone is blocked for this page. Allow it in the browser’s site settings, then try again.',
    noDevice: 'No microphone was found.',
    failed: 'The microphone could not be started. Another app may be using it.',
    noAudio: 'The microphone opened but sent nothing. Turn Bluetooth off, unplug any headset, and try again.',
    silence:
      'The microphone sent pure silence, so something is muting it. On Xiaomi and Redmi phones look in Settings > ' +
      'Privacy protection > Special permissions > Microphone.',
    quiet: 'That was very faint. Move closer, or turn the input up.',
  }[fault]
}

export function faultOf(chunks: number, peak: number): Fault {
  if (chunks === 0) return 'noAudio'
  if (peak === 0) return 'silence'
  return peak < QUIET_PEAK ? 'quiet' : null
}

export class RecorderError extends Error {
  constructor(readonly fault: Exclude<Fault, null>, cause?: unknown) {
    super(describeFault(fault), { cause })
  }
}

export class Recorder {
  private chunks: Float32Array[] = []
  private length = 0
  private peak = 0

  private constructor(
    private stream: MediaStream,
    private context: AudioContext,
    private node: AudioWorkletNode,
    private release: () => Promise<void>,
  ) {}

  /** `onLevel` gets the peak of each chunk, about 20 times a second. `onLost` fires if the microphone goes away. */
  static async start(onLevel: (peak: number) => void, onLost: () => void): Promise<Recorder> {
    if (!navigator.mediaDevices) throw new RecorderError('insecure')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        // All three are tuned for speech. They pump, gate and eat held notes.
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
    } catch (e) {
      const name = (e as DOMException).name
      throw new RecorderError(name === 'NotAllowedError' ? 'refused' : name === 'NotFoundError' ? 'noDevice' : 'failed', e)
    }
    // The context follows the device's own rate; `context.sampleRate` is what the samples really are.
    const context = new AudioContext()
    try {
      await context.audioWorklet.addModule(new URL('capture-worklet.js', document.baseURI))
      const node = new AudioWorkletNode(context, 'capture', { numberOfOutputs: 1 })
      const recorder = new Recorder(stream, context, node, await keepAwake())
      node.port.onmessage = ({ data }) => onLevel(recorder.add(data.samples))
      stream.getAudioTracks()[0].addEventListener('ended', onLost)
      context.createMediaStreamSource(stream).connect(node)
      // Nothing is pulled through a node that leads nowhere. The worklet writes no output, so this is silent.
      node.connect(context.destination)
      await context.resume()
      return recorder
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop())
      await context.close()
      throw new RecorderError('failed', e)
    }
  }

  private add(samples: Float32Array): number {
    let peak = 0
    for (const s of samples) peak = Math.max(peak, Math.abs(s))
    this.chunks.push(samples)
    this.length += samples.length
    this.peak = Math.max(this.peak, peak)
    return peak
  }

  get seconds(): number {
    return this.length / this.context.sampleRate
  }

  async stop(): Promise<Take> {
    // Collect the part-filled last chunk, but never hang on a dead audio thread.
    await new Promise<void>((done) => {
      const timer = setTimeout(done, 300)
      this.node.port.onmessage = ({ data }) => {
        if (data.samples.length) this.add(data.samples)
        if (!data.last) return
        clearTimeout(timer)
        done()
      }
      this.node.port.postMessage('flush')
    })
    const { sampleRate } = this.context
    this.stream.getTracks().forEach((t) => t.stop())
    await this.release()
    await this.context.close()

    const samples = new Float32Array(this.length)
    let at = 0
    for (const c of this.chunks) {
      samples.set(c, at)
      at += c.length
    }
    return { samples, sampleRate, peak: this.peak, fault: faultOf(this.chunks.length, this.peak) }
  }
}
