/**
 * Whether a take lands where it was played: `npm run measure:along`.
 *
 * Runs the app in Edge with a microphone that hears what the app plays, late by a known amount.
 * The app measures the delay itself. Then it records to a click, and over a strum, and what it recorded should lie exactly on
 * what it was playing. That is the app's share of the error. A real sound card may not be equally late each time, and a real
 * player is not either.
 */
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { loopback } from './loopback.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const port = Number(process.env.PORT ?? 5184)
const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true } })
await server.listen()
const { strum, CAMPFIRE } = await server.ssrLoadModule('/test/support/strum.ts')
const { toInt16 } = await server.ssrLoadModule('/src/core/dsp/wav.ts')
const RATE = 48000
const riff = toInt16(strum({ chords: [[7, 'major'], [4, 'minor']], tempo: 112, pattern: CAMPFIRE, lead: 0.8 }))

const browser = await chromium.launch({ channel: 'msedge', args: ['--autoplay-policy=no-user-gesture-required'] })
let failed = false
const says = (ok, text) => {
  failed ||= !ok
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${text}`)
}
try {
  for (const late of [0.03, 0.18]) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    await context.addInitScript(loopback, { late })
    const page = await context.newPage()
    page.on('pageerror', (e) => console.error(`page error: ${e.message}`))
    await page.goto(`http://localhost:${port}/`)
    await page.getByText('Nothing yet').waitFor({ timeout: 60000 })
    await page.evaluate(async ({ pcm, sampleRate }) => {
      const { saveRecording, saveScrap } = await import('/src/platform/db.ts')
      const { newScrap } = await import('/src/core/model.ts')
      await saveRecording({ id: 'riff', createdAt: 1, sampleRate, length: pcm.length, peak: 0.5, pcm: Int16Array.from(pcm) })
      await saveScrap(newScrap('chords', 'riff', null, 'Riff'))
    }, { pcm: Array.from(riff), sampleRate: RATE })
    await page.reload()

    await page.getByRole('button', { name: 'Play along' }).click()
    await page.getByText('Sound delay: a guess').click()
    await page.getByRole('button', { name: 'Measure it' }).click()
    await page.getByText(/Sound delay: \d+ ms, measured/).waitFor({ timeout: 20000 })
    const lag = await page.evaluate(() => Number(localStorage.getItem('lag')))
    says(Math.abs(lag - late) < 0.001, `sound sent back ${late * 1000} ms late is measured as ${(lag * 1000).toFixed(1)} ms`)

    const take = async (seconds, kind = 'Tune') => {
      await page.getByRole('button', { name: 'Start', exact: true }).click()
      await page.getByText('Tap to stop').waitFor({ timeout: 30000 })
      await page.waitForTimeout(seconds * 1000)
      await page.getByRole('button', { name: 'Stop recording' }).click()
      await page.getByRole('button', { name: kind, exact: true }).click()
      await page.getByRole('button', { name: 'Keep it' }).click()
    }
    await page.getByLabel('Beats per minute').fill('100')
    await page.getByLabel('Beats per minute').blur()
    await take(7)
    await page.waitForFunction(() => location.hash.startsWith('#/scrap/'))
    const click = await page.evaluate(async () => {
      const { loadRecording, loadScraps } = await import('/src/platform/db.ts')
      const { renderClicks } = await import('/src/core/along.ts')
      const { toFloat } = await import('/src/core/dsp/wav.ts')
      const scrap = (await loadScraps()).find((s) => s.name !== 'Riff')
      const { pcm, sampleRate } = await loadRecording(scrap.versions[0].recordingId)
      const { beats: [one], tempo } = scrap.versions[0].edits.pulse
      // The twos, threes and fours that are in it, against where it says they are. The ones sound different.
      const [samples, sound] = [toFloat(pcm), renderClicks([{ at: 0, accent: false }], 0.03, sampleRate)]
      const off = []
      for (let n = 1; one.time + (n * 60) / tempo + 0.1 < pcm.length / sampleRate; n++) {
        if (n % 4 === 0) continue
        const at = Math.round((one.time + (n * 60) / tempo) * sampleRate)
        let [best, most] = [0, 0]
        for (let k = -2400; k <= 2400; k++) {
          let sum = 0
          for (let i = 0; i < sound.length; i += 2) sum += (samples[at + k + i] ?? 0) * sound[i]
          if (sum > most) [best, most] = [k, sum]
        }
        off.push((1000 * best) / sampleRate)
      }
      return { off, lead: one.time }
    })
    const worst = Math.max(...click.off.map(Math.abs))
    says(click.off.length > 3 && worst < 2, `to a click: ${click.off.length} clicks are ${click.off.map((x) => x.toFixed(1)).join(', ')} ms from the beat the take says it was played to`)

    await page.goto(`http://localhost:${port}/#/`)
    for (const [round, seconds] of [['Once through', 9], ['Round and round', 16]]) {
      await page.getByRole('link', { name: 'All ideas' }).click().catch(() => {})
      await page.getByRole('button', { name: 'Play along' }).click()
      await page.getByLabel('In your headphones').selectOption({ label: 'Riff' })
      await page.getByRole('button', { name: round }).click()
      await take(seconds, 'Strumming')
      await page.getByRole('heading', { name: 'Try together' }).waitFor()
      const over = await page.evaluate(async () => {
        const { loadRecording, loadScraps } = await import('/src/platform/db.ts')
        const { listenTo } = await import('/src/platform/listener.ts')
        const { layOut, traitsOf } = await import('/src/core/trial.ts')
        const { toFloat } = await import('/src/core/dsp/wav.ts')
        const trial = JSON.parse(localStorage.getItem('trial'))
        const scraps = await loadScraps()
        const [traits, sounds] = [new Map(), new Map()]
        for (const p of trial.pieces) {
          const s = scraps.find((x) => x.id === p.scrapId)
          const { recordingId, edits } = s.versions[0]
          traits.set(p.id, traitsOf(s.kind, edits, await listenTo(recordingId)))
          sounds.set(p.id, await loadRecording(recordingId))
        }
        const [a, b] = layOut(trial, traits)
        const [x, y] = [a, b].map((p) => toFloat(sounds.get(p.piece.id).pcm))
        const rate = sounds.get(a.piece.id).sampleRate
        // How far the take has to be moved to lie on the riff: around each stroke, for each time round that is kept.
        const off = a.passes.map((zero) => {
          const gap = Math.round((zero - b.passes[0]) * rate)
          let [best, most] = [0, 0]
          for (let k = -2400; k <= 2400; k++) {
            let sum = 0
            for (let i = Math.round(0.7 * rate); i < 3 * rate; i += 3) sum += x[i] * (y[i + gap + k] ?? 0)
            if (sum > most) [best, most] = [k, sum]
          }
          return (1000 * best) / rate
        })
        return { off, shifts: [a.shift, b.shift], tempos: [traits.get(a.piece.id).tempo, traits.get(b.piece.id).tempo], starts: [a.start, b.start] }
      })
      const far = Math.max(...over.off.map(Math.abs))
      says(far < 2 && over.shifts.every((s) => s.semitones === 0 && s.rate === 1) && Math.abs(over.tempos[0] - over.tempos[1]) < 0.01,
        `over a riff, ${round.toLowerCase()}: the take lies ${over.off.map((v) => v.toFixed(1)).join(' and ')} ms from what it was played over, at ${over.tempos.map((t) => t.toFixed(1)).join(' and ')} bpm, starting at ${over.starts.map((t) => t.toFixed(2)).join(' and ')} s`)
    }
    await context.close()
  }
} catch (e) {
  failed = true
  console.error(e)
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: fileURLToPath(new URL('../.e2e/along-failed.png', import.meta.url)) }).catch(() => {})
} finally {
  await browser.close()
  await server.close()
}
process.exit(failed ? 1 : 0)
