/**
 * Builds the Android app: `npm run apk`. The result is `dist-apk/my-song-book-<version>.apk`.
 *
 * Needs the Android SDK, Java 21, and the signing key. Paths can be overridden with ANDROID_HOME, SONGBOOK_JAVA and
 * SONGBOOK_SIGNING (a properties file with storeFile, password and alias).
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { build } from 'vite'

const local = process.env.LOCALAPPDATA ?? ''
const javaFolder = join(local, 'Programs', 'jdk-21')
const java = process.env.SONGBOOK_JAVA ?? (existsSync(javaFolder) ? join(javaFolder, readdirSync(javaFolder)[0]) : process.env.JAVA_HOME)
const sdk = process.env.ANDROID_HOME ?? join(local, 'Android', 'Sdk')
const signing = process.env.SONGBOOK_SIGNING ?? join(homedir(), '.android', 'my-song-book', 'signing.properties')
if (!existsSync(signing)) {
  console.error(`No signing key at ${signing}.\nDo not make a new one if the app is already on a phone: the update would not install.`)
  process.exit(1)
}

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
await build({ mode: 'app', logLevel: 'error' })
execFileSync(process.execPath, ['node_modules/@capacitor/cli/bin/capacitor', 'sync', 'android'], { stdio: 'inherit' })
// The wrapper's own jar, rather than gradlew.bat, which does not cope with spaces in the path.
execFileSync(join(java, 'bin', 'java'), ['-jar', resolve('android/gradle/wrapper/gradle-wrapper.jar'), '-p', resolve('android'), 'assembleRelease', '--console=plain', '-q'], {
  stdio: 'inherit',
  cwd: 'android',
  env: { ...process.env, JAVA_HOME: java, ANDROID_HOME: sdk, SONGBOOK_SIGNING: signing },
})
mkdirSync('dist-apk', { recursive: true })
const apk = `dist-apk/my-song-book-${version}.apk`
copyFileSync('android/app/build/outputs/apk/release/app-release.apk', apk)
console.log(`Built ${apk}`)
