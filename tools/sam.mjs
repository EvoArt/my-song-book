/** The real recordings in sam, which are on the author's machine only. */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { toFloat } from '../src/core/dsp/wav'

export const SAM = process.env.SAM ? pathToFileURL(`${process.env.SAM}/`) : new URL('../../sam/', import.meta.url)

/** The separated guitar of a whole song, at 48000. It is kept as an MP3 inside a script, for a web page. */
export function realGuitar() {
  const script = readFileSync(new URL('most_of_the_time/player/stems/100_guitar.js', SAM), 'utf8')
  const mp3 = Buffer.from(/"100_guitar","([^"]+)"/.exec(script)[1], 'base64')
  const wav = execFileSync('ffmpeg', ['-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1'], { input: mp3, maxBuffer: 1 << 28 })
  return { samples: toFloat(new Int16Array(Uint8Array.from(wav).buffer)), sampleRate: 48000 }
}
