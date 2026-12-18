/** What the Android app does differently from the browser. */

import { KeepAwake } from '@capacitor-community/keep-awake'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

export const isApp = Capacitor.isNativePlatform()

/** A multiple of 3, so that pieces of base64 join up without padding in the middle. */
const PIECE = 3 * 256 * 1024

export function* base64Pieces(bytes: Uint8Array): Generator<string> {
  for (let at = 0; at < bytes.length; at += PIECE) {
    let text = ''
    const piece = bytes.subarray(at, at + PIECE)
    // In steps, because one call cannot take this many arguments.
    for (let i = 0; i < piece.length; i += 8192) text += String.fromCharCode(...piece.subarray(i, i + 8192))
    yield btoa(text)
  }
}

/**
 * Puts a file in the app's cache, in a folder that is emptied first. Returns where, relative to the cache. Written in
 * pieces: a long recording is too big to cross to Android in one go.
 */
export async function toCache(folder: string, name: string, bytes: Uint8Array): Promise<string> {
  const path = `${folder}/${name}`
  const directory = Directory.Cache
  await Filesystem.rmdir({ path: folder, directory, recursive: true }).catch(() => {})
  await Filesystem.mkdir({ path: folder, directory, recursive: true })
  let first = true
  for (const data of base64Pieces(bytes)) {
    if (first) await Filesystem.writeFile({ path, directory, data })
    else await Filesystem.appendFile({ path, directory, data })
    first = false
  }
  return path
}

/** Opens Android's share menu on a file. */
export async function shareFile(name: string, bytes: Uint8Array): Promise<void> {
  const path = await toCache('share', name, bytes)
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
  try {
    await Share.share({ title: name, files: [uri] })
  } catch (e) {
    // Closing the menu without choosing anything is reported as an error. It is not one.
    if (!/cancel/i.test(String((e as Error).message))) throw e
  }
}

/** Hands a file to the user: Android's share menu in the app, an ordinary download in a browser. */
export async function giveFile(name: string, bytes: Uint8Array<ArrayBuffer>, type: string): Promise<void> {
  if (isApp) return shareFile(name, bytes)
  const url = URL.createObjectURL(new Blob([bytes], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Stops the screen from sleeping. Returns how to let it sleep again. Never fails: a take matters more. */
export async function keepAwake(): Promise<() => Promise<void>> {
  if (isApp) {
    await KeepAwake.keepAwake().catch(() => {})
    return () => KeepAwake.allowSleep().catch(() => {})
  }
  const lock = await navigator.wakeLock?.request('screen').catch(() => null)
  return async () => {
    await lock?.release().catch(() => {})
  }
}
