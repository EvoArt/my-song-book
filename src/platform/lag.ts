/**
 * How late sound comes back: out through the headphones, and in again through the microphone. It belongs to this device and
 * what is plugged into it, so it is remembered here and never synced.
 */

import { lagBacking, measureLag } from '../core/along'
import { describeFault, Recorder } from './recorder'

const PLACE = 'lag'

/** In seconds, or null if it was never measured. */
export function knownLag(): number | null {
  try {
    const lag = JSON.parse(localStorage.getItem(PLACE) ?? 'null')
    return typeof lag === 'number' && lag >= 0 && lag < 1 ? lag : null
  } catch {
    return null
  }
}

export function setLag(lag: number | null): void {
  try {
    if (lag === null) localStorage.removeItem(PLACE)
    else localStorage.setItem(PLACE, JSON.stringify(lag))
  } catch {
    // Not allowed to remember anything: it is guessed, then.
  }
}

/** Plays clicks and listens for them. Takes about six seconds, and fails with a reason that can be shown. */
export async function findLag(): Promise<number> {
  const backing = lagBacking(48000)
  let lost = () => {}
  const gone = new Promise<void>((resolve) => (lost = resolve))
  const recorder = await Recorder.start(() => {}, lost, backing)
  await Promise.race([gone, new Promise((done) => setTimeout(done, (backing.one + 1) * 1000))])
  const take = await recorder.stop()
  if (take.fault === 'noAudio' || take.fault === 'silence') throw new Error(describeFault(take.fault))
  const lag = take.backingAt === null ? null : measureLag(take.samples, take.sampleRate, backing.clicks.map((c) => take.backingAt! + c.at))
  if (lag === null) throw new Error('The clicks could not be heard. Turn the sound up, hold an earpiece right against the microphone, and try again.')
  setLag(lag)
  return lag
}
