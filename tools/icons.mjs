/** Draws every PNG icon from `public/icon.svg`. Only needed when the icon changes: `node tools/icons.mjs`. */
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'

const svg = readFileSync('public/icon.svg', 'utf8')
const browser = await chromium.launch({ channel: 'msedge' })

async function draw(path, size, { markup = svg, scale = 1, round = false } = {}) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>html,body{margin:0;background:none}body{height:100vh;display:grid;place-items:center}
    svg{width:${100 * scale}vw;${round ? 'border-radius:50%' : ''}}</style>${markup}`)
  await page.screenshot({ path, omitBackground: true })
  await page.close()
}

for (const size of [192, 512]) await draw(`public/icon-${size}.png`, size)

// Android's adaptive icon: the drawing alone, kept to the middle so that any mask shape leaves it whole.
const drawing = svg.replace(/<rect[^>]*\/>/, '')
for (const [density, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
  const folder = `android/app/src/main/res/mipmap-${density}`
  await draw(`${folder}/ic_launcher.png`, 48 * k)
  await draw(`${folder}/ic_launcher_round.png`, 48 * k, { round: true })
  await draw(`${folder}/ic_launcher_foreground.png`, 108 * k, { markup: drawing, scale: 0.72 })
}
await browser.close()
