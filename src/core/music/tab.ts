/** Where to play each note on a guitar in standard tuning. */

/** Open strings, first (thinnest) to sixth. */
export const OPEN_STRINGS = [64, 59, 55, 50, 45, 40]
export const TOP_FRET = 15
export const LOWEST = OPEN_STRINGS[5]
export const HIGHEST = OPEN_STRINGS[0] + TOP_FRET

export interface Fingering {
  /** 1 = thinnest. */
  string: number
  /** Counted from the capo, if there is one. */
  fret: number
}

/** Octaves to add so the whole tune fits on the neck above the capo. Zero whenever it already does. */
export function octaveToFit(pitches: number[], capo = 0): number {
  if (!pitches.length) return 0
  const lo = Math.min(...pitches)
  const hi = Math.max(...pitches)
  const lowest = LOWEST + capo
  if (lo >= lowest && hi <= HIGHEST) return 0
  if (lo < lowest) return Math.ceil((lowest - lo) / 12)
  // Too high: come down only as far as the bottom of the neck allows.
  return -Math.min(Math.ceil((hi - HIGHEST) / 12), Math.floor((lo - lowest) / 12))
}

/** Moving the hand costs more than crossing strings, and low frets are easier than high ones. */
const FRET_COST = 0.15
const SHIFT_COST = 1
const STRING_COST = 0.35
/** Frets the hand covers without moving. */
const REACH = 3

/** Fingers a whole tune at once. A note that is not on the neck above the capo comes back null. */
export function fingerTune(pitches: number[], capo = 0): (Fingering | null)[] {
  const options = pitches.map((p) =>
    OPEN_STRINGS.map((open, i) => ({ string: i + 1, fret: p - open - capo })).filter((f) => f.fret >= 0 && f.fret + capo <= TOP_FRET),
  )
  const out: (Fingering | null)[] = pitches.map(() => null)
  const playable = pitches.map((_, i) => i).filter((i) => options[i].length)
  if (!playable.length) return out

  const cost: number[][] = []
  const back: number[][] = []
  playable.forEach((i, k) => {
    const prev = k ? options[playable[k - 1]] : []
    cost.push([])
    back.push([])
    options[i].forEach((f, j) => {
      let best = k ? Infinity : 0
      let from = -1
      prev.forEach((g, h) => {
        const total = cost[k - 1][h] + moveCost(g, f)
        if (total < best) {
          best = total
          from = h
        }
      })
      cost[k][j] = best + FRET_COST * f.fret
      back[k][j] = from
    })
  })
  let j = cost[cost.length - 1].indexOf(Math.min(...cost[cost.length - 1]))
  for (let k = playable.length - 1; k >= 0; k--) {
    out[playable[k]] = options[playable[k]][j]
    j = back[k][j]
  }
  return out
}

function moveCost(a: Fingering, b: Fingering): number {
  const strings = STRING_COST * Math.abs(a.string - b.string)
  // An open string needs no hand, so it neither costs a shift nor pins the next one.
  if (a.fret === 0 || b.fret === 0) return strings
  return strings + SHIFT_COST * Math.max(0, Math.abs(a.fret - b.fret) - REACH)
}
