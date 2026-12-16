/**
 * How a shifted recording comes out: `npm run measure:shift`.
 *
 * Hums Ode to Joy synthetically, shifts it in Edge through the same stretch the app plays with, and reads each result
 * back with the app's own analysis. A pitch moved by n semitones should come back n semitones away, and a speed of r
 * should come back at r times the tempo, with the same rhythm. Pulled to the beat, its notes should come back on a steady
 * one. That checks the plumbing, not how natural it sounds:
 * the WAVs go to `.shift/` for a person to listen to. If sam's vocal stem is on this machine, a stretch of a real
 * singer goes there too, which says more about naturalness than any hum.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = resolve(root, '.shift')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const server = await createServer({ root, logLevel: 'error', server: { port: 5181, strictPort: true } })
await server.listen()
const { listen, write } = await server.ssrLoadModule('/src/core/transcribe.ts')
const { traitsOf } = await server.ssrLoadModule('/src/core/trial.ts')
const { speeds } = await server.ssrLoadModule('/src/core/music/grid.ts')
const { strum, CAMPFIRE } = await server.ssrLoadModule('/test/support/strum.ts')
const { realGuitar } = await server.ssrLoadModule('/tools/sam.mjs')
const { perform, HUMAN, TUNES } = await server.ssrLoadModule('/test/support/hum.ts')
const { encodeWav, decodeWav, toInt16, toFloat } = await server.ssrLoadModule('/src/core/dsp/wav.ts')

const RATE = 48000
const tune = TUNES.odeToJoy
const hum = perform(tune.line, { ...HUMAN, seed: 3 })

const SHIFTS = [
  { semitones: 0, rate: 1 },
  { semitones: 3, rate: 1 },
  { semitones: -5, rate: 1 },
  { semitones: 0, rate: 0.8 },
  { semitones: 0, rate: 1.25 },
  { semitones: 2, rate: 0.85 },
  { semitones: -7, rate: 1.5 },
]

const browser = await chromium.launch({ channel: 'msedge', args: ['--autoplay-policy=no-user-gesture-required'] })
let failed = false
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error(`page error: ${e.message}`))
  await page.goto('http://localhost:5181/')
  const shifted = (samples, sampleRate, shift, warp = [], voice = true) =>
    page.evaluate(async ({ samples, sampleRate, shift, warp, voice }) => {
      const { render } = await import('/src/platform/player.ts')
      const out = await render({ samples: Float32Array.from(samples), sampleRate, shift, warp, voice })
      return Array.from(out)
    }, { samples: Array.from(samples), sampleRate, shift, warp, voice })

  const read = (x) => write(listen(x, RATE), { beatsPerBar: tune.beatsPerBar })
  const rhythm = (w) => w.notes.map((n) => (n.tick - w.notes[0].tick) / 480).join()
  const plain = read(hum)
  writeFileSync(resolve(out, 'hum.wav'), encodeWav(toInt16(hum), RATE))
  const first = listen(hum, RATE).heard[0].start
  console.log(`as hummed: ${plain.notes.length} notes at ${Math.round(plain.tempo)} bpm, ${Math.round(listen(hum, RATE).tuning)} cents off a piano`)

  for (const shift of SHIFTS) {
    const name = `${shift.semitones >= 0 ? '+' : ''}${shift.semitones} semitones, ${Math.round(shift.rate * 100)}% speed`
    const x = Float32Array.from(await shifted(hum, RATE, shift))
    writeFileSync(resolve(out, `hum ${name}.wav`), encodeWav(toInt16(x), RATE))
    const l = listen(x, RATE)
    // Read at the speed it should now have, so a half or double reading does not hide a real difference.
    const w = write(l, { beatsPerBar: tune.beatsPerBar, tempo: plain.tempo * shift.rate })
    const pitches = w.notes.length === plain.notes.length && w.notes.every((n, i) => n.pitch === plain.notes[i].pitch + shift.semitones)
    const sameRhythm = rhythm(w) === rhythm(plain)
    const free = read(x)
    const tempo = free.tempo / plain.tempo
    const ok = pitches && sameRhythm
    failed ||= !ok
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(30)} ${w.notes.length} notes, pitches ${pitches ? 'moved as wanted' : 'wrong'}, ` +
        `rhythm ${sameRhythm ? 'the same' : 'different'}, read freely at ${tempo.toFixed(2)}× the tempo, ` +
        `${Math.round(l.tuning)} cents off a piano, first note ${Math.round((l.heard[0].start - first / shift.rate) * 1000)} ms from where it should be`,
    )
    if (!pitches) console.log(`       wanted ${plain.notes.map((n) => n.pitch + shift.semitones)}\n       got    ${w.notes.map((n) => n.pitch)}`)
  }

  /** How far, in ms (RMS), things that happen at `times` are from a steady beat at their own tempo. */
  const unsteady = (times, ticks) => {
    const n = times.length
    const [mt, mk] = [times.reduce((a, b) => a + b, 0) / n, ticks.reduce((a, b) => a + b, 0) / n]
    const slope = times.reduce((s, t, i) => s + (t - mt) * (ticks[i] - mk), 0) / ticks.reduce((s, k) => s + (k - mk) ** 2, 0)
    return 1000 * Math.sqrt(times.reduce((s, t, i) => s + (t - mt - slope * (ticks[i] - mk)) ** 2, 0) / n)
  }
  /** The speeds a warp comes to while there is something to hear, leaving out the odd one at each end. */
  const spread = (warp) => {
    const all = speeds(warp, warp[0].to).slice(0, -1).map((s) => s.rate).sort((a, b) => a - b)
    return `speeds from ${Math.round(all[Math.floor(all.length * 0.05)] * 100)}% to ${Math.round(all[Math.ceil(all.length * 0.95) - 1] * 100)}%, at most ${Math.round(all.at(-1) * 100)}% and at least ${Math.round(all[0] * 100)}%`
  }

  for (const [name, { line, beatsPerBar }] of Object.entries(TUNES)) {
    const take = perform(line, { ...HUMAN, seed: 3 })
    const before = listen(take, RATE)
    const ticks = write(before, { beatsPerBar }).beats.map((b) => b.tick)
    const was = unsteady(before.heard.map((n) => n.start), ticks)
    for (const grid of [0.5, 1]) {
      const { warp } = traitsOf('tune', { beatsPerBar, grid }, before)
      const x = Float32Array.from(await shifted(take, RATE, { semitones: 0, rate: 1 }, warp))
      writeFileSync(resolve(out, `${name} pulled ${grid * 100}%.wav`), encodeWav(toInt16(x), RATE))
      const after = listen(x, RATE)
      const same = after.heard.map((n) => n.pitch).join() === before.heard.map((n) => n.pitch).join()
      const now = same ? unsteady(after.heard.map((n) => n.start), ticks) : NaN
      const ok = same && now < was * (1 - grid) + 15
      failed ||= !ok
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} pulled ${grid * 100}%: pitches ${same ? 'the same' : 'changed'}, notes ${Math.round(was)} → ${Math.round(now)} ms (RMS) from a steady beat, ${spread(warp)}`)
    }
  }
  {
    const take = strum({ chords: [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']], tempo: 96, pattern: CAMPFIRE, drift: 0.08 })
    const { warp } = traitsOf('chords', { grid: 1 }, listen(take, RATE))
    writeFileSync(resolve(out, 'strum.wav'), encodeWav(toInt16(take), RATE))
    const x = Float32Array.from(await shifted(take, RATE, { semitones: 0, rate: 1 }, warp, false))
    writeFileSync(resolve(out, 'strum pulled 100%.wav'), encodeWav(toInt16(x), RATE))
    const [a, b] = [take, x].map((y) => traitsOf('chords', {}, listen(y, RATE)).beats)
    const [was, now] = [a, b].map((m) => unsteady(m.map((k) => k.time), m.map((k) => k.tick)))
    const ok = now < was && now < 20
    failed ||= !ok
    console.log(`${ok ? 'ok  ' : 'FAIL'} a strum pulled 100%: ${a.length} strokes heard before and ${b.length} after, ${Math.round(was)} → ${Math.round(now)} ms (RMS) from a steady beat, ${spread(warp)}`)
  }

  // A real singer, if sam's stem is here. Twenty seconds from the first minute.
  const stem = resolve(root, '../sam/separated/htdemucs/stars_in_the_sky/vocals.wav')
  if (existsSync(stem)) {
    const { pcm, sampleRate } = decodeWav(readFileSync(stem))
    const voice = toFloat(pcm).slice(40 * sampleRate, 60 * sampleRate)
    writeFileSync(resolve(out, 'voice.wav'), encodeWav(toInt16(voice), sampleRate))
    for (const shift of [{ semitones: 3, rate: 1 }, { semitones: -4, rate: 1 }, { semitones: 0, rate: 0.75 }, { semitones: 2, rate: 1.2 }]) {
      const name = `${shift.semitones >= 0 ? '+' : ''}${shift.semitones} semitones, ${Math.round(shift.rate * 100)}% speed`
      writeFileSync(resolve(out, `voice ${name}.wav`), encodeWav(toInt16(Float32Array.from(await shifted(voice, sampleRate, shift))), sampleRate))
    }
    console.log('a real singer, shifted, is in .shift/ to be listened to')
    const heard = listen(voice, sampleRate)
    const { warp } = traitsOf('tune', { grid: 1 }, heard)
    writeFileSync(resolve(out, 'voice pulled 100%.wav'), encodeWav(toInt16(Float32Array.from(await shifted(voice, sampleRate, { semitones: 0, rate: 1 }, warp))), sampleRate))
    console.log(`a real singer pulled 100%, ${heard.heard.length} notes: ${spread(warp)}`)
    const guitar = realGuitar()
    const part = guitar.samples.slice(22 * guitar.sampleRate, 42 * guitar.sampleRate)
    const strummed = traitsOf('chords', { grid: 1 }, listen(part, guitar.sampleRate))
    writeFileSync(resolve(out, 'guitar.wav'), encodeWav(toInt16(part), guitar.sampleRate))
    writeFileSync(resolve(out, 'guitar pulled 100%.wav'), encodeWav(toInt16(Float32Array.from(await shifted(part, guitar.sampleRate, { semitones: 0, rate: 1 }, strummed.warp, false))), guitar.sampleRate))
    console.log(`a real guitar pulled 100%, ${strummed.beats.length} strokes at ${Math.round(strummed.tempo)} bpm: ${spread(strummed.warp)}`)
  }
  console.log(`\nWAVs in ${out}`)
} catch (e) {
  failed = true
  console.error(e)
} finally {
  await browser.close()
  await server.close()
}
process.exit(failed ? 1 : 0)
