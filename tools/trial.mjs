/**
 * How well two scraps fit once they are fitted: `npm run measure:trial`.
 *
 * Fits hums to strums in other keys and at other speeds, makes the shifted hum in Edge as the app does, and reads it back
 * with the app's own ear. It should come back in the strum's key and tuning, at its tempo, with its notes on the strum's
 * beats. Then a short riff goes round under a hum that speeds up, and each time round should start on the hum's beat. It
 * goes through the app's own mixer, alone, and each of its strokes should be on the hum's beat too. That is the fitting, on synthetic takes. How it sounds is for a person: the mixes go to `.trial/`, with a real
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
const { listen, retuneOf } = await load('/src/core/transcribe.ts')
const { timeAt } = await load('/src/core/music/rhythm.ts')
const { keyName } = await load('/src/core/music/key.ts')
const { cutWarp, heardAt } = await load('/src/core/music/grid.ts')
const { AS_NEEDED, layOut, mixDown, newPiece, traitsOf, trim } = await load('/src/core/trial.ts')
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
  const shifted = async (samples, shift, voice, warp) => shift.semitones === 0 && shift.rate === 1 && !warp.length ? samples : Float32Array.from(
    await page.evaluate(async ({ samples, sampleRate, shift, voice, warp }) => {
      const { render } = await import('/src/platform/player.ts')
      const input = Float32Array.from(samples)
      const began = performance.now()
      const made = await render({ samples: input, sampleRate, shift, voice, warp })
      return { made: Array.from(made), ms: performance.now() - began }
    }, { samples: Array.from(samples), sampleRate: RATE, shift, voice, warp }).then(({ made, ms }) => {
      worked += ms / 1000
      played += made.length / RATE
      return made
    }),
  )

  /** Puts `b` on top of `a`, fitted to it. */
  async function together(a, b) {
    const traits = new Map([a, b].map((s, i) => ['ab'[i], traitsOf(s.kind, s.edits ?? {}, listen(s.samples, RATE))]))
    const placed = layOut({ pieces: [newPiece('a', a.name, true), { ...newPiece('b', b.name, true), over: true }], leadId: 'a' }, traits)
    const parts = []
    for (const [i, s] of [a, b].entries()) {
      const t = traits.get('ab'[i])
      const cut = trim(s.samples, RATE, t.from, t.to)
      const { shift, passes, warps } = placed[i]
      parts.push({ samples: await shifted(cut.samples, shift, s.kind === 'tune', cutWarp(warps[0], cut.from)), at: passes[0] + heardAt(warps[0], cut.from) / shift.rate, gain: 1 })
    }
    return { traits: [...traits.values()], placed, parts, mix: mixDown(parts, RATE) }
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
    const first = placed[0].passes[0] + 0.5
    const off = l.heard.map((n) => {
      const x = (parts[1].at + n.start - first) / (beat / 2)
      return (x - Math.round(x)) * (beat / 2) * 1000
    })
    const rms = Math.sqrt(off.reduce((s, v) => s + v * v, 0) / off.length)
    const tuned = Math.abs(l.tuning - traits[0].tuning)
    const ok = keyName(t.key) === keyName(placed[1].key) && tuned <= 8 && Math.abs(t.tempo / tempo - 1) < 0.05
    failed ||= !ok
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${tune} in ${keyName(traits[1].key)} at ${Math.round(traits[1].tempo)} over ${keyName(traits[0].key)} at ${tempo}: ` +
      `${placed[1].shift.semitones.toFixed(2)} semitones, ${Math.round(placed[1].shift.rate * 100)}%. Reads back as ${keyName(t.key)} at ${Math.round(t.tempo)}, ` +
      `${tuned} cents apart, notes ${Math.round(rms)} ms (RMS) from the strum's half beats`)
  }

  {
    const kinds = { a: 'tune', b: 'chords' }
    const sounds = { a: perform(TUNES.odeToJoy.line, { ...HUMAN, seed: 3 }), b: strum({ chords: chords.G.slice(0, 2), tempo: 88, pattern: CAMPFIRE, drift: 0 }) }
    const traits = new Map(Object.entries(sounds).map(([id, x]) => [id, traitsOf(kinds[id], {}, listen(x, RATE))]))
    const placed = layOut({ pieces: [newPiece('a', 'a'), { ...newPiece('b', 'b', true), over: true, times: AS_NEEDED }], leadId: 'a' }, traits)
    const parts = []
    for (const p of placed) {
      const t = traits.get(p.piece.id)
      const cut = trim(sounds[p.piece.id], RATE, t.from, t.to)
      for (const [i, zero] of p.passes.entries()) {
        const samples = await shifted(cut.samples, p.shift, kinds[p.piece.id] === 'tune', cutWarp(p.warps[i], cut.from))
        parts.push({ samples, at: zero + heardAt(p.warps[i], cut.from) / p.shift.rate, gain: 1 })
      }
    }
    writeFileSync(resolve(out, 'a riff going round under odeToJoy.wav'), encodeWav(toInt16(mixDown(parts, RATE)), RATE))
    const [tune, riff] = placed
    const marks = traits.get('a').beats.map((b) => tune.passes[0] + b.time)
    const off = riff.passes.map((zero) => Math.min(...marks.map((m) => Math.abs(m - (zero + traits.get('b').from / riff.shift.rate)))) * 1000)
    const ok = riff.passes.length === 2 && Math.max(...off) < 60
    failed ||= !ok
    console.log(`${ok ? 'ok  ' : 'FAIL'} a riff of ${riff.round} beats goes round ${riff.passes.length} times under odeToJoy, starting ${off.map((x) => Math.round(x)).join(' and ')} ms from its notes`)
  }

  {
    // The same riff, with a drift of its own, as the app mixes it. The hum it follows is there, but silent.
    const sounds = { a: perform(TUNES.odeToJoy.line, { ...HUMAN, seed: 3 }), b: strum({ chords: chords.G.slice(0, 2), tempo: 96, pattern: CAMPFIRE, drift: 0.06 }) }
    const kinds = { a: 'tune', b: 'chords' }
    const traits = new Map(Object.entries(sounds).map(([id, x]) => [id, traitsOf(kinds[id], {}, listen(x, RATE))]))
    const off = {}
    for (const beat of [false, true]) {
      const fit = { key: true, speed: true, start: true, beat }
      const placed = layOut({ pieces: [{ ...newPiece('a', 'a'), volume: 0 }, { ...newPiece('b', 'b'), fit, over: true, times: AS_NEEDED }], leadId: 'a' }, traits)
      const mix = Float32Array.from(await page.evaluate(async ({ placed, traits, pcm, sampleRate }) => {
        const { mixTrial } = await import('/src/platform/mix.ts')
        const { saveRecording } = await import('/src/platform/db.ts')
        await saveRecording({ id: 'b', createdAt: 0, sampleRate, length: pcm.length, peak: 0.5, pcm: Int16Array.from(pcm) })
        return Array.from((await mixTrial(placed, new Map([['b', { recordingId: 'b', peak: 0.5, voice: false, traits }]]), sampleRate)).left)
      }, { placed, traits: traits.get('b'), pcm: Array.from(toInt16(sounds.b)), sampleRate: RATE }))
      const a = traits.get('a')
      const halves = Array.from({ length: 80 }, (_, i) => placed[0].passes[0] + timeAt(a.beats, a.tempo, (i - 4) * 240))
      const far = listen(mix, RATE).rough.attacks.map((t) => Math.min(...halves.map((h) => Math.abs(h - t))))
      // The middle one, as the ear hears a stroke in this riff that was not played, between two half beats.
      off[beat] = 1000 * far.sort((x, y) => x - y)[far.length >> 1]
      if (beat) writeFileSync(resolve(out, 'a riff following the beat of odeToJoy.wav'), encodeWav(toInt16(mixDown([{ samples: mix, at: 0, gain: 1 }, { samples: sounds.a, at: placed[0].passes[0], gain: 1 }], RATE)), RATE))
    }
    const ok = off.true < 15 && off.true < off.false / 2
    failed ||= !ok
    console.log(`${ok ? 'ok  ' : 'FAIL'} a riff mixed by the app under odeToJoy: strokes ${Math.round(off.false)} ms (median) from the hum's half beats, and ${Math.round(off.true)} ms following them`)
  }

  {
    // A hum whose notes are up to 24 cents out, pulled into tune by the app's own worker and mixer, over a strum that is not heard.
    const by = [0.18, -0.21, 0.06, 0.24, -0.15, -0.24, 0.12]
    const sour = perform(TUNES.odeToJoy.line.map(([p, b], i) => [p + by[i % by.length], b]), { ...HUMAN, seed: 3 })
    const [strummed, hum] = [listen(strum({ chords: [...chords.G, ...chords.G], tempo: 96, pattern: CAMPFIRE, drift: 0 }), RATE), listen(sour, RATE)]
    const spread = {}
    let under
    for (const edits of [{}, { inTune: 1 }, { inTune: 1, grip: 'hard' }]) {
      const traits = new Map([['a', traitsOf('chords', {}, strummed)], ['b', traitsOf('tune', edits, hum)]])
      under = traits.get('a').tuning
      const placed = layOut({ pieces: [{ ...newPiece('a', 'a', true), volume: 0 }, { ...newPiece('b', 'b', true), over: true }], leadId: 'a' }, traits)
      const mix = Float32Array.from(await page.evaluate(async ({ placed, traits, retune, pcm, sampleRate }) => {
        const { mixTrial } = await import('/src/platform/mix.ts')
        const { saveRecording } = await import('/src/platform/db.ts')
        await saveRecording({ id: 'sour', createdAt: 0, sampleRate, length: pcm.length, peak: 0.5, pcm: Int16Array.from(pcm) })
        return Array.from((await mixTrial(placed, new Map([['b', { recordingId: 'sour', peak: 0.5, voice: true, traits, retune }]]), sampleRate)).left)
      }, { placed, traits: traits.get('b'), retune: retuneOf('tune', edits, hum), pcm: Array.from(toInt16(sour)), sampleRate: RATE }))
      const l = listen(mix, RATE)
      // Each note against the strum's own tuning.
      const off = l.heard.map((n) => n.cents + l.tuning - under).map((c) => c - 100 * Math.round(c / 100))
      spread[edits.grip ?? (edits.inTune ? 'gentle' : 'none')] = Math.sqrt(off.reduce((s, v) => s + v * v, 0) / off.length)
      if (edits.inTune) writeFileSync(resolve(out, `a sour hum tuned ${edits.grip ?? 'gently'} mixed by the app.wav`), encodeWav(toInt16(mix), RATE))
    }
    const ok = spread.gentle < 10 && spread.hard < 10 && spread.none > 1.5 * spread.gentle
    failed ||= !ok
    console.log(`${ok ? 'ok  ' : 'FAIL'} a sour hum mixed by the app: notes ${spread.none.toFixed(1)} cents (RMS) from the strum's tuning, ${spread.gentle.toFixed(1)} pulled gently, ${spread.hard.toFixed(1)} held hard`)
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
