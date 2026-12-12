/** The written tune as alphaTex, the text format alphaTab draws notation and tab from. */

import { SIXTEENTH, type Key, type WrittenNote } from '../model'
import { signatureOf } from './key'
import { fingerTune } from './tab'

/** Signatures from seven flats to seven sharps, as alphaTex names them: each mode by its own tonic. */
const KS = {
  major: ['cb', 'gb', 'db', 'ab', 'eb', 'bb', 'f', 'c', 'g', 'd', 'a', 'e', 'b', 'f#', 'c#'],
  minor: ['abminor', 'ebminor', 'bbminor', 'fminor', 'cminor', 'gminor', 'dminor', 'aminor', 'eminor', 'bminor',
    'f#minor', 'c#minor', 'g#minor', 'd#minor', 'a#minor'],
}

export interface SheetOptions {
  title: string
  key: Key
  tempo: number
  beatsPerBar: number
}

/**
 * Splits a stretch of one bar (in sixteenths) into lengths that can be written as single notes, so that the beats
 * of the bar stay visible. From sam's `build_melody.py`.
 */
export function splitLength(from: number, to: number, isRest = false): number[] {
  const out: number[] = []
  for (let at = from; at < to; ) {
    const left = to - at
    let d: number
    if (at % 4 !== 0) {
      const toBeat = 4 - (at % 4)
      // A quarter note on the half-beat is ordinary syncopation and easier to read than two tied eighths.
      d = !isRest && at % 4 === 2 && left >= 4 && at % 8 === 2 ? 4 : Math.min(left, toBeat)
    } else {
      d = [16, 12, 8, 6, 4, 3, 2, 1].find(
        (n) => n <= left && (n <= 4 || at % 8 === 0 || (!isRest && n <= 8)) && (n < 12 || at === 0),
      )!
    }
    out.push(d)
    at += d
  }
  return out
}

const DURATION: Record<number, string> = {
  16: '1', 12: '2 {d}', 8: '2', 6: '4 {d}', 4: '4', 3: '8 {d}', 2: '8', 1: '16',
}

export function toAlphaTex(notes: WrittenNote[], options: SheetOptions): string {
  const bar = options.beatsPerBar * 4
  const fingering = fingerTune(notes.map((n) => n.pitch))
  const end = notes.reduce((m, n) => Math.max(m, n.tick + n.length), 0) / SIXTEENTH
  const bars: string[][] = Array.from({ length: Math.max(1, Math.ceil(end / bar)) }, () => [])

  const write = (from: number, to: number, what: (first: boolean) => string | null) => {
    let first = true
    for (let at = from; at < to; ) {
      const b = Math.floor(at / bar)
      const stop = Math.min(to, (b + 1) * bar)
      for (const d of splitLength(at - b * bar, stop - b * bar, what(true) === null)) {
        const [duration, dot] = DURATION[d].split(' ')
        bars[b].push(`${what(first) ?? 'r'}.${duration}${dot ? ` ${dot}` : ''}`)
        first = false
      }
      at = stop
    }
  }

  let at = 0
  notes.forEach((n, i) => {
    const from = n.tick / SIXTEENTH
    const to = from + n.length / SIXTEENTH
    if (from > at) write(at, from, () => null)
    const f = fingering[i]
    write(from, to, (first) => (f ? `${first ? f.fret : '-'}.${f.string}` : null))
    at = to
  })
  write(at, bars.length * bar, () => null)

  const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const ks = KS[options.key.mode][signatureOf(options.key) + 7]
  return [
    `\\title ${quote(options.title)}`,
    `\\tempo ${Math.round(options.tempo)}`,
    '.',
    '\\track "Guitar"',
    '\\staff {score tabs}',
    '\\tuning e4 b3 g3 d3 a2 e2',
    `\\ks ${ks} \\ts ${options.beatsPerBar} 4`,
    bars.map((b) => b.join(' ')).join(' |\n'),
  ].join('\n')
}
