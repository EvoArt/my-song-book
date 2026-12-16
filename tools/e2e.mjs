/**
 * Uses the app the way a person does: a WAV of a hummed tune is the microphone, Edge is the browser.
 * Builds first, so it is the real build that is tested. Screenshots go to `.e2e/`.
 */
import assert from 'node:assert/strict'
import { execSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { build, createServer, preview } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const out = resolve(root, '.e2e')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

// Borrow the unit tests' performer.
const loader = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' })
const { perform, HUMAN, TUNES } = await loader.ssrLoadModule('/test/support/hum.ts')
const { encodeWav, toInt16 } = await loader.ssrLoadModule('/src/core/dsp/wav.ts')
const wav = resolve(out, 'hum.wav')
// The file starts when the microphone is opened, and on a busy machine the first recording can start a second or two
// later. With too short a lead the first note is cut, the bars move, and steps far from here fail.
const hum = perform(TUNES.odeToJoy.line, { ...HUMAN, lead: 2.5 })
writeFileSync(wav, encodeWav(toInt16(hum), 48000))
await loader.close()
const humSeconds = hum.length / 48000

await build({ root, logLevel: 'error' })
// Set E2E_PORT when another copy of this is running. The port after it is used too.
const port = Number(process.env.E2E_PORT ?? 4179)
const server = await preview({ root, logLevel: 'error', preview: { port, strictPort: true } })
const url = `http://localhost:${port}/`

const launch = (audio) => chromium.launch({
  channel: 'msedge',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${audio}%noloop`, '--autoplay-policy=no-user-gesture-required'],
})
const problems = []
const watch = (page) => {
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`))
  page.on('dialog', (d) => d.accept())
  return page
}
const step = (name) => console.log(`  ${name}`)

/**
 * Listens to what the page sends to the speakers. The cursor moves whether or not there is any sound: a shifted take once
 * played in silence, with every step here passing.
 */
const listenIn = () => {
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to === this.context.destination && this.context instanceof AudioContext) {
      // One for each context: recording has its own.
      window.speakers = this.context.heard ??= Object.assign(this.context.createAnalyser(), { fftSize: 4096 })
      connect.call(this, window.speakers)
    }
    return connect.call(this, to, ...rest)
  }
}
const audible = (page) => page.waitForFunction(() => {
  const x = new Float32Array(4096)
  window.speakers?.getFloatTimeDomainData(x)
  return x.some((v) => Math.abs(v) > 0.03)
}, null, { timeout: 8000, polling: 50 })

async function fits(page) {
  // Not innerWidth: on a phone that grows along with content that is too wide.
  const over = (await page.evaluate(() => document.documentElement.scrollWidth)) - page.viewportSize().width
  assert.ok(over <= 0, `the page is ${over}px too wide`)
}

const fixture = resolve(root, 'test/fixtures/ode-0.4.0.songbook.zip')

/** A time as the page shows it, "0:17". */
const seconds = (text) => text.split(':').reduce((m, s) => m * 60 + Number(s), 0)

async function record(page, seconds, shot = 'recording') {
  await page.getByRole('button', { name: 'Record', exact: true }).click()
  await page.getByText('Tap to stop').waitFor()
  await page.waitForTimeout(seconds * 1000)
  if (shot) await page.screenshot({ path: resolve(out, `${shot}.png`) })
  await page.getByRole('button', { name: 'Stop recording' }).click()
  await page.getByText('Where does it go?').waitFor()
}

let failed = false
const browsers = []
try {
  const laptop = await launch(wav)
  browsers.push(laptop)
  const context = await laptop.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
  await context.addInitScript(listenIn)
  const page = watch(await context.newPage())
  await page.goto(url)
  await page.getByText('Nothing yet').waitFor()

  step('hum a tune and start a song with it')
  await record(page, humSeconds)
  assert.equal(await page.getByLabel('Put it').inputValue(), '', 'with my ideas comes first')
  await page.getByLabel('Put it').selectOption({ label: 'In a new song' })
  await page.getByLabel('Song title').fill('Ode')
  await page.getByLabel('Name').fill('Tune')
  await page.screenshot({ path: resolve(out, 'filing.png') })
  await page.getByRole('button', { name: 'Keep it' }).click()
  await page.locator('.paper svg').first().waitFor({ timeout: 20000 })
  await page.getByText('15 notes.').waitFor()
  assert.equal(await page.getByLabel('Key', { exact: true }).inputValue(), 'D major')
  await page.waitForTimeout(500)
  await page.screenshot({ path: resolve(out, 'song.png'), fullPage: true })

  step('transpose it')
  await page.getByLabel('Up a semitone').click()
  await page.getByLabel('Up a semitone').click()
  assert.equal(await page.getByLabel('Key', { exact: true }).inputValue(), 'E major')

  step('play it, with the cursor following')
  for (const name of ['Play recording', 'Play written tune', 'Play both']) {
    await page.getByRole('button', { name }).click()
    await page.locator('.cursor').waitFor({ timeout: 15000 })
    await audible(page)
    if (name === 'Play written tune') await page.screenshot({ path: resolve(out, 'playing.png') })
    await page.getByRole('button', { name: 'Stop' }).click()
    await page.locator('.cursor').waitFor({ state: 'detached' })
  }

  step('slow it down while it plays, without stopping it, and put it back')
  await page.getByRole('button', { name: 'Play recording' }).click()
  await page.locator('.cursor').waitFor({ timeout: 15000 })
  await page.waitForTimeout(1000)
  await page.getByRole('button', { name: 'Slower' }).click()
  await page.getByRole('button', { name: 'Slower' }).click()
  assert.equal(await page.getByLabel('Speed', { exact: true }).textContent(), '90%')
  await page.getByText(/Heard at 10\d bpm, played at 9\d/).waitFor()
  await page.getByText('The recording plays 2 semitones higher, slower.').waitFor()
  // The cursor is a sliver 0.01 beats wide, so it is absent for a frame between notes, the more so once it is
  // slowed. Wait for it to be drawn at all rather than for one instant of it.
  await page.waitForFunction(() => !!document.querySelector('.cursor'), null, { timeout: 15000, polling: 50 })
  assert.equal(await page.getByRole('button', { name: 'Stop' }).count(), 1, 'it went on playing')
  await audible(page)
  await page.screenshot({ path: resolve(out, 'shifted.png') })
  await page.getByRole('button', { name: 'Stop' }).click()
  await page.getByRole('button', { name: 'Faster' }).click()
  await page.getByRole('button', { name: 'Faster' }).click()
  assert.equal(await page.getByLabel('Speed', { exact: true }).textContent(), '100%')

  step('pull it to the beat while it plays, with the notes following, and put it back')
  await page.getByRole('button', { name: 'Play both' }).click()
  await page.locator('.cursor').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Pull it more' }).click()
  await page.getByText('Each note is moved 25% of the way to a steady beat').waitFor()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Pull it more' }).click()
  assert.equal(await page.getByLabel('Pulled to the beat').textContent(), '100%')
  assert.ok(await page.getByRole('button', { name: 'Pull it more' }).isDisabled())
  await page.waitForFunction(() => !!document.querySelector('.cursor'), null, { timeout: 15000, polling: 50 })
  assert.equal(await page.getByRole('button', { name: 'Stop' }).count(), 1, 'it went on playing')
  await audible(page)
  await page.screenshot({ path: resolve(out, 'pulled.png') })
  await page.getByRole('button', { name: 'Stop' }).click()
  await page.getByText('15 notes.').waitFor()
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Pull it less' }).click()
  assert.equal(await page.getByLabel('Pulled to the beat').textContent(), '0%')

  step('duplicate the version and edit only the copy')
  await page.getByRole('button', { name: 'Duplicate' }).click()
  await page.getByRole('button', { name: 'Double' }).click()
  await page.getByText(/Heard at (19|20|21)\d bpm/).waitFor()
  await page.getByLabel('Version of Tune').selectOption({ label: 'Take 1' })
  await page.getByText(/Heard at 10\d bpm/).waitFor()

  step('correct notes by key, click and button, and undo')
  const name = page.getByLabel('Chosen note')
  const marks = page.locator('.chosen')
  await page.locator('.paper').focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  const was = await name.textContent()
  const fourth = await marks.first().boundingBox()
  await page.keyboard.press('Escape')
  await marks.first().waitFor({ state: 'detached' })
  await page.mouse.click(fourth.x + fourth.width / 2, fourth.y + fourth.height * 0.8)
  assert.equal(await name.textContent(), was)
  await page.screenshot({ path: resolve(out, 'correcting.png'), fullPage: true })
  await page.keyboard.press('ArrowUp')
  await page.getByText('15 notes, corrected by hand.').waitFor()
  assert.notEqual(await name.textContent(), was)
  await page.keyboard.press('Control+z')
  await page.getByText('15 notes.').waitFor()
  assert.equal(await name.textContent(), was)
  await page.getByRole('button', { name: 'Note up a semitone' }).click()
  await page.getByRole('button', { name: 'Split into two notes' }).click()
  await page.getByText('16 notes, corrected by hand.').waitFor()
  await page.keyboard.press('Delete')
  await page.getByText('15 notes, corrected by hand.').waitFor()
  await page.getByRole('button', { name: 'Add a note after this one' }).click()
  await page.getByText('16 notes, corrected by hand.').waitFor()
  await page.screenshot({ path: resolve(out, 'corrected.png'), fullPage: true })
  await page.getByRole('button', { name: 'Play both' }).click()
  await page.locator('.cursor').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Stop' }).click()
  await page.getByLabel('Version of Tune').selectOption({ label: 'Take 1 (edit)' })
  await page.getByText('15 notes.').waitFor()
  await page.getByLabel('Version of Tune').selectOption({ label: 'Take 1' })
  await page.getByText('16 notes, corrected by hand.').waitFor()

  step('hear chords for it, choose some, change one, and undo')
  const panel = page.getByRole('region', { name: 'Chords' })
  const onPage = () => page.locator('.paper svg text').evaluateAll((all) => all.map((t) => t.textContent).filter((t) => /^[A-G][♯♭]?(m|dim|7|maj7|m7|m7♭5)?( \(.+\))?$/.test(t)))
  await page.getByRole('button', { name: 'Chords', exact: true }).click()
  const plain = panel.getByRole('listitem', { name: 'Plain' })
  await plain.getByRole('button', { name: 'Hear' }).click()
  await page.locator('.cursor').waitFor({ timeout: 15000 })
  await page.screenshot({ path: resolve(out, 'chords-hearing.png'), fullPage: true })
  assert.equal((await onPage())[0], 'E')
  await page.getByRole('button', { name: 'Stop' }).click()
  await panel.getByRole('listitem', { name: 'Fuller' }).getByRole('button', { name: 'Use' }).click()
  await panel.getByText('Your chords').waitFor()
  await page.waitForTimeout(300)
  let chart = await onPage()
  assert.ok(chart.length > 2, `only ${chart} above the stave`)
  // The beats of the strip that a chord starts on, as "Bar 1, beat 3".
  const starts = () => panel.locator('.starts').evaluateAll((all) => all.map((b) => b.getAttribute('aria-label').split(':')[0]))
  const placed = await starts()
  const beat = (label) => panel.getByRole('button', { name: `${label}:` })
  const swap = panel.getByLabel('Chord', { exact: true })
  await beat(placed[1]).click()
  await audible(page)
  await swap.selectOption('C♯m7')
  await page.waitForTimeout(300)
  assert.equal((await onPage())[1], 'C♯m7')
  await page.screenshot({ path: resolve(out, 'chords.png'), fullPage: true })
  await page.getByRole('button', { name: 'Play with chords' }).click()
  await page.locator('.cursor').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Stop' }).click()
  await panel.getByRole('button', { name: 'Undo' }).click()
  await page.waitForTimeout(300)
  assert.deepEqual(await onPage(), chart)
  await page.getByText('16 notes, corrected by hand.').waitFor()

  step('put a chord where there is none, move it, and leave it out')
  await beat('Bar 2, beat 2').click()
  await swap.waitFor()
  await page.waitForTimeout(300)
  assert.ok((await starts()).includes('Bar 2, beat 2'))
  assert.equal((await onPage()).length, chart.length + 1)
  await panel.getByRole('button', { name: 'A beat earlier' }).and(panel.locator(':disabled')).waitFor()
  // One the suggestions would never make.
  await swap.selectOption('Fdim')
  await panel.getByRole('button', { name: 'A beat later' }).click()
  await beat('Bar 2, beat 3').getByText('Fdim').waitFor()
  await page.waitForTimeout(300)
  assert.ok((await onPage()).includes('Fdim'))
  await page.screenshot({ path: resolve(out, 'chords-by-hand.png'), fullPage: true })
  await panel.getByRole('button', { name: 'Leave it out' }).click()
  await page.waitForTimeout(300)
  assert.deepEqual(await starts(), placed)
  assert.deepEqual(await onPage(), chart)

  step('a capo changes the shapes and the tab, and not the key')
  const shapes = page.getByRole('region', { name: 'Chord shapes' })
  assert.equal(await shapes.getByRole('button').count(), new Set(chart).size)
  await shapes.getByRole('button', { name: 'Hear E: 0 2 2 1 0 0' }).click()
  await audible(page)
  const capo = page.getByLabel('Capo', { exact: true })
  assert.equal(await capo.locator('option').filter({ hasText: '(easiest)' }).count(), 1)
  await capo.selectOption('2')
  await shapes.getByRole('button', { name: 'Hear E, held as D: x x 0 2 3 2' }).click()
  await audible(page)
  assert.equal(await page.getByLabel('Key', { exact: true }).inputValue(), 'E major')
  assert.equal(await page.getByLabel('Semitones moved').textContent(), '+2')
  await page.waitForTimeout(300)
  chart = await onPage()
  assert.equal(chart[0], 'E (D)')
  await page.screenshot({ path: resolve(out, 'capo.png'), fullPage: true })

  step('everything is still there after a reload')
  await page.reload()
  await page.getByText('16 notes, corrected by hand.').waitFor()
  assert.equal(await page.getByLabel('Key', { exact: true }).inputValue(), 'E major')
  await page.locator('.paper svg').first().waitFor()
  await page.waitForTimeout(500)
  assert.deepEqual(await onPage(), chart)
  assert.equal(await capo.inputValue(), '2')
  assert.deepEqual(await page.getByLabel('Version of Tune').locator('option').allTextContents(), ['Take 1', 'Take 1 (edit)'])

  step('go round a scrap by itself, say what it is, and keep that as an arrangement')
  await page.getByRole('link', { name: 'Tune', exact: true }).click()
  await page.getByRole('button', { name: 'Try with others' }).click()
  await page.getByText(/E major · \d+ bpm/).waitFor({ timeout: 20000 })
  const alone = await page.getByRole('status').first().textContent()
  await page.getByRole('button', { name: 'Go round' }).click()
  await page.getByText('2 times round').waitFor()
  const twice = await page.getByRole('status').first().textContent()
  assert.ok(seconds(twice) > 1.7 * seconds(alone), `${alone} once, ${twice} twice`)
  await page.getByLabel('What Tune is here').fill('Chorus')
  await page.getByRole('form', { name: 'Keep it' }).getByLabel('Name').fill('Loop of it')
  assert.equal(await page.getByRole('form', { name: 'Keep it' }).getByLabel('Keep it').locator('option:checked').textContent(), 'In Ode')
  await page.screenshot({ path: resolve(out, 'keeping.png'), fullPage: true })
  await page.getByRole('button', { name: 'Keep it' }).click()
  await page.getByText('Just as it is here').waitFor()
  await page.getByRole('link', { name: 'All ideas' }).click()
  await page.getByRole('link', { name: 'Loop of it Ode · Chorus: Tune' }).waitFor()
  await page.screenshot({ path: resolve(out, 'home.png'), fullPage: true })
  await page.getByRole('link', { name: /^Ode/ }).click()
  await page.getByRole('region', { name: 'Arrangements' }).getByRole('link', { name: 'Loop of it Chorus: Tune' }).waitFor()

  step('save as a file')
  const downloading = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Save as a file' }).click()
  const file = resolve(out, 'Ode.songbook.zip')
  await (await downloading).saveAs(file)
  assert.ok(readFileSync(file).length > 100_000)

  step('open it on a phone, offline, and add a strum to it')
  const phoneContext = await laptop.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: 'dark' })
  await phoneContext.addInitScript(listenIn)
  const phone = watch(await phoneContext.newPage())
  await phone.goto(url)
  await phone.evaluate(() => navigator.serviceWorker.ready)
  await phone.waitForTimeout(1500)
  await phoneContext.setOffline(true)
  await phone.reload()
  await phone.locator('input[type=file]').setInputFiles(file)
  await phone.getByRole('link', { name: /^Ode/ }).waitFor()
  await phone.getByRole('link', { name: /^Ode/ }).click()
  await phone.getByRole('button', { name: 'Music' }).click()
  await phone.locator('.paper svg').first().waitFor({ timeout: 20000 })
  await phone.waitForTimeout(500)
  await fits(phone)
  await phone.screenshot({ path: resolve(out, 'phone-song.png'), fullPage: true })

  step('play the transposed take, offline')
  await phone.getByRole('button', { name: 'Play recording' }).click()
  await phone.locator('.cursor').waitFor({ timeout: 15000 })
  await audible(phone)
  await phone.getByRole('button', { name: 'Stop' }).click()

  step('correct a note by touch, without the page jumping')
  await phone.getByText('16 notes, corrected by hand.').waitFor()
  await phone.locator('.paper').focus()
  for (let i = 0; i < 12; i++) await phone.keyboard.press('ArrowRight')
  const late = await phone.locator('.chosen').first().boundingBox()
  await phone.getByRole('button', { name: 'Done' }).tap()
  await phone.touchscreen.tap(late.x + late.width / 2, late.y + late.height / 2)
  await phone.getByRole('toolbar').waitFor()
  await phone.waitForTimeout(300)
  const scrolled = () => phone.evaluate(() => Math.round(scrollY))
  const before = await scrolled()
  await phone.getByRole('button', { name: 'Note up a semitone' }).tap()
  await phone.waitForTimeout(500)
  await phone.screenshot({ path: resolve(out, 'phone-correcting.png') })
  assert.ok(Math.abs((await scrolled()) - before) < 5, `the page jumped from ${before} to ${await scrolled()}`)
  await fits(phone)
  await phone.getByRole('button', { name: 'Undo' }).tap()
  await phone.getByRole('button', { name: 'Done' }).tap()
  await phone.getByRole('button', { name: 'Back to what was heard' }).click()
  await phone.getByText('15 notes.').waitFor()
  await phone.setViewportSize({ width: 320, height: 640 })
  await phone.getByRole('button', { name: 'Edit' }).click()
  await fits(phone)
  await phone.getByRole('button', { name: 'Chords', exact: true }).click()
  await phone.getByText('Your chords').waitFor()
  const [heading, button] = await Promise.all([phone.getByText('Your chords'), phone.getByRole('region', { name: 'Chords', exact: true }).getByRole('button', { name: 'Undo' })].map((l) => l.boundingBox()))
  assert.ok(heading.x + heading.width <= button.x || heading.y + heading.height <= button.y, 'the heading runs into the buttons')
  await fits(phone)
  await phone.screenshot({ path: resolve(out, 'phone-chords.png'), fullPage: true })
  await phone.getByRole('button', { name: 'Edit' }).click()
  await phone.setViewportSize({ width: 360, height: 740 })
  await record(phone, 3, 'phone-recording')
  await phone.getByRole('button', { name: 'Strumming' }).click()
  assert.equal(await phone.getByLabel('Put it').locator('option:checked').textContent(), 'In Ode')
  await phone.getByLabel('Name').fill('Strum')
  await phone.screenshot({ path: resolve(out, 'phone-filing.png') })
  await phone.getByRole('button', { name: 'Keep it' }).click()
  await phone.getByText('Chords are not written out yet').waitFor()

  step('move a scrap out among the ideas, tag it, find it and play it from the list')
  await phone.getByRole('link', { name: 'Strum', exact: true }).click()
  await phone.getByLabel('Where it is').selectOption({ label: 'With my ideas' })
  await phone.getByLabel('New tag').fill('Riff')
  await phone.getByRole('button', { name: 'Add', exact: true }).click()
  await phone.getByRole('button', { name: 'Take off the tag riff' }).waitFor()
  await phone.getByLabel('A few words').fill('might go under the chorus')
  await phone.getByLabel('A few words').blur()
  await fits(phone)
  await phone.screenshot({ path: resolve(out, 'phone-scrap.png'), fullPage: true })
  await phone.getByRole('link', { name: 'All ideas' }).click()
  await phone.getByRole('button', { name: 'riff', exact: true }).click()
  const rows = phone.getByRole('listitem').filter({ has: phone.getByRole('button', { name: /^(Play|Stop) / }) })
  assert.equal(await rows.count(), 1)
  await phone.getByRole('button', { name: 'Play Strum' }).click()
  await phone.getByRole('button', { name: 'Stop Strum' }).click()
  await phone.getByRole('button', { name: 'Play Strum' }).waitFor()
  await phone.getByRole('button', { name: 'riff', exact: true }).click()
  await phone.getByLabel('Find an idea').fill('chorus')
  assert.equal(await rows.count(), 1)
  await phone.getByLabel('Find an idea').fill('ode')
  assert.deepEqual(await rows.locator('a').evaluateAll((all) => all.map((a) => a.textContent.trim().split(/\s/)[0])), ['Tune'])
  await phone.getByLabel('Find an idea').fill('')
  await fits(phone)

  step('a take filed later is listed among the ideas, and can be glued into a song')
  await record(phone, 1, '')
  await phone.getByRole('button', { name: 'Later' }).click()
  await phone.getByText('Not filed yet').waitFor()
  await phone.screenshot({ path: resolve(out, 'phone-home.png'), fullPage: true })
  await phone.getByRole('link', { name: /^Ode/ }).click()
  await phone.getByLabel('Glue in an idea').selectOption({ label: 'Strum' })
  await phone.getByRole('region', { name: 'Strum' }).waitFor()
  await phone.getByRole('link', { name: 'All ideas' }).click()
  await phone.getByText('Ode · Strumming').waitFor()

  step('try scraps together: as they are, fitted, on top of each other, nudged while playing, and undone')
  await phone.getByRole('link', { name: /^Ode/ }).click()
  await phone.getByRole('button', { name: 'Try them together' }).click()
  const both = phone.locator('ol').getByRole('listitem')
  const [tune, strum] = [phone.getByRole('listitem', { name: 'Tune' }), phone.getByRole('listitem', { name: 'Strum' })]
  await tune.getByText(/E major · \d+ bpm/).waitFor({ timeout: 20000 })
  const blocks = () => phone.locator('.block').evaluateAll((all) => all.map((b) => ({ left: parseFloat(b.style.left), width: parseFloat(b.style.width), top: b.style.top })))
  await phone.waitForFunction(() => document.querySelectorAll('.block').length === 2)
  let [a, b] = await blocks()
  assert.ok(a.left === 0 && b.left > a.width, 'one after the other')
  await phone.getByRole('button', { name: 'Play', exact: true }).click()
  await phone.locator('.head').waitFor({ timeout: 20000 })
  await audible(phone)
  await phone.getByRole('button', { name: 'Fit them together' }).click()
  await strum.getByRole('button', { name: 'On top' }).click()
  await strum.getByText('Adjust').click()
  await strum.getByRole('button', { name: 'Fit the key' }).and(phone.locator('[aria-pressed=true]')).waitFor()
  ;[a, b] = await blocks()
  assert.notEqual(a.top, b.top, 'on top of each other')
  // It is a few hummed notes, with no beat to speak of. Another tune has one.
  await strum.getByText('None was found in it').waitFor()
  await phone.getByLabel('Add an idea').selectOption({ label: 'Tune' })
  const third = both.nth(2)
  await third.getByRole('button', { name: 'On top' }).click()
  await third.getByText('Adjust').click()
  await third.getByText('Keeps to the other’s all the way').waitFor()
  await third.getByRole('button', { name: 'Fit the beat' }).click()
  await third.getByText('Keeps its own').waitFor()
  await third.getByRole('button', { name: /^Take .* away$/ }).click()
  assert.equal(await both.count(), 2)
  await strum.getByRole('button', { name: 'Down a semitone' }).click()
  await strum.getByRole('button', { name: 'A beat later' }).click()
  await strum.getByLabel('Moved by').getByText('+1 beat').waitFor()
  await phone.waitForTimeout(1500)
  assert.equal(await phone.getByRole('button', { name: 'Stop' }).count(), 1, 'it went on playing')
  await audible(phone)
  await fits(phone)
  await phone.screenshot({ path: resolve(out, 'phone-try.png'), fullPage: true })
  await phone.getByRole('button', { name: 'Stop' }).click()

  step('a short one goes round under a longer one')
  await strum.getByRole('button', { name: 'Go round' }).click()
  await strum.getByText(/\d+ times round/).waitFor()
  const rounds = Number(await strum.getByLabel('Times round').textContent())
  assert.ok(rounds > 1 && (await phone.locator('.block i').count()) === rounds - 1, `${rounds} rounds`)
  await strum.getByRole('button', { name: 'Each time a beat longer' }).click()
  await phone.getByRole('button', { name: 'Undo' }).click()
  await phone.getByRole('button', { name: 'Play', exact: true }).click()
  await phone.locator('.head').waitFor({ timeout: 20000 })
  await audible(phone)
  await fits(phone)
  await phone.screenshot({ path: resolve(out, 'phone-round.png'), fullPage: true })
  await phone.getByRole('button', { name: 'Stop' }).click()

  step('keep it, change it, and go back to what was kept')
  const keeping = phone.getByRole('form', { name: 'Keep it' })
  await strum.getByLabel('What Strum is here').fill('Riff')
  await keeping.getByLabel('Name').fill('Riff under it')
  await phone.getByRole('button', { name: 'Keep it' }).click()
  await phone.getByText('Just as it is here').waitFor()
  await strum.getByRole('button', { name: 'Down a semitone' }).click()
  await phone.getByText('Changed since').waitFor()
  await fits(phone)
  await phone.screenshot({ path: resolve(out, 'phone-kept.png'), fullPage: true })
  await phone.getByRole('button', { name: 'Back to what was kept' }).click()
  await phone.getByText('Just as it is here').waitFor()
  // The one that came with the song file opens here, and Undo brings this one back.
  await phone.getByRole('link', { name: /^Loop of it/ }).click()
  await phone.getByRole('heading', { name: 'Loop of it' }).waitFor()
  assert.equal(await both.count(), 1)
  await phone.getByText('2 times round').waitFor()
  await phone.getByRole('button', { name: 'Undo' }).click()
  await phone.getByRole('heading', { name: 'Riff under it' }).waitFor()
  assert.equal(await both.count(), 2)
  for (const undone of ['back to what was kept', 'down a semitone', 'what it is here', 'go round']) {
    await phone.getByRole('button', { name: 'Undo' }).click()
    if (undone === 'go round') await phone.locator('.block i').first().waitFor({ state: 'detached' })
  }

  await strum.getByText('Adjust').click()
  await phone.getByRole('button', { name: 'Undo' }).click()
  await strum.getByLabel('Moved by').getByText('0', { exact: true }).waitFor()
  await phone.getByLabel('Add an idea').selectOption({ label: 'Tune' })
  assert.equal(await both.count(), 3, 'the same one may be there twice')
  await both.last().getByRole('button', { name: 'Move Tune up' }).click()
  await both.nth(1).getByRole('button', { name: 'Take Tune away' }).click()
  assert.equal(await both.count(), 2)
  // Still there after leaving, and nothing done here has touched the scrap.
  await phone.reload()
  await tune.getByText(/E major · \d+ bpm/).waitFor({ timeout: 20000 })
  assert.equal(await both.count(), 2)
  await tune.getByRole('link', { name: 'Tune' }).click()
  await phone.getByRole('button', { name: 'Edit', exact: true }).click()
  assert.equal(await phone.getByLabel('Semitones moved').textContent(), '+2')
  await phone.getByRole('link', { name: 'Back to Ode' }).click()
  await phone.getByRole('link', { name: 'All ideas' }).click()

  step('a month later an old idea is brought up, once a day, and can be tried with another')
  const DAY = 24 * 60 * 60 * 1000
  const old = phone.getByRole('region', { name: 'Remember this one?' })
  const dig = phone.getByRole('button', { name: 'Dig one out' })
  const later = async (days) => {
    await phone.clock.setFixedTime(Date.now() + days * DAY)
    await phone.reload()
    await phone.getByRole('heading', { name: 'Ideas', exact: true }).waitFor()
  }
  await dig.waitFor()
  assert.equal(await old.count(), 0, 'nothing is old yet')
  await later(30)
  // The take nobody has filed or played has waited longest.
  await old.getByText(/Not filed yet\. Recorded 4 weeks ago, and not looked at since/).waitFor()
  // The clock stands still, and the next one must be seen to come up after this one.
  await phone.clock.setFixedTime(Date.now() + 30 * DAY + 60_000)
  await old.getByRole('button', { name: 'Another' }).click()
  await old.getByRole('link', { name: 'Strum', exact: true }).waitFor()
  await old.getByText('might go under the chorus').waitFor()
  await fits(phone)
  await phone.screenshot({ path: resolve(out, 'phone-old-idea.png'), fullPage: true })
  await old.getByRole('button', { name: 'Play it' }).click()
  await audible(phone)
  await old.getByRole('button', { name: 'Stop it' }).click()
  await old.getByRole('button', { name: 'Play it' }).waitFor()
  await later(30)
  await old.getByRole('link', { name: 'Strum', exact: true }).waitFor()
  await old.getByRole('button', { name: 'Put it away' }).click()
  await dig.waitFor()
  await later(30)
  await dig.waitFor()
  assert.equal(await old.count(), 0, 'it stays away for the day')
  await later(31)
  await old.getByRole('link', { name: 'Tune', exact: true }).waitFor()
  await later(32)
  await dig.waitFor()
  assert.equal(await old.count(), 0, 'all have been up, and rest')
  await dig.click()
  await old.getByText('Not filed yet').waitFor()
  await old.getByRole('button', { name: 'Try it with something' }).click()
  await phone.getByRole('heading', { name: 'Try together' }).waitFor()
  assert.equal(await both.count(), 2)
  await phone.getByLabel('Add an idea').selectOption({ label: 'Any one, at random' })
  assert.equal(await both.count(), 3)
  assert.equal(new Set(await both.evaluateAll((all) => all.map((li) => li.getAttribute('aria-label')))).size, 3, 'each a different one')
  await phone.waitForFunction(() => document.querySelectorAll('.block').length === 3, null, { timeout: 20000 })
  await fits(phone)
  await phone.getByRole('button', { name: 'Undo' }).click()
  await phone.getByRole('button', { name: 'Undo' }).click()
  await tune.waitFor()
  await strum.waitFor()

  step('two devices share a folder')
  // A real folder of the browser's own stands in for one on the disk, as the system's folder window cannot be worked
  // from here. The test carries the files between the two, as Syncthing would.
  const folderStub = () => {
    window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('My Song Book', { create: true })
  }
  const look = (p) => p.evaluate(async () => {
    const folder = await window.showDirectoryPicker()
    const files = {}
    for await (const f of folder.values()) {
      const bytes = new Uint8Array(await (await f.getFile()).arrayBuffer())
      let text = ''
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
      files[f.name] = btoa(text)
    }
    return files
  })
  const carry = async (from, to, which = () => true) => {
    const [theirs, ours] = [await look(from), await look(to)]
    const put = Object.entries(theirs).filter(([name, data]) => which(name) && ours[name] !== data)
    await to.evaluate(async (files) => {
      const folder = await window.showDirectoryPicker()
      for (const [name, data] of files) {
        const out = await (await folder.getFileHandle(name, { create: true })).createWritable()
        await out.write(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)))
        await out.close()
      }
    }, put)
  }
  const one = page
  await one.getByRole('link', { name: 'All ideas' }).click()
  await one.evaluate(folderStub)
  await one.getByRole('button', { name: 'Choose sync folder' }).click()
  await one.getByText('In step with the folder “My Song Book”').waitFor()
  const names = Object.keys(await look(one))
  assert.ok(['Song', 'Scrap'].every((kind) => names.some((n) => n.startsWith(`${kind} (`) && n.endsWith('.json'))) && names.some((n) => /^Recording .*\.wav$/.test(n)), names.join())

  const other = await laptop.newContext({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  await other.addInitScript(folderStub)
  const two = watch(await other.newPage())
  await two.goto(url)
  await carry(one, two, (name) => name.endsWith('.json'))
  await two.getByRole('button', { name: 'Choose sync folder' }).click()
  await two.getByText('1 recording has not arrived yet').waitFor()
  await two.getByRole('link', { name: /^Ode/ }).click()
  await two.getByText('it may still be on its way').waitFor()
  await carry(one, two)
  await two.getByRole('button', { name: 'Music' }).click({ timeout: 40000 })
  await two.getByText('16 notes, corrected by hand.').waitFor()

  step('changes made on both while apart are both kept')
  await two.getByLabel('Song title').fill('Ode to Joy')
  await two.getByLabel('Song title').blur()
  await one.getByRole('link', { name: /^Ode/ }).click()
  await one.getByLabel('Down a semitone').click()
  await one.waitForTimeout(5000)
  await two.waitForTimeout(1000)
  await carry(one, two)
  await carry(two, one)
  await one.waitForFunction(() => document.querySelector('[aria-label="Song title"]').value === 'Ode to Joy', null, { timeout: 40000 })
  await two.getByRole('button', { name: 'Edit' }).click()
  for (const p of [one, two]) await p.getByLabel('Semitones moved').getByText('+1').waitFor({ timeout: 40000 })

  step('a song deleted on one goes from the other, and its scraps stay among the ideas')
  await two.getByRole('button', { name: 'Delete song' }).click()
  await two.getByText('No songs yet').waitFor()
  await two.getByText('Idea · Tune').waitFor()
  await two.getByRole('link', { name: 'Loop of it Chorus: Tune' }).waitFor()
  await fits(two)
  await two.screenshot({ path: resolve(out, 'phone-sync.png'), fullPage: true })
  await two.waitForTimeout(5000)
  await carry(two, one)
  await one.getByText('No songs yet').waitFor({ timeout: 40000 })
  await one.getByText('Idea · Tune').waitFor({ timeout: 40000 })
  await one.getByRole('link', { name: 'Loop of it Chorus: Tune' }).waitFor()
  await one.screenshot({ path: resolve(out, 'sync.png'), fullPage: true })
  await one.reload()
  await one.getByText('In step with the folder').waitFor()
  await one.evaluate(folderStub)
  assert.equal(Object.keys(await look(one)).filter((n) => n.endsWith('.wav')).length, 1)

  step('a song file saved by 0.4.0 opens as it was')
  const fresh = await laptop.newContext({ viewport: { width: 1280, height: 900 } })
  const reader = watch(await fresh.newPage())
  await reader.goto(url)
  await reader.locator('input[type=file]').setInputFiles(fixture)
  await reader.getByRole('link', { name: /^Ode/ }).click()
  await reader.getByText('16 notes, corrected by hand.').waitFor({ timeout: 20000 })
  assert.equal(await reader.getByLabel('Key', { exact: true }).inputValue(), 'E major')
  assert.deepEqual(await reader.getByLabel('Version of Tune').locator('option').allTextContents(), ['Take 1', 'Take 1 (edit)'])
  await fresh.close()

  step('a muted microphone is named as such')
  const silent = resolve(out, 'silence.wav')
  writeFileSync(silent, encodeWav(new Int16Array(48000 * 3), 48000))
  const muted = await launch(silent)
  browsers.push(muted)
  const quiet = watch(await muted.newPage())
  await quiet.goto(url)
  await quiet.getByRole('button', { name: 'Record', exact: true }).click()
  await quiet.getByText('Tap to stop').waitFor()
  await quiet.waitForTimeout(800)
  await quiet.getByRole('button', { name: 'Stop recording' }).click()
  await quiet.getByText('pure silence').waitFor()

  step('a database made by the real 0.4.0 opens after the update')
  // 0.4.0 built from its tag, served where this version will be, so that both use the same browser storage.
  const released = mkdtempSync(join(tmpdir(), 'song-book-0.4.0-'))
  try {
    const files = unzipSync(execSync('git archive --format=zip v0.4.0', { cwd: root, maxBuffer: 1 << 30 }))
    for (const [name, bytes] of Object.entries(files)) {
      if (name.endsWith('/')) continue
      mkdirSync(dirname(join(released, name)), { recursive: true })
      writeFileSync(join(released, name), bytes)
    }
    symlinkSync(resolve(root, 'node_modules'), join(released, 'node_modules'), 'junction')
    await build({ root: released, logLevel: 'error' })
    const profile = join(released, 'profile')
    const at = `http://localhost:${port + 1}/`
    const serve = (dir) => preview({ root: dir, logLevel: 'error', preview: { port: port + 1, strictPort: true } })
    const open = () => chromium.launchPersistentContext(profile, {
      channel: 'msedge', serviceWorkers: 'block', viewport: { width: 1280, height: 900 },
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`],
    })
    let oldServer = await serve(released)
    let ctx = await open()
    let p = watch(ctx.pages()[0] ?? (await ctx.newPage()))
    await p.goto(at)
    await p.getByText('Nothing yet').waitFor()
    await record(p, humSeconds, '')
    await p.getByLabel('Title').fill('Made by 0.4.0')
    await p.getByRole('button', { name: 'Start the song' }).click()
    await p.getByText('15 notes.').waitFor({ timeout: 20000 })
    await p.getByLabel('Up a semitone').click()
    await p.waitForFunction(() => document.querySelector('[aria-label="Key"]')?.value === 'E♭ major')
    await p.waitForTimeout(1000)
    await ctx.close()
    await oldServer.close()

    oldServer = await serve(root)
    ctx = await open()
    p = watch(ctx.pages()[0] ?? (await ctx.newPage()))
    await p.goto(at)
    await p.getByRole('link', { name: /^Made by 0\.4\.0/ }).click()
    await p.getByText('15 notes.').waitFor({ timeout: 20000 })
    assert.equal(await p.getByLabel('Key', { exact: true }).inputValue(), 'E♭ major')
    await p.screenshot({ path: resolve(out, 'updated.png'), fullPage: true })
    await ctx.close()
    await oldServer.close()
  } finally {
    // The link to node_modules first, on its own, so that deleting the rest cannot reach through it.
    let unlinked = false
    try {
      unlinkSync(join(released, 'node_modules'))
      unlinked = true
    } catch (e) {
      unlinked = e.code === 'ENOENT'
    }
    if (unlinked) rmSync(released, { recursive: true, force: true })
    else console.warn(`Left ${released} behind`)
  }

  assert.deepEqual(problems, [])
  console.log('All good. Screenshots are in .e2e/')
} catch (e) {
  failed = true
  console.error(e)
  if (problems.length) console.error(problems.join('\n'))
  for (const b of browsers) for (const c of b.contexts()) for (const [i, p] of c.pages().entries()) {
    await p.screenshot({ path: resolve(out, `failed-${i}.png`) }).catch(() => {})
  }
} finally {
  for (const b of browsers) await b.close()
  await server.close()
}
process.exit(failed ? 1 : 0)
