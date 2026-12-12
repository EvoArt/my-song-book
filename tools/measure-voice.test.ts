/**
 * Agreement with `sam` on a real singer: an isolated vocal stem, its librosa pYIN track, and the 16th-note
 * transcription made from that. Those are another program's opinion, not the truth, so this measures agreement.
 * The audio is a commercial recording and stays where it is; without it this does nothing. `npm run measure:voice`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { test } from 'vitest'
import { findNotes } from '../src/core/dsp/notes'
import { trackPitch, hzToMidi } from '../src/core/dsp/pitch'
import { decodeWav, toFloat } from '../src/core/dsp/wav'

const SAM = new URL('../../sam/', import.meta.url)
const STEM = new URL('separated/htdemucs/stars_in_the_sky/vocals.wav', SAM)

function npy(bytes: Uint8Array): Float64Array {
  const header = new TextDecoder('latin1').decode(bytes.subarray(10, 10 + new DataView(bytes.buffer, bytes.byteOffset).getUint16(8, true)))
  const body = Uint8Array.from(bytes.subarray(10 + header.length)).buffer
  const type = /'descr': '(.*?)'/.exec(header)![1]
  if (type === '<f8') return new Float64Array(body)
  if (type === '<f4') return Float64Array.from(new Float32Array(body))
  if (type === '|b1') return Float64Array.from(new Uint8Array(body))
  throw new Error(type)
}

test.skipIf(!existsSync(STEM))('real singing', () => {
  const { pcm, sampleRate } = decodeWav(readFileSync(STEM))
  const t0 = performance.now()
  const track = trackPitch(toFloat(pcm), sampleRate)
  const { notes, tuning } = findNotes(track)
  console.log(`${(pcm.length / sampleRate).toFixed(0)} s of audio in ${Math.round(performance.now() - t0)} ms, tuning ${(tuning * 100).toFixed(0)} cents`)

  const z = unzipSync(readFileSync(new URL('stars_in_the_sky/scripts/vocal_pitch.npz', SAM)))
  const [t, f0, p, rms] = ['t', 'f0', 'p', 'rms'].map((k) => npy(z[`${k}.npy`]))
  let both = 0, close = 0, octave = 0, sure = 0
  t.forEach((time, i) => {
    if (!(p[i] > 0.5) || rms[i] < 0.02) return
    sure++
    const m = track.midi[Math.round(time / track.hop)]
    if (!(m === m)) return
    both++
    const d = Math.abs(m - hzToMidi(f0[i]))
    if (d < 0.5) close++
    else if (Math.abs(d - 12) < 0.5) octave++
  })
  console.log(`pYIN-confident frames ${sure}: we hear a pitch in ${pct(both, sure)}; of those within a quarter tone ${pct(close, both)}, octave out ${pct(octave, both)}`)

  const bt = npy(readFileSync(new URL('separated/htdemucs/stars_in_the_sky/no_vocals.wav.beats.npy', SAM)))
  const bars: { s: number; d: number; m: number; tie: boolean }[][] = JSON.parse(readFileSync(new URL('stars_in_the_sky/scripts/melody2.json', SAM), 'utf8')).bars
  const at = (slot: number) => { const k = Math.floor(slot / 4) + 2; const f = (slot % 4) / 4; return bt[k] + f * ((bt[k + 1] ?? bt[k] + 0.46) - bt[k]) }
  const theirs: { time: number; pitch: number }[] = []
  let tied = false
  bars.forEach((bar, b) => bar.forEach((n) => { if (!tied) theirs.push({ time: at(b * 16 + n.s), pitch: n.m - 1 }); tied = n.tie }))
  const used = new Set<number>()
  let hits = 0, pitchOk = 0
  for (const n of theirs) {
    let best = -1
    notes.forEach((m, i) => { if (!used.has(i) && Math.abs(m.start - n.time) < 0.12 && (best < 0 || Math.abs(m.start - n.time) < Math.abs(notes[best].start - n.time))) best = i })
    if (best < 0) continue
    used.add(best); hits++
    if (notes[best].pitch === n.pitch) pitchOk++
  }
  console.log(`notes: ours ${notes.length}, theirs ${theirs.length}; starts matched ${hits} (F ${(2 * hits / (notes.length + theirs.length)).toFixed(2)}), same pitch ${pct(pitchOk, hits)}`)
  const lengths = notes.map((n) => n.end - n.start).sort((a, b) => a - b)
  console.log(`note length 10/50/90%: ${[0.1, 0.5, 0.9].map((q) => lengths[Math.floor(q * lengths.length)].toFixed(2)).join(' ')} s`)
}, 120000)

const pct = (a: number, b: number) => `${((100 * a) / b).toFixed(1)}%`
