/**
 * The page of a scrap as MusicXML, for score programs: what its card shows, bar by bar at one tempo, which a MIDI file that
 * follows a hum as it drifts serves badly.
 *
 * A tune is written for guitar, in notation and tab, as the card draws it, with its chords named above and the shapes that
 * are shown drawn as diagrams. A strum's chords are what it plays, so they are written out as those shapes, held. Drums, a
 * beat's or made up for a take, go on a staff of their own.
 */

import { SIXTEENTH, type DrumHit, type Edits, type Key, type Quality, type ScrapKind, type WrittenChord, type WrittenNote } from './model'
import { readStrum } from './music/chart'
import { endOf, spell } from './music/chords'
import { readBeat } from './music/drums'
import { placeChords, transposeChords } from './music/harmony'
import { signatureOf, transposeKey } from './music/key'
import { splitLength } from './music/score'
import { shapeFor } from './music/shapes'
import { fingerTune, OPEN_STRINGS } from './music/tab'
import { backingOf, sheetFor, write, type Listening } from './transcribe'

export interface Score {
  title: string
  /** Null for drums alone. */
  key: Key | null
  /** Beats per minute, as it plays: the take's tempo times its speed. */
  tempo: number
  beatsPerBar: number
  /** A tune as it sounds, after transposing and any move onto the neck. */
  notes: WrittenNote[]
  /** As they sound. */
  chords: WrittenChord[]
  /** For a strum, whose chords are what is played, so they are written out as notes and not only named. */
  strummed: boolean
  capo: number
  drums: DrumHit[]
  /** Where the music is over. */
  end: number
}

/** Null for a scrap with nothing on its page: a tune with no notes, a strum or a beat with no beat to it. */
export function scoreOf(title: string, kind: ScrapKind, edits: Edits, listening: Pick<Listening, 'heard' | 'tuning' | 'rough' | 'hits'>): Score | null {
  const { beatsPerBar = 4, capo = 0, transpose = 0, speed = 1 } = edits
  const backing = () => backingOf(kind, edits, listening)
  if (kind === 'tune') {
    if (!listening.heard.length) return null
    const written = write(listening, edits)
    if (!written.notes.length) return null
    const sheet = sheetFor(edits, written)
    const drums = backing()
    return {
      title, key: sheet.key, tempo: written.tempo * speed, beatsPerBar, notes: sheet.notes, chords: sheet.chords, strummed: false, capo,
      drums: drums?.hits ?? [], end: Math.max(endOf(sheet.notes, sheet.chords), drums?.end ?? 0),
    }
  }
  if (kind === 'chords') {
    const strum = readStrum(listening.rough, edits)
    if (!strum) return null
    const chords = transposeChords(edits.chords ? placeChords(edits.chords, strum) : strum.chords, transpose)
    const drums = backing()
    return {
      title, key: transposeKey(edits.key ?? strum.keys[0].key, transpose), tempo: strum.tempo * speed, beatsPerBar, notes: [], chords, strummed: true,
      capo, drums: drums?.hits ?? [], end: Math.max(strum.end, endOf([], chords), drums?.end ?? 0),
    }
  }
  const beat = readBeat(listening.hits, edits)
  if (!beat) return null
  return { title, key: null, tempo: beat.tempo * speed, beatsPerBar, notes: [], chords: [], strummed: false, capo: 0, drums: beat.hits, end: beat.end }
}

/** Divisions of a quarter note: the page goes in sixteenths. */
const DIVISIONS = 4
const TYPE: Record<number, [string, boolean]> = {
  16: ['whole', false], 12: ['half', true], 8: ['half', false], 6: ['quarter', true], 4: ['quarter', false], 3: ['eighth', true], 2: ['eighth', false], 1: ['16th', false],
}
const KIND: Record<Quality, [string, string]> = {
  major: ['major', ''], minor: ['minor', 'm'], dim: ['diminished', 'dim'], '7': ['dominant', '7'], maj7: ['major-seventh', 'maj7'],
  m7: ['minor-seventh', 'm7'], m7b5: ['half-diminished', 'm7b5'],
}
/** Sixth string first, as shapes have them. */
const STRINGS = [...OPEN_STRINGS].reverse()
const TUNING = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']
/** General MIDI, counted from one as MusicXML counts them. */
const STEEL_GUITAR = 26
/** Where each drum goes on the staff, which General MIDI note it is, counted from one, and its name. */
const DRUM: Record<DrumHit['drum'], { step: string; octave: number; midi: number; name: string; head?: string }> = {
  hat: { step: 'G', octave: 5, midi: 43, name: 'Closed Hi-Hat', head: 'x' },
  snare: { step: 'C', octave: 5, midi: 39, name: 'Acoustic Snare' },
  kick: { step: 'F', octave: 4, midi: 37, name: 'Bass Drum 1' },
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const C_MAJOR: Key = { tonic: 0, mode: 'major' }

/** One pitch of something sounded, and where it is played on the neck, if it can be. */
interface Tone { pitch: number; string?: number; fret?: number }
/** A stretch, in sixteenths, with what sounds in it, or nothing. */
interface Span { from: number; to: number; tones: Tone[] | null }
/** One thing as it is written: a note, a chord or a rest, of a length that can be written as one. */
interface Bit { at: number; length: number; tones: Tone[] | null; tieStart: boolean; tieStop: boolean }

/**
 * The bits of one voice, bar by bar. Spans are cut at bar lines and at `cuts`, as a chord can only be named over the start of
 * something, and then into lengths that keep the beats of the bar in view. A `held` span is tied across; otherwise only its
 * first bit sounds, and the rest of it is rests, as drums are written.
 */
function lay(spans: Span[], cuts: Set<number>, bar: number, bars: number, held: boolean): Bit[][] {
  const out: Bit[][] = Array.from({ length: bars }, () => [])
  const put = (from: number, to: number, tones: Tone[] | null) => {
    const bits: Bit[] = []
    for (let at = from; at < to; ) {
      const b = Math.floor(at / bar)
      let stop = at + 1
      while (stop < to && stop < (b + 1) * bar && !cuts.has(stop)) stop++
      for (const length of splitLength(at - b * bar, stop - b * bar, tones === null)) {
        bits.push({ at, length, tones, tieStart: false, tieStop: false })
        at += length
      }
    }
    bits.forEach((bit, i) => {
      if (!bit.tones) return
      if (!held && i > 0) bit.tones = null
      else if (held) Object.assign(bit, { tieStop: i > 0, tieStart: i < bits.length - 1 })
    })
    for (const bit of bits) out[Math.floor(bit.at / bar)].push(bit)
  }
  let at = 0
  for (const s of spans) {
    const from = Math.max(at, s.from)
    const to = Math.min(s.to, bar * bars)
    if (to <= from) continue
    put(at, from, null)
    put(from, to, s.tones)
    at = to
  }
  put(at, bar * bars, null)
  return out
}

function pitchXml(pitch: number, key: Key): string {
  const { letter, alter } = spell(pitch, key)
  const octave = Math.floor((pitch - alter) / 12) - 1
  return `<pitch><step>${letter}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`
}

function lengthXml(bit: Bit, bar: number): string {
  if (!bit.tones && bit.length === bar && bit.at % bar === 0) return `<duration>${bit.length}</duration>`
  const [type, dot] = TYPE[bit.length]
  return `<duration>${bit.length}</duration>%TIE%<voice>%VOICE%</voice><type>${type}</type>${dot ? '<dot/>' : ''}`
}

/** A bit on the guitar's staves: `staff` 1 is notation, 2 is tab. */
function guitarBit(bit: Bit, bar: number, key: Key, staff: 1 | 2): string {
  const voice = staff === 1 ? '1' : '5'
  const fill = (s: string, tie: string) => s.replace('%TIE%', tie).replace('%VOICE%', voice)
  const tones = staff === 2 ? bit.tones?.filter((t) => t.string !== undefined) : bit.tones
  if (!tones?.length) {
    const whole = bit.length === bar && bit.at % bar === 0
    return `<note><rest${whole ? ' measure="yes"' : ''}/>${fill(lengthXml({ ...bit, tones: null }, bar), '')}${whole ? `<voice>${voice}</voice>` : ''}<staff>${staff}</staff></note>`
  }
  const ties = (bit.tieStop ? '<tie type="stop"/>' : '') + (bit.tieStart ? '<tie type="start"/>' : '')
  const tied = (bit.tieStop ? '<tied type="stop"/>' : '') + (bit.tieStart ? '<tied type="start"/>' : '')
  return tones.map((t, i) => {
    const technical = staff === 2 ? `<technical><string>${t.string}</string><fret>${t.fret}</fret></technical>` : ''
    const notations = tied || technical ? `<notations>${tied}${technical}</notations>` : ''
    return `<note>${i ? '<chord/>' : ''}${pitchXml(t.pitch, key)}${fill(lengthXml(bit, bar), ties)}<staff>${staff}</staff>${notations}</note>`
  }).join('')
}

/** A chord's name, as it sounds, and the shape that is shown for it, drawn as the hands see it above the capo. */
function harmonyXml(chord: WrittenChord, key: Key, capo: number): string {
  const { letter, alter } = spell(chord.root, key)
  const [kind, text] = KIND[chord.quality]
  const { frets, barre } = shapeFor(chord, capo)
  const pressed = frets.filter((f): f is number => !!f)
  const low = Math.min(...pressed)
  const high = Math.max(...pressed)
  const first = high > 4 ? low : 1
  const barreStrings = barre === null ? [] : frets.flatMap((f, i) => (f === barre ? [6 - i] : []))
  const notes = frets.flatMap((f, i) => {
    if (f === null) return []
    const string = 6 - i
    const mark = barreStrings.length > 1 && f === barre ? (string === barreStrings[0] ? 'start' : string === barreStrings.at(-1) ? 'stop' : null) : null
    return [`<frame-note><string>${string}</string><fret>${f}</fret>${mark ? `<barre type="${mark}"/>` : ''}</frame-note>`]
  })
  return `<harmony print-frame="yes"><root><root-step>${letter}</root-step>${alter ? `<root-alter>${alter}</root-alter>` : ''}</root>` +
    `<kind text="${text}">${kind}</kind><frame><frame-strings>6</frame-strings><frame-frets>${Math.max(4, high - first + 1)}</frame-frets>` +
    `${first > 1 ? `<first-fret>${first}</first-fret>` : ''}${notes.join('')}</frame><staff>1</staff></harmony>`
}

function drumBit(bit: Bit, bar: number, hits: DrumHit[]): string {
  const fill = (s: string, tie: string) => s.replace('%TIE%', tie).replace('%VOICE%', '1')
  if (!bit.tones) {
    const whole = bit.length === bar && bit.at % bar === 0
    return `<note><rest${whole ? ' measure="yes"' : ''}/>${fill(lengthXml(bit, bar), '')}${whole ? '<voice>1</voice>' : ''}</note>`
  }
  return bit.tones.map((t, i) => {
    const hit = hits[t.pitch]
    const d = DRUM[hit.drum]
    // How hard, as the MIDI file has it, against the forte of 90 that MusicXML counts from.
    const loud = Math.round(((30 + 97 * hit.level) / 90) * 100)
    const length = fill(lengthXml(bit, bar), '').replace(/<voice>/, `<instrument id="D-${hit.drum}"/><voice>`)
    return `<note dynamics="${loud}">${i ? '<chord/>' : ''}<unpitched><display-step>${d.step}</display-step><display-octave>${d.octave}</display-octave></unpitched>` +
      `${length}<stem>up</stem>${d.head ? `<notehead>${d.head}</notehead>` : ''}</note>`
  }).join('')
}

/** The whole score as a MusicXML 4.0 document. */
export function musicXml(score: Score): string {
  const bar = score.beatsPerBar * 4
  const sixteenths = (tick: number) => Math.round(tick / SIXTEENTH)
  const lastHit = Math.max(-1, ...score.drums.map((h) => sixteenths(h.tick)))
  const bars = Math.max(1, Math.ceil(Math.max(sixteenths(score.end), lastHit + 1) / bar))
  const key = score.key ?? C_MAJOR
  const tempo = Math.round(score.tempo)

  // A chord still sounding when the page begins is named on its first beat.
  const chords = score.chords.filter((c, i) => c.tick >= 0 || (score.chords[i + 1]?.tick ?? Infinity) > 0)
    .map((c) => ({ ...c, at: Math.max(0, sixteenths(c.tick)) }))
  const named = new Map(chords.map((c) => [c.at, c]))

  const guitar = score.notes.length > 0 || chords.length > 0
  let spans: Span[] = []
  if (score.notes.length) {
    const fingering = fingerTune(score.notes.map((n) => n.pitch), score.capo)
    spans = score.notes.map((n, i) => ({
      from: sixteenths(n.tick), to: sixteenths(n.tick + n.length),
      tones: [{ pitch: n.pitch, ...(fingering[i] && { string: fingering[i]!.string, fret: fingering[i]!.fret }) }],
    }))
  } else if (score.strummed) {
    spans = chords.map((c, i) => ({
      from: c.at, to: chords[i + 1]?.at ?? bars * bar,
      tones: shapeFor(c, score.capo).frets.flatMap((f, s) => (f === null ? [] : [{ pitch: STRINGS[s] + score.capo + f, string: 6 - s, fret: f }])),
    }))
  }
  const guitarBars = guitar ? lay(spans, new Set(named.keys()), bar, bars, true) : []

  // Hits that fall together are one chord, from the top of the staff down.
  const order = ['hat', 'snare', 'kick']
  const hits = score.drums.filter((h) => h.tick >= 0).sort((a, b) => a.tick - b.tick || order.indexOf(a.drum) - order.indexOf(b.drum))
  const together = new Map<number, number[]>()
  hits.forEach((h, i) => {
    const at = sixteenths(h.tick)
    const same = together.get(at) ?? []
    if (!same.some((j) => hits[j].drum === h.drum)) same.push(i)
    together.set(at, same)
  })
  const starts = [...together.keys()].sort((a, b) => a - b)
  const drumSpans = starts.map((at, i) => ({ from: at, to: Math.min(starts[i + 1] ?? bars * bar, (Math.floor(at / bar) + 1) * bar), tones: together.get(at)!.map((j) => ({ pitch: j })) }))
  const drumBars = hits.length ? lay(drumSpans, new Set(), bar, bars, false) : []

  const time = `<time><beats>${score.beatsPerBar}</beats><beat-type>4</beat-type></time>`
  const metronome = `<direction placement="above"><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${tempo}</per-minute></metronome></direction-type>%STAFF%<sound tempo="${tempo}"/></direction>`
  const end = (b: number) => (b === bars - 1 ? '<barline location="right"><bar-style>light-heavy</bar-style></barline>' : '')

  const parts: { id: string; head: string; body: string }[] = []
  if (guitar) {
    const tuning = TUNING.map((p, i) => `<staff-tuning line="${i + 1}"><tuning-step>${p[0]}</tuning-step><tuning-octave>${p[1]}</tuning-octave></staff-tuning>`).join('')
    const attributes = `<attributes><divisions>${DIVISIONS}</divisions><key><fifths>${signatureOf(key)}</fifths><mode>${key.mode}</mode></key>${time}<staves>2</staves>` +
      '<clef number="1"><sign>G</sign><line>2</line><clef-octave-change>-1</clef-octave-change></clef><clef number="2"><sign>TAB</sign><line>5</line></clef>' +
      `<staff-details number="2"><staff-lines>6</staff-lines>${tuning}${score.capo ? `<capo>${score.capo}</capo>` : ''}</staff-details></attributes>`
    const capo = score.capo ? `<direction placement="above"><direction-type><words>Capo ${score.capo}</words></direction-type><staff>1</staff></direction>` : ''
    const measures = guitarBars.map((bits, b) => {
      const top = bits.map((bit) => (named.has(bit.at) ? harmonyXml(named.get(bit.at)!, key, score.capo) : '') + guitarBit(bit, bar, key, 1)).join('')
      const tab = bits.map((bit) => guitarBit(bit, bar, key, 2)).join('')
      const first = b === 0 ? attributes + metronome.replace('%STAFF%', '<staff>1</staff>') + capo : ''
      return `<measure number="${b + 1}">${first}${top}<backup><duration>${bar}</duration></backup>${tab}${end(b)}</measure>`
    })
    parts.push({
      id: 'P1',
      head: `<score-part id="P1"><part-name>Guitar</part-name><score-instrument id="P1-I1"><instrument-name>Steel Guitar</instrument-name></score-instrument>` +
        `<midi-instrument id="P1-I1"><midi-channel>1</midi-channel><midi-program>${STEEL_GUITAR}</midi-program></midi-instrument></score-part>`,
      body: measures.join('\n'),
    })
  }
  if (hits.length) {
    const id = `P${parts.length + 1}`
    const used = Object.keys(DRUM).filter((d) => hits.some((h) => h.drum === d)) as DrumHit['drum'][]
    const attributes = `<attributes><divisions>${DIVISIONS}</divisions>${time}<clef><sign>percussion</sign></clef></attributes>`
    const measures = drumBars.map((bits, b) => {
      const first = b === 0 ? attributes + (guitar ? '' : metronome.replace('%STAFF%', '')) : ''
      return `<measure number="${b + 1}">${first}${bits.map((bit) => drumBit(bit, bar, hits)).join('')}${end(b)}</measure>`
    })
    parts.push({
      id,
      head: `<score-part id="${id}"><part-name>Drums</part-name>${used.map((d) => `<score-instrument id="D-${d}"><instrument-name>${DRUM[d].name}</instrument-name></score-instrument>`).join('')}` +
        `${used.map((d) => `<midi-instrument id="D-${d}"><midi-channel>10</midi-channel><midi-unpitched>${DRUM[d].midi}</midi-unpitched></midi-instrument>`).join('')}</score-part>`,
      body: measures.join('\n'),
    })
  }
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
    `<work><work-title>${esc(score.title)}</work-title></work>`,
    '<identification><encoding><software>My Song Book</software></encoding></identification>',
    `<part-list>${parts.map((p) => p.head).join('')}</part-list>`,
    ...parts.map((p) => `<part id="${p.id}">\n${p.body}\n</part>`),
    '</score-partwise>',
    '',
  ].join('\n')
}
