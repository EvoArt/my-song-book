/**
 * Opens the built app on a phone plugged in by USB (USB debugging on). The phone sees it as localhost, which is
 * the one address without https where Android allows the microphone. Leave this running while you use it.
 */
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { build, preview } from 'vite'

const PORT = 4173
const sdk = join(process.env.LOCALAPPDATA ?? '', 'Android/Sdk/platform-tools/adb.exe')
const adb = (...args) => execFileSync(existsSync(sdk) ? sdk : 'adb', args, { encoding: 'utf8' })

const phones = adb('devices').split('\n').slice(1).filter((l) => /\tdevice\s*$/.test(l))
if (!phones.length) {
  console.error('No phone found. Plug it in, turn on USB debugging, and accept the prompt on its screen.')
  process.exit(1)
}
await build({ logLevel: 'error' })
await preview({ preview: { port: PORT, strictPort: true } })
adb('reverse', `tcp:${PORT}`, `tcp:${PORT}`)
adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `http://localhost:${PORT}/`)
console.log('Opened on the phone. Ctrl+C to stop.')
