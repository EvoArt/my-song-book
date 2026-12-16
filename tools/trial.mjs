/**
 * How well two scraps fit once they are fitted: `npm run measure:trial`.
 *
 * Fits hums to strums in other keys and at other speeds, makes the shifted hum in Edge as the app does, and reads it back
 * with the app's own ear. It should come back in the strum's key and tuning, at its tempo, with its notes on the strum's
 * beats. That is the fitting, on synthetic takes. How it sounds is for a person: the mixes go to `.trial/`, with a real
 * singer over a real guitar if sam is on this machine.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = resolve(root, '.trial')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const port = Number(process.env.PORT ?? 5183)
const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true } })
await server.listen()
const load = (path) => server.ssrLoadModule(path)
const { listen } = await load('/src/core/transcribe.ts')
const { keyName } = await load('/src/core/music/key.ts')
const { layOut, mixDown, newPiece, traitsOf, trim } = await load('/src/core/trial.ts')
const { perform, HUMAN, TUNES } = await load('/test/support/hum.ts')
const { strum, CAMPFIRE } = await load('/test/support/strum.ts')
const { encodeWav, decodeWav, toInt16, toFloat } = await load('/src/core/dsp/wav.ts')
const { realGuitar, SAM } = await load('/tools/sam.mjs')

const RATE = 48000
const browser = await chromium.launch({ channel: 'msedge', args: ['--autoplay-policy=no-user-gesture-required'] })
let failed = false
try {
  const page = await browser.newPage()
  page.on('pageerror', (e) => console.error(`page error: ${e.message}`))
  await page.goto(`http://localhost:${port}/`)
  let [worked, played] = [0, 0]
  const shifted = async (samples, shift, voice) => shift.semitones === 0 && shift.rate === 1 ? samples : Float32Array.from(
    await page.evaluate(async ({ samples, sampleRate, shift, voice }) => {
      const { render } = await import('/src/platform/player.ts')
      const input = Float32Array.from(samples)
      const began = performance.now()
      const made = await render({ samples: input, sampleRate, shift, voice })
      return { made: Array.from(made), ms: performance.now() - began }
    }, { samples: Array.from(samples), sampleRate: RATE, shift, voice }).then(({ made, ms }) => {
      worked += ms / 1000
      played += made.length / RATE
      return made
    }),
  )

  /** Puts `b` on top of `a`, fitted to it. */
  async function together(a, b) {
    const traits = new Map([a, b].map((s) => [s.name, traitsOf(s.kind, s.edits ?? {}, listen(s.samples, RATE))]))
    const placed = layOut({ pieces: [newPiece('a', a.name, true), { ...newPiece('b', b.name, true), over: true }], leadId: 'a' }, traits)
    const parts = []
    for (const [i, s] of [a, b].entries()) {
      const t = traits.get(s.name)
      const cut = trim(s.samples, RATE, t.from, t.to)
      parts.push({ samples: await shifted(cut.samples, placed[i].shift, s.kind === 'tune'), at: placed[i].zero + cut.from / placed[i].shift.rate, gain: 1 })
    }
    return { traits: [a, b].map((s) => traits.get(s.name)), placed, parts, mix: mixDown(parts, RATE) }
  }

  const chords = { G: [[7, 'major'], [4, 'minor'], [0, 'major'], [2, 'major']], E: [[4, 'major'], [9, 'major'], [11, '7'], [4, 'major']] }
  for (const [tune, song, tempo] of [['odeToJoy', 'G', 88], ['odeToJoy', 'E', 112], ['twinkle', 'G', 112], ['frereJacques', 'E', 92]]) {
    const a = { name: 'strum', kind: 'chords', samples: strum({ chords: [...chords[song], ...chords[song]], tempo, pattern: CAMPFIRE, drift: 0 }) }
    const b = { name: 'hum', kind: 'tune', samples: perform(TUNES[tune].line, { ...HUMAN, seed: 3 }) }
    const { traits, placed, parts, mix } = await together(a, b)
    writeFileSync(resolve(out, `${tune} over ${song} at ${tempo}.wav`), encodeWav(toInt16(mix), RATE))
    const l = listen(parts[1].samples, RATE)
    const t = traitsOf('tune', { tempo: placed[1].tempo }, l)
    // Where its notes fall against the strum's real beat, which is known here.
    const beat = 60 / tempo
    const first = placed[0].zero + 0.5
    const off = l.heard.map((n) => {
      const x = (parts[1].at + n.start - first) / (beat / 2)
      return (x - Math.round(x)) * (beat / 2) * 1000
    })
    const rms = Math.sqrt(off.reduce((s, v) => s + v * v, 0) / off.length)
    const tuned = Math.abs(l.tuning - traits[0].tuning)
    const ok = keyName(t.key) === keyName(placed[1].key) && tuned <= 5 && Math.abs(t.tempo / tempo - 1) < 0.05
    failed ||= !ok
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${tune} in ${keyName(traits[1].key)} at ${Math.round(traits[1].tempo)} over ${keyName(traits[0].key)} at ${tempo}: ` +
      `${placed[1].shift.semitones.toFixed(2)} semitones, ${Math.round(placed[1].shift.rate * 100)}%. Reads back as ${keyName(t.key)} at ${Math.round(t.tempo)}, ` +
      `${tuned} cents apart, notes ${Math.round(rms)} ms (RMS) from the strum's half beats`)
  }

  const stem = new URL('separated/htdemucs/stars_in_the_sky/vocals.wav', SAM)
  if (existsSync(stem)) {
    const { pcm, sampleRate } = decodeWav(readFileSync(stem))
    const voice = toFloat(pcm).slice(40 * sampleRate, 55 * sampleRate)
    // The same rate for both, which is the app's job otherwise.
    const at48 = Float32Array.from({ length: Math.floor((voice.length * RATE) / sampleRate) }, (_, i) => {
      const x = (i * sampleRate) / RATE
      const k = Math.floor(x)
      return voice[k] + (x - k) * ((voice[k + 1] ?? 0) - voice[k])
    })
    const guitar = realGuitar().samples.slice(22 * RATE, 40 * RATE)
    const { traits, placed, mix } = await together({ name: 'guitar', kind: 'chords', samples: guitar }, { name: 'voice', kind: 'tune', samples: at48 })
    writeFileSync(resolve(out, 'a real singer over a real guitar from another song.wav'), encodeWav(toInt16(mix), RATE))
    console.log(`a real singer, ${keyName(traits[1].key)} at ${Math.round(traits[1].tempo)}, over a real guitar, ${keyName(traits[0].key)} at ${Math.round(traits[0].tempo)}: ` +
      `${placed[1].shift.semitones.toFixed(2)} semitones, ${Math.round(placed[1].shift.rate * 100)}%. To be listened to`)
  }
  console.log(`shifting took ${worked.toFixed(1)} s for ${played.toFixed(0)} s of sound, on this machine`)
  console.log(`\nWAVs in ${out}`)
} catch (e) {
  failed = true
  console.error(e)
} finally {
  await browser.close()
  await server.close()
}
process.exit(failed ? 1 : 0)
