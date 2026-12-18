/** 16-bit WAV, in and out, plus the float/int conversions everything shares. */

export function toInt16(x: Float32Array): Int16Array<ArrayBuffer> {
  const out = new Int16Array(x.length)
  for (let i = 0; i < x.length; i++) out[i] = Math.round(Math.max(-1, Math.min(1, x[i])) * 32767)
  return out
}

export function toFloat(x: Int16Array): Float32Array<ArrayBuffer> {
  const out = new Float32Array(x.length)
  for (let i = 0; i < x.length; i++) out[i] = x[i] / 32767
  return out
}

/** `pcm` has its channels interleaved, left first. */
export function encodeWav(pcm: Int16Array, sampleRate: number, channels = 1): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(44 + pcm.length * 2)
  const v = new DataView(out.buffer)
  const tag = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  tag(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length * 2, true)
  tag(8, 'WAVEfmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, channels, true)
  v.setUint32(24, sampleRate, true)
  v.setUint32(28, sampleRate * 2 * channels, true)
  v.setUint16(32, 2 * channels, true)
  v.setUint16(34, 16, true)
  tag(36, 'data')
  v.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, pcm[i], true)
  return out
}

/** Reads PCM WAV, folding any channels to mono. */
export function decodeWav(bytes: Uint8Array): { pcm: Int16Array<ArrayBuffer>; sampleRate: number } {
  const { sides, sampleRate } = decodeSides(bytes)
  if (sides.length === 1) return { pcm: sides[0], sampleRate }
  const pcm = new Int16Array(sides[0].length)
  for (let i = 0; i < pcm.length; i++) pcm[i] = Math.round(sides.reduce((sum, side) => sum + side[i], 0) / sides.length)
  return { pcm, sampleRate }
}

/** Reads PCM WAV, each channel by itself. Chunks are walked: `data` is not always at byte 44. */
export function decodeSides(bytes: Uint8Array): { sides: Int16Array<ArrayBuffer>[]; sampleRate: number } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file')
  let channels = 1
  let sampleRate = 0
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = v.getUint32(at + 4, true)
    if (tag(at) === 'fmt ') {
      const bits = v.getUint16(at + 22, true)
      channels = v.getUint16(at + 10, true)
      sampleRate = v.getUint32(at + 12, true)
      if (bits !== 16) throw new Error(`Only 16-bit WAV is supported, this is ${bits}-bit`)
    } else if (tag(at) === 'data') {
      const frames = Math.floor(Math.min(size, bytes.length - at - 8) / (2 * channels))
      const sides = Array.from({ length: channels }, () => new Int16Array(frames))
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < channels; c++) sides[c][i] = v.getInt16(at + 8 + (i * channels + c) * 2, true)
      }
      return { sides, sampleRate }
    }
    at += 8 + size + (size & 1)
  }
  throw new Error('WAV file has no audio in it')
}

/** A copy made as loud as it can be without its loudest sample going past `peak`. Silence stays silent. */
export function toPeak(x: Float32Array, peak = 0.89): Float32Array<ArrayBuffer> {
  const most = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  const out = new Float32Array(x)
  if (most > 0) for (let i = 0; i < out.length; i++) out[i] *= peak / most
  return out
}
