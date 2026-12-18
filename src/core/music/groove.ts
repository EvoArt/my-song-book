/**
 * Drums made up to go with a tune or a strum.
 *
 * They are written on the take's own beat map, so they follow it as it speeds up or slows down, and wherever it is moved to in
 * a trial. Each style is a bar written by hand, which is then changed to suit the music under it: a kick where the music leans
 * hardest off the beat, quieter where it is quiet, and a fill where it stops for breath. The patterns and how far they follow
 * are opinions, like the odds in `harmony.ts`.
 */

import { PPQ, SIXTEENTH, type Drum, type DrumHit } from '../model'

export type Style = 'straight' | 'half' | 'floor' | 'busy' | 'light' | 'waltz' | 'steady'

interface Pattern {
  name: string
  /** What it is like, for someone choosing. */
  says: string
  /** A sixteenth to a character: `X` hard, `x` as usual, `o` softly, `.` nothing. As many as there are sixteenths in a bar. */
  bar: Partial<Record<Drum, string>>
  /** How many kicks a bar may be given where the music leans. */
  follows: number
  /** Whether it fills in the last beat of every fourth bar, if the music is silent there. */
  fills: boolean
}

const PATTERNS: Record<Style, Pattern> = {
  straight: {
    name: 'Straight', says: 'Kick on one and three, snare on two and four', follows: 1, fills: true,
    bar: { kick: 'X.......x.......', snare: '....X.......X...', hat: 'x.o.x.o.x.o.x.o.' },
  },
  half: {
    name: 'Half time', says: 'The snare only on three, so it feels slower', follows: 1, fills: true,
    bar: { kick: 'X.........x.....', snare: '........X.......', hat: 'x.o.x.o.x.o.x.o.' },
  },
  floor: {
    name: 'Four on the floor', says: 'A kick on every beat, the hats between', follows: 0, fills: true,
    bar: { kick: 'X...x...x...x...', snare: '....X.......X...', hat: '..x...x...x...x.' },
  },
  busy: {
    name: 'Busy', says: 'Sixteenths on the hats, and more kicks where the music pushes', follows: 2, fills: true,
    bar: { kick: 'X.....x.........', snare: '....X.......X...', hat: 'xoooxoooxoooxooo' },
  },
  light: {
    name: 'Light', says: 'A hat on each beat and not much else', follows: 2, fills: false,
    bar: { kick: 'X...............', snare: '............o...', hat: 'x...x...x...x...' },
  },
  waltz: {
    name: 'Waltz', says: 'One, two, three: the kick, then two soft snares', follows: 1, fills: false,
    bar: { kick: 'X...........', snare: '....o...o...', hat: 'x...x...x...' },
  },
  steady: {
    name: 'Steady', says: 'Kick on one, snare on three, hats in between', follows: 1, fills: true,
    bar: { kick: 'X...........', snare: '........X...', hat: 'x.o.x.o.x.o.' },
  },
}

/** The styles there are for this many beats in a bar, the plainest first. */
export const stylesFor = (beatsPerBar: number): Style[] =>
  (Object.keys(PATTERNS) as Style[]).filter((s) => [...Object.values(PATTERNS[s].bar)][0].length === beatsPerBar * 4)

export const styleName = (style: string): string => PATTERNS[style as Style]?.name ?? style
export const styleSays = (style: string): string => PATTERNS[style as Style]?.says ?? ''

/** The style that is played: the one chosen, or if that does not suit the bar, the plainest that does, as when a take is read in three after drums were chosen in four. */
export function styleIn(style: string, beatsPerBar: number): Style | null {
  const all = stylesFor(beatsPerBar)
  return all.length ? (all.includes(style as Style) ? (style as Style) : all[0]) : null
}
const suited = (style: string, beatsPerBar: number): Pattern | null => {
  const s = styleIn(style, beatsPerBar)
  return s && PATTERNS[s]
}

/** Where something starts in the music, and how much it stands out: louder and longer is more. */
export interface Onset {
  tick: number
  weight: number
}

export interface Music {
  onsets: Onset[]
  beatsPerBar: number
  /** Where the music is over. Drums go on to the end of the bar that is in. */
  end: number
}

const LEVEL: Record<string, number> = { X: 1, x: 0.75, o: 0.5 }
/** An onset this much of the strongest ones counts as leaning. */
const LEANS = 0.6
/** How quiet the drums get in the quietest bar, against the loudest. */
const QUIETEST = 0.6
const FILL = [0.55, 0.65, 0.8, 0.95]

const inOrder = (a: DrumHit, b: DrumHit) => a.tick - b.tick || ['hat', 'snare', 'kick'].indexOf(a.drum) - ['hat', 'snare', 'kick'].indexOf(b.drum)

/** The weights of the strongest few, as the loudest onset may be a slip. */
function strongest(onsets: Onset[]): number {
  const sorted = onsets.map((o) => o.weight).sort((a, b) => b - a)
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.1))] || 1
}

/** Drums in a style, on the music's own beat map. Empty when there is nothing to follow. */
export function grooveFor({ onsets, beatsPerBar, end }: Music, style: string): DrumHit[] {
  const pattern = suited(style, beatsPerBar)
  if (!pattern || !onsets.length) return []
  const bar = beatsPerBar * PPQ
  const slots = beatsPerBar * 4
  const sorted = [...onsets].sort((a, b) => a.tick - b.tick)
  // From the first bar line the music has reached, so that an upbeat is sung alone. A note a little early is on it.
  const first = Math.ceil((sorted[0].tick - SIXTEENTH) / bar) * bar
  // Music that runs a little into a bar does not start another.
  const last = Math.max(end - SIXTEENTH, sorted[sorted.length - 1].tick + 1)
  const bars = Math.ceil((last - first) / bar)
  if (bars < 1) return []
  const top = strongest(sorted)

  // How loud the music is in each bar, against its loudest bar. A bar with nothing in it goes on as the one before.
  const loudness: number[] = []
  for (let b = 0; b < bars; b++) {
    const mine = sorted.filter((o) => o.tick >= first + b * bar - SIXTEENTH / 2 && o.tick < first + (b + 1) * bar - SIXTEENTH / 2)
    loudness.push(mine.length ? mine.reduce((s, o) => s + o.weight, 0) / mine.length : (loudness[b - 1] ?? 1))
  }
  const loudest = Math.max(...loudness)

  const hits: DrumHit[] = []
  for (let b = 0; b < bars; b++) {
    const start = first + b * bar
    const scale = QUIETEST + (1 - QUIETEST) * (loudness[b] / loudest)
    const at = (slot: number) => start + slot * SIXTEENTH
    // What is in the music at each sixteenth, the strongest if there are several.
    const music = new Map<number, number>()
    for (const o of sorted) {
      const slot = Math.round((o.tick - start) / SIXTEENTH)
      if (slot >= 0 && slot < slots) music.set(slot, Math.max(music.get(slot) ?? 0, o.weight))
    }
    const fill = pattern.fills && (b + 1) % 4 === 0 && b < bars - 1 && ![...music.keys()].some((s) => s >= slots - 4)
    const place = (drum: Drum, slot: number, level: number) => hits.push({ tick: at(slot), drum, level: Math.round(100 * Math.max(0.2, level * scale)) / 100 })

    for (const [drum, line] of Object.entries(pattern.bar) as [Drum, string][]) {
      for (let s = 0; s < slots; s++) {
        if (line[s] === '.' || (fill && s >= slots - 4 && drum !== 'kick')) continue
        place(drum, s, LEVEL[line[s]])
      }
    }
    if (fill) FILL.forEach((level, i) => place('snare', slots - 4 + i, level))

    // A kick where the music leans hardest off the pattern's own: on an eighth, and not where the snare answers.
    const kicks = new Set([...(pattern.bar.kick ?? '')].flatMap((c, s) => (c === '.' ? [] : [s])))
    const snares = new Set([...(pattern.bar.snare ?? '')].flatMap((c, s) => (c === '.' ? [] : [s])))
    const leaning = [...music].filter(([s, w]) => s % 2 === 0 && !kicks.has(s) && !snares.has(s) && w >= LEANS * top && !(fill && s >= slots - 4))
      .sort((x, y) => y[1] - x[1]).slice(0, pattern.follows)
    for (const [s, w] of leaning) place('kick', s, 0.75 * Math.min(1, w / top))
  }
  return hits.filter((h) => h.tick >= 0).sort(inOrder)
}

/** What it stands out by: how loud it is, and how long, up to a beat. */
export const weightOf = (level: number, ticks: number): number => level * (0.5 + 0.5 * Math.min(1, Math.max(0, ticks) / PPQ))
