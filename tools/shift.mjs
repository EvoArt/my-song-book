/**
 * How a shifted recording comes out: `npm run measure:shift`.
 *
 * Hums Ode to Joy synthetically, shifts it in Edge through the same stretch the app plays with, and reads each result
 * back with the app's own analysis. A pitch moved by n semitones should come back n semitones away, and a speed of r
 * should come back at r times the tempo, with the same rhythm. That checks the plumbing, not how natural it sounds:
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
  const shifted = (samples, sampleRate, shift) =>
    page.evaluate(async ({ samples, sampleRate, shift }) => {
      const { render } = await import('/src/platform/player.ts')
      const out = await render({ samples: Float32Array.from(samples), sampleRate, shift, voice: true })
      return Array.from(out)
    }, { samples: Array.from(samples), sampleRate, shift })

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
