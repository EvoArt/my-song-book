/** Encodes MP3 off the main thread: a few seconds of work for a minute of sound. */
import { encodeMp3 } from '../core/dsp/mp3'

export type Mp3Ask = { sides: Float32Array<ArrayBuffer>[]; sampleRate: number }
export type Mp3Reply = { bytes: Uint8Array<ArrayBuffer> } | { error: string }

onmessage = ({ data: { sides, sampleRate } }: MessageEvent<Mp3Ask>) => {
  try {
    const { bytes } = encodeMp3(sides, sampleRate)
    postMessage({ bytes } satisfies Mp3Reply, { transfer: [bytes.buffer] })
  } catch (e) {
    postMessage({ error: String(e) } satisfies Mp3Reply)
  }
}
