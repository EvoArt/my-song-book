<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { renderKit, strokesHeard } from '../core/dsp/kit'
  import { renderLine } from '../core/dsp/synth'
  import { activeVersion, copyVersion, PPQ, removeVersion, shiftOf, type Drum, type DrumHit, type Edits, type Id, type Scrap, type Tune, type Version, type WrittenChord } from '../core/model'
  import { likely, readStrum } from '../core/music/chart'
  import { accompany, chartLines, chordName, endOf, type Chord } from '../core/music/chords'
  import * as fix from '../core/music/correct'
  import { DRUM_NAMES, DRUMS, readBeat, rename, soundsFor } from '../core/music/drums'
  import { styleIn, styleName, styleSays, stylesFor } from '../core/music/groove'
  import { heardAt, momentAt, pull, type Warp } from '../core/music/grid'
  import { placeChords, transposeChords } from '../core/music/harmony'
  import { keyName, noteName, transposeKey } from '../core/music/key'
  import { tickAt, timeAt } from '../core/music/rhythm'
  import { toAlphaTex } from '../core/music/score'
  import { distinct, easiestCapo, handsKey, HIGHEST_CAPO, shapeOf } from '../core/music/shapes'
  import { backingOf, sheetFor, strokesOf, strokesUnder, write, type Listening, type Sheet as Page } from '../core/transcribe'
  import { traitsOf } from '../core/trial'
  import { beatLines, oneAt, placeAt } from '../core/picture'
  import { kitUnder, listenTo, peaksOfRecording, soundOf, soundOfVersion, UNDER_GAIN } from '../platform/listener'
  import { play, stop, type Layer, type Playing } from '../platform/player'
  import ChordPanel from './ChordPanel.svelte'
  import ChordStrip from './ChordStrip.svelte'
  import Drums from './Drums.svelte'
  import NoteTools from './NoteTools.svelte'
  import Shapes from './Shapes.svelte'
  import TakePicture from './TakePicture.svelte'
  import SideBySide from './SideBySide.svelte'
  import TapeDeck from './TapeDeck.svelte'
  import { attend } from './recall.svelte'
  import { attempt, book, save, title } from './store.svelte'

  /** `linked`: the name is shown, and leads to the scrap's own page. `moves`: buttons that move it among others, beside the name. */
  let { scrap, linked = false, moves }: { scrap: Scrap; linked?: boolean; moves?: Snippet } = $props()

  type Source = 'take' | 'tune' | 'both' | 'chords' | 'drums'

  const version = $derived(activeVersion(scrap))
  const recordingId = $derived(version.recordingId)
  const versionId = $derived(version.id)
  let listening = $state.raw<Listening | null>(null)
  let tries = $state(0)
  let problem = $state('')
  /** A phone starts with just the playback; the music and the corrections are there when asked for. */
  const roomy = matchMedia('(min-width: 800px)').matches
  let showSheet = $state(roomy)
  let editing = $state(roomy)
  let playing = $state<Source | null>(null)
  /** The version being played, which may be the one beside the one in use. */
  let side = $state<Id | null>(null)
  /** Whether two versions are shown side by side, and which is wanted beside the one in use. */
  let comparing = $state(false)
  let wanted = $state<Id | null>(null)
  /** Where the thing playing has got to. */
  let heard: Playing | null = null
  let tick = $state<number | null>(null)
  /** The same as a moment of the recording, for the picture of it, and where that was last tapped. */
  let cursor = $state<number | null>(null)
  let marked = $state<number | null>(null)
  /** Which note is being corrected. */
  let chosen = $state<number | null>(null)
  /** Earlier settings of this version, for undo. Lasts until another version is opened. */
  let history = $state.raw<Edits[]>([])
  let showChords = $state(false)
  let showBacking = $state(false)
  /** A suggestion being heard and shown, but not chosen. */
  let trying = $state.raw<{ name: string; chords: WrittenChord[] } | null>(null)

  $effect(() => {
    void versionId
    chosen = null
    marked = null
    history = []
    trying = null
  })

  $effect(() => {
    const id = recordingId
    void tries
    let stale = false
    listening = null
    problem = ''
    listenTo(id).then(
      (l) => {
        if (!stale) listening = l
      },
      (e: Error) => {
        if (!stale) problem = e.message
      },
    )
    return () => {
      stale = true
    }
  })

  // If a take could not be read because it was still on its way from another device, it may be here now.
  $effect(() => {
    void book.arrivals
    untrack(() => {
      if (problem) tries++
    })
  })

  // Each version has its own, as two takes of one idea may be in different keys.
  const transpose = $derived(version.edits.transpose ?? 0)
  /** The recording, and everything played with it, goes at this speed. */
  const speed = $derived(version.edits.speed ?? 1)
  const beatsPerBar = $derived(version.edits.beatsPerBar ?? 4)
  const capo = $derived(version.edits.capo ?? 0)
  const written = $derived(scrap.kind === 'tune' ? listening && write(listening, version.edits) : null)
  const strum = $derived(scrap.kind === 'chords' ? listening && readStrum(listening.rough, version.edits) : null)
  /** What both have: where the beats are, how fast, and the likeliest keys. */
  const reading = $derived(written ?? strum)
  const drums = $derived(scrap.kind === 'beat' ? listening && readBeat(listening.hits, version.edits) : null)
  /** And what a beat has too. */
  const timing = $derived(reading ?? drums)
  /** Drums made up to go with a tune or a strum, if any were asked for. */
  const backing = $derived(scrap.kind !== 'beat' && listening ? backingOf(scrap.kind, version.edits, listening) : null)
  /** The style they are in, as played: one for four in a bar is not played in three. */
  const style = $derived(version.edits.backing ? styleIn(version.edits.backing.style, beatsPerBar) : null)
  /** How far the recording is pulled to a steady beat, and where each beat is heard then. */
  const grid = $derived(version.edits.grid ?? 0)
  const beats = $derived(timing ? pull(timing.beats, timing.tempo, grid).beats : [])
  /** How far a voice is pulled into tune, and how closely it is held there. */
  const inTune = $derived(version.edits.inTune ?? 0)
  const GRIPS = { gentle: 'Gently', quick: 'Quickly', hard: 'Hard' } as const
  const HELD = { gentle: 'Slides and vibrato are left as you sang them', quick: 'Slow drifts go, and some of the vibrato', hard: 'Every wobble is ironed out, like a machine' }
  const beatless = $derived(!!grid && !!listening && traitsOf(scrap.kind, version.edits, listening).tempo === null)
  /** Chords tied to the beat map they are written on now, so that a new reading can find their places again. */
  const chart = (chords: WrittenChord[], on: Pick<Tune, 'beats' | 'tempo'>) => ({ chords, beats: on.beats, tempo: on.tempo })
  /** The chords the user chose, as sung, or for a strum the ones that were heard in it. */
  const chords = $derived(reading && version.edits.chords ? placeChords(version.edits.chords, reading) : (strum?.chords ?? []))
  /** The key as sung or played. */
  const songKey = $derived(version.edits.key ?? reading?.keys[0].key)
  const sheet = $derived<Page | null>(
    written ? sheetFor(trying ? { ...version.edits, chords: chart(trying.chords, written) } : version.edits, written)
    : strum && songKey ? { notes: [], chords: transposeChords(chords, transpose), key: transposeKey(songKey, transpose), moved: transpose }
    : null,
  )
  const tempo = $derived(timing?.tempo ?? 100)
  /** Where the music is over. */
  const end = $derived(Math.max(strum?.end ?? 0, endOf(written?.notes ?? [], sheet?.chords)))
  const tex = $derived(
    written && sheet && toAlphaTex(sheet.notes, { title: title(scrap), key: sheet.key, tempo: tempo * speed, beatsPerBar, chords: sheet.chords, capo }),
  )
  /** Each place for a capo, and what the hands would be playing there. */
  const capos = $derived.by(() => {
    if (!sheet) return []
    const { key, chords } = sheet
    const best = chords.length ? easiestCapo(chords) : -1
    return Array.from({ length: HIGHEST_CAPO + 1 }, (_, fret) => {
      const hands = handsKey(key, fret)
      const all = distinct(chords).map((c) => chordName(shapeOf(c, fret), hands))
      const what = all.length ? all.slice(0, 6).join(' ') + (all.length > 6 ? ' …' : '') : fret ? `as if in ${keyName(hands)}` : ''
      return `${fret || 'None'}${what && `: ${what}`}${fret === best ? ' (easiest)' : ''}`
    })
  })
  /** The likeliest few, always including the one in use. */
  const keys = $derived.by(() => {
    if (!reading || !sheet) return []
    const list = reading.keys.slice(0, 5).map((k) => transposeKey(k.key, transpose))
    return list.some((k) => keyName(k) === keyName(sheet.key)) ? list : [sheet.key, ...list]
  })
  const octaves = $derived(sheet ? (sheet.moved - transpose) / 12 : 0)

  /** How long the recording is, in seconds. */
  const seconds = $derived.by(() => {
    const info = book.recordings[recordingId]
    return info ? info.length / info.sampleRate : 0
  })
  /** What is drawn over the picture of the take, all of it at moments of the recording as it was made. */
  const picture = $derived.by(() => {
    if (!listening || !seconds) return null
    const { edits } = version
    return {
      lines: timing ? beatLines(timing.beats, timing.tempo, beatsPerBar, 0, seconds) : [],
      starts: scrap.kind === 'tune' ? listening.heard.map((n) => n.start) : scrap.kind === 'beat' ? listening.hits.map((h) => h.time) : listening.rough.attacks,
      strokes: (scrap.kind === 'beat' ? strokesOf('beat', { ...edits, asDrums: true }, listening) : strokesUnder(scrap.kind, edits, listening)) ?? [],
      chords: timing && sheet ? sheet.chords.map((c) => ({ at: timeAt(timing.beats, timing.tempo, c.tick), name: chordName(c, sheet.key) })) : [],
    }
  })
  /** Where the one would be put: where it plays, or else where it was tapped. */
  const here = $derived(cursor ?? marked)
  const isOne = $derived(here !== null && !!timing && placeAt(timing, beatsPerBar, here) === 0)

  /** Plays from a moment of the recording, as what is playing already if that has the recording in it. */
  function pickAt(moment: number) {
    marked = moment
    const what: Source = playing && playing !== 'tune' ? playing : backing?.hits.length ? 'drums' : drums?.hits.length ? 'both' : 'take'
    void start(what, moment)
  }

  /** Moves the bar line as little as it can be so that the beat nearest `here` is the first of a bar. It goes on playing. */
  function oneHere() {
    if (here === null || !listening || !timing) return
    const ways = Array.from({ length: beatsPerBar - 1 }, (_, i) => [i + 1, -(i + 1)]).flat()
    if (corrected) {
      const by = oneAt(ways, (k) => fix.shiftBar(corrected, k, beatsPerBar), beatsPerBar, here)
      if (by) void shift({ tune: fix.shiftBar(corrected, by, beatsPerBar) })
      return
    }
    const l = listening
    const read = (e: Edits) => (scrap.kind === 'tune' ? write(l, e) : scrap.kind === 'chords' ? readStrum(l.rough, e) : readBeat(l.hits, e))
    const was = version.edits.barShift ?? 0
    const way = oneAt(ways.map((k) => ({ ...version.edits, barShift: was + k })), read, beatsPerBar, here)
    if (way) void shift({ barShift: way.barShift })
  }

  const change = (work: () => void) =>
    attempt(async () => {
      stop()
      trying = null
      work()
      await save(scrap)
    })
  const edit = (edits: Partial<Edits>) =>
    change(() => {
      history = [...history, $state.snapshot(version.edits) as Edits]
      version.edits = { ...version.edits, ...edits }
    })

  function undo() {
    const last = history.at(-1)
    if (!last) return
    void change(() => {
      version.edits = last
      history = history.slice(0, -1)
    })
  }

  /** The others made from the same recording, so that a moment in one is the same moment in each. */
  const others = $derived(scrap.versions.filter((v) => v.recordingId === recordingId && v.id !== versionId))
  const against = $derived(others.find((v) => v.id === wanted) ?? others.at(-1))

  /** Where what is playing has got to, as a moment of the recording, or of the page. */
  const nowAt = () => (playing ? { what: playing, at: momentAt(moved, ((heard?.position() ?? 0) - before) * pace) } : null)
  /** What lets a version be told from another: its recording, or its drums if those are what is heard elsewhere. */
  const soundOfSide = (v: Version): Source => (scrap.kind === 'beat' && v.edits.asDrums ? 'tune' : 'take')
  const sideways = (what: Source | null) => what === 'take' || (what === 'tune' && scrap.kind === 'beat')

  /** Plays one of two versions, from where the other has got to if that is playing. */
  async function hearSide(v: Version) {
    const was = resuming ?? nowAt()
    if (!was || !sideways(was.what)) return start(soundOfSide(v), undefined, v)
    if (side === v.id) {
      // Also if it is still getting ready.
      resuming = null
      shifts++
      starts++
      preparing = false
      return stop()
    }
    resuming = was
    const mine = ++shifts
    await start(soundOfSide(v), was.at, v)
    if (mine === shifts) resuming = null
  }
  /** The other one is the one to go on with, and this one is beside it then. */
  function useOther() {
    if (!against) return
    const [from, to] = [versionId, against.id]
    void change(() => {
      scrap.activeVersionId = to
      wanted = from
    })
  }

  /** Changes key, speed or timing without stopping: what was playing goes on from the same place, shifted. */
  async function shift(edits: Partial<Edits>) {
    // As a moment of the recording, or of the page, so the same place is found again. A quick second tap finds the first
    // still starting up again, and goes on from where that one would have.
    const was = resuming ?? nowAt()
    resuming = was
    const mine = ++shifts
    await edit(edits)
    if (mine !== shifts) return
    if (was) await start(was.what, was.at)
    if (mine === shifts) resuming = null
  }
  let resuming: { what: Source; at: number } | null = null
  let shifts = 0
  /** How the sounds of what is playing are moved. */
  let moved: Warp = []
  /** And how fast it goes. */
  let pace = 1
  /** How long it plays before the recording would begin, as drums put in by hand may. */
  let before = 0
  const speeds = [0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25, 1.33, 1.5, 1.75, 2]
  function faster(by: 1 | -1) {
    const i = speeds.findIndex((s) => s >= speed - 1e-9)
    const next = speeds[Math.max(0, Math.min(speeds.length - 1, by > 0 ? (speeds[i] > speed + 1e-9 ? i : i + 1) : i - 1))]
    if (next !== speed) void shift({ speed: next === 1 ? undefined : next })
  }

  const tuneBy = (by: number) => shift({ inTune: Math.min(1, Math.max(0, inTune + by)) || undefined })
  const pullBy = (by: number) => shift({ grid: Math.min(1, Math.max(0, grid + by)) || undefined })

  const tune = $derived<Tune | null>(written && { notes: written.notes, beats: written.beats, tempo: written.tempo })
  const note = $derived(chosen === null ? null : (sheet?.notes[chosen] ?? null))
  /** A strum may have one too, from when it was called a tune, but has no use for it. */
  const corrected = $derived(scrap.kind === 'tune' ? version.edits.tune : undefined)
  const slower = $derived(corrected ? fix.scaleTempo(corrected, 0.5) : null)

  /** Takes a corrected tune as the one to use from now on, and lets the chosen note be heard. */
  async function correct(next: Tune | null, select = chosen) {
    if (!next) return
    // The chords stay where they are on the page while a note is moved under them.
    await edit({ tune: next, ...(chords.length && { chords: chart(chords, next) }) })
    choose(next.notes.length ? select : null)
  }

  function choose(i: number | null) {
    chosen = i
    const n = i === null ? null : sheet?.notes[i]
    if (n) void attempt(async () => void (await play([{ samples: renderLine([{ start: 0, end: 0.4, midi: n.pitch }], 44100), sampleRate: 44100 }], () => {})))
  }

  function pick(at: number | null) {
    const i = at === null ? -1 : (sheet?.notes.findIndex((n) => at >= n.tick && at < n.tick + n.length) ?? -1)
    choose(i < 0 ? null : i)
  }

  /** One strum of a chord, given as it sounds. */
  const strumOne = (chord: Chord) =>
    void attempt(async () => {
      const notes = accompany([{ tick: 0, root: chord.root, quality: chord.quality }], 2 * PPQ, 4, (t) => (0.75 * t) / PPQ, capo)
      await play([{ samples: renderLine(notes, 44100), sampleRate: 44100, gain: 0.7 }], () => {})
    })

  function hear(name: string, chords: WrittenChord[]) {
    const again = playing === 'tune' && trying?.name === name
    stop()
    trying = { name, chords }
    if (!again) void start('tune')
  }
  // A strum with every chord left out has none. Without a chart of its own it would have the ones that were heard.
  const useChords = (next: WrittenChord[]) => reading && edit({ chords: next.length || strum ? chart(next, reading) : undefined })

  /** Drums as changed by hand. A change is heard at once if they are playing. */
  const useDrums = (hits: DrumHit[]) => drums && shift({ drums: { hits, beats: drums.beats, tempo: drums.tempo } })
  const useSounds = (sounds: (Drum | null)[]) => listening && shift(rename(listening.hits, $state.snapshot(version.edits) as Edits, sounds))
  /** Drums made up for a tune or strum, changed by hand. */
  const useBacking = (hits: DrumHit[]) => backing && style && shift({ backing: { style, drums: { hits, beats: backing.beats, tempo: backing.tempo } } })
  /** Drums in another style, heard at once with the recording, or none. Anything changed by hand in the old ones goes. */
  async function chooseStyle(next: string | null) {
    const going = playing
    await shift({ backing: next ? { style: next } : undefined })
    if (next && !going) await start('drums')
  }
  const strokeOne = (drum: Drum) => {
    if (!playing) void attempt(async () => void (await play([{ samples: renderKit([{ at: 0, drum, level: 0.8 }], 44100), sampleRate: 44100 }], () => {})))
  }
  /** The hit of the recording that is most like the others of its kind. */
  const hearKind = (i: number) => attempt(async () => {
    const hits = listening!.hits
    const { time } = hits[drums!.kinds[i].typical]
    const { samples, sampleRate } = await soundOf(recordingId, null)
    const until = Math.min(time + 0.4, (hits.find((h) => h.time > time)?.time ?? Infinity) - 0.01)
    await play([{ samples: samples.slice(Math.max(0, Math.round((time - 0.01) * sampleRate)), Math.round(until * sampleRate)), sampleRate }], () => {})
  })

  // Once a tune has been corrected these work on the corrected notes rather than asking for a new reading.
  // The chords keep their old beat map, and so move with the music.
  const reread = (next: Tune | null) => next && edit({ tune: next })
  function changeTempo(by: 2 | 0.5) {
    if (corrected) void reread(fix.scaleTempo(corrected, by))
    else void edit({ tempo: tempo * by })
  }
  function moveBarLine(by: number) {
    if (corrected) void reread(fix.shiftBar(corrected, by, beatsPerBar))
    else void edit({ barShift: (version.edits.barShift ?? 0) + by })
  }

  function onkey(e: KeyboardEvent) {
    if (!tune?.notes.length) return
    const last = tune.notes.length - 1
    const i = chosen
    const keys: Record<string, () => unknown> = {
      ArrowLeft: () => choose(i === null ? last : Math.max(0, i - 1)),
      ArrowRight: () => choose(i === null ? 0 : Math.min(last, i + 1)),
      ArrowUp: () => i !== null && correct(fix.movePitch(tune, i, 1)),
      ArrowDown: () => i !== null && correct(fix.movePitch(tune, i, -1)),
      Delete: () => i !== null && correct(fix.removeNote(tune, i), Math.max(0, i - 1)),
      Escape: () => choose(null),
    }
    keys.Backspace = keys.Delete
    const action = (e.ctrlKey || e.metaKey) && e.key === 'z' ? undo : e.ctrlKey || e.metaKey || e.altKey ? null : keys[e.key]
    if (!action) return
    e.preventDefault()
    void action()
  }
  const duplicate = () => change(() => copyVersion(scrap, $state.snapshot(version) as Version))

  function chooseKey(name: string) {
    const key = keys.find((k) => keyName(k) === name)
    // Stored as sung, so that transposing afterwards still starts from the right place.
    if (key) void edit({ key: transposeKey(key, -transpose) })
  }

  let starts = 0
  /** Getting a recording ready to play, which takes a moment when a long one is pulled into tune. */
  let preparing = $state(false)
  /** Which start `playing` is about. An earlier one may only now be ending, stopped by the one that took its place. */
  let sounding = 0
  /**
   * `resume` is a moment of the recording, or of the page as written, to play again from after a change. It may be the very
   * beginning. Without it, what is playing already is stopped. `of` is the version whose recording is heard. The page, and what
   * is played from it, are always those of the one in use.
   */
  const start = (what: Source, resume?: number, of = version) =>
    attempt(async () => {
      const again = playing === what && resume === undefined
      stop()
      if (again) return
      const mine = ++starts
      const layers: Layer[] = []
      let place: (seconds: number) => number | null = () => null
      let warp: Warp = []
      const { rate } = shiftOf(of.edits)
      let early = 0
      let begin: number | null = null
      // At once, or a button pressed quickly again would not know what it is about.
      side = of.id

      if (what !== 'tune') {
        preparing = true
        const sound = await soundOfVersion(scrap.kind, of).finally(() => mine === starts && (preparing = false))
        warp = sound.warp
        layers.push({ ...sound, gain: what === 'both' || what === 'drums' ? 0.8 : 1, shift: shiftOf(of.edits), voice: scrap.kind === 'tune' })
        // By the moment of the recording, as another version of it may be moved in time otherwise than the page in use.
        if (timing && (written?.notes.length || strum || drums)) place = (s) => tickAt(timing.beats, tempo, momentAt(warp, s * rate))
      }
      const strokes = what !== 'take' && listening ? strokesOf(scrap.kind, { ...of.edits, asDrums: true }, listening) : null
      if (strokes) {
        warp = traitsOf(scrap.kind, of.edits, listening!).warp
        const kit = strokesHeard(strokes, warp, rate)
        if (what === 'tune') {
          // Alone they start with the first stroke, which may be before the recording does.
          early = kit.before
          begin = Math.max(0, kit.strokes[0].at - 0.05)
        }
        layers.push({ samples: renderKit(kit.strokes.map((s) => ({ ...s, at: s.at - kit.before + early })), 44100), sampleRate: 44100, gain: what === 'both' ? 0.6 : 1 })
        place = (s) => timing && tickAt(timing.beats, tempo, momentAt(warp, (s - early) * rate))
      }
      const under = what === 'drums' && listening ? strokesUnder(scrap.kind, of.edits, listening) : null
      if (under) layers.push({ samples: renderKit(kitUnder(under, warp, rate), 44100), sampleRate: 44100, gain: UNDER_GAIN })
      if (what === 'both' && written) {
        // To check the page against the voice: at the tuning and timing it was sung with, shifted as the voice is.
        const notes = written.notes.map((n) => ({
          start: timeAt(beats, written.tempo, n.tick) / speed,
          end: timeAt(beats, written.tempo, n.tick + n.length) / speed,
          midi: n.pitch + transpose + written.tuning / 100,
        }))
        layers.push({ samples: renderLine(notes, 44100), sampleRate: 44100, gain: 0.6 })
      }
      if (what === 'chords' && listening && sheet) {
        // Under the voice or the guitar: at the tuning and timing it has, shifted as it is.
        const tuning = strum ? listening.rough.tuning : listening.tuning
        const under = accompany(sheet.chords, end, beatsPerBar, (t) => timeAt(beats, tempo, t) / speed, capo)
          .map((n) => ({ ...n, midi: n.midi + tuning / 100 }))
        layers.push({ samples: renderLine(under, 44100), sampleRate: 44100, gain: 0.7 })
      }
      if (what === 'tune' && sheet) {
        const seconds = (ticks: number) => (ticks * 60) / (tempo * speed * PPQ)
        const first = Math.min(sheet.notes[0]?.tick ?? end, sheet.chords[0]?.tick ?? end)
        const notes = sheet.notes.map((n) => ({
          start: seconds(n.tick - first),
          end: seconds(n.tick - first + n.length),
          midi: n.pitch,
        }))
        layers.push({ samples: renderLine(notes, 44100), sampleRate: 44100 })
        const under = accompany(sheet.chords, end, beatsPerBar, (t) => seconds(t - first), capo)
        layers.push({ samples: renderLine(under, 44100), sampleRate: 44100, gain: 0.7 })
        place = (s) => first + (s * tempo * speed * PPQ) / 60
      }

      // Overtaken by a quicker tap while it was getting ready.
      if (mine !== starts) return
      sounding = mine
      playing = what
      moved = warp
      pace = rate
      before = early
      attend(scrap.id)
      const now = await play(
        layers,
        () => {
          if (mine !== sounding) return
          playing = null
          tick = null
          cursor = null
          heard = null
        },
        resume === undefined ? (begin ?? 0) : Math.max(0, heardAt(warp, resume) / rate + early),
      )
      if (mine !== sounding) return
      heard = now
      const follow = () => {
        if (playing !== what || heard !== now) return
        const position = now.position()
        const at = place(position)
        tick = at !== null && at >= 0 ? at : null
        // Only the written tune or chords play without the recording, from their first note.
        cursor = what === 'tune' && scrap.kind !== 'beat' ? (tick !== null && timing ? timeAt(timing.beats, timing.tempo, tick) : null) : momentAt(warp, (position - early) * rate)
        requestAnimationFrame(follow)
      }
      follow()
    })
</script>

{#snippet howRead(sheet: Page | null)}
  {#if editing}
    <div class="settings" aria-label="How it is read">
      {#if sheet}<div>
        <span>Key</span>
        <select aria-label="Key" value={keyName(sheet.key)} onchange={(e) => chooseKey(e.currentTarget.value)}>
          {#each keys as k (keyName(k))}<option>{keyName(k)}</option>{/each}
        </select>
      </div>{/if}
      {#if written}
        <div>
          <span>Octave</span>
          <button aria-label="Down an octave" onclick={() => edit({ octave: (version.edits.octave ?? 0) - 1 })}>−</button>
          <button aria-label="Up an octave" onclick={() => edit({ octave: (version.edits.octave ?? 0) + 1 })}>+</button>
        </div>
      {/if}
      {#if sheet}<div>
        <span>Capo</span>
        <select aria-label="Capo" value={capo} onchange={(e) => edit({ capo: Number(e.currentTarget.value) || undefined })}>
          {#each capos as says, fret (fret)}<option value={fret}>{says}</option>{/each}
        </select>
      </div>{/if}
      <div>
        <span>Beats in a bar</span>
        {#each [3, 4] as n (n)}
          <button aria-pressed={beatsPerBar === n} onclick={() => edit({ beatsPerBar: n === 4 ? undefined : n })}>{n}</button>
        {/each}
      </div>
      <div>
        <span>Heard at {Math.round(tempo)} bpm{speed !== 1 ? `, played at ${Math.round(tempo * speed)}` : ''}</span>
        <button onclick={() => changeTempo(0.5)} disabled={tempo < 60 || (!!corrected && !slower)}>Half</button>
        <button onclick={() => changeTempo(2)} disabled={tempo > 160}>Double</button>
      </div>
      {#if version.edits.pulse && !corrected}
        {@const { pulse } = version.edits}
        <div>
          <span>Played to a beat at {Math.round(pulse.tempo)}</span>
          <button aria-pressed={!pulse.off} title="Off: the beat is worked out from the sound alone" onclick={() => edit({ pulse: { beats: pulse.beats, tempo: pulse.tempo, beatsPerBar: pulse.beatsPerBar, ...(!pulse.off && { off: true }) }, tempo: undefined, barShift: undefined })}>Read it by that</button>
        </div>
      {/if}
      <div>
        <span>Bar line</span>
        <button aria-label="Start a beat earlier in the bar" onclick={() => moveBarLine(-1)}>←</button>
        <button aria-label="Start a beat later in the bar" onclick={() => moveBarLine(1)}>→</button>
      </div>
    </div>
  {/if}
{/snippet}

{#snippet drawn()}
  {#if editing && picture}
    {#key recordingId}
      <TakePicture
        load={() => peaksOfRecording(recordingId)} length={seconds} lines={picture.lines} heard={picture.starts}
        strokes={picture.strokes} chords={picture.chords} now={cursor} {marked} onpick={pickAt}
      >
        {#if timing}
          <button onclick={oneHere} disabled={here === null || isOne} title="Move the bar line so that the beat nearest where it plays, or where you tapped, is the first of a bar">
            {isOne ? 'That beat is the one' : 'The one is here'}
          </button>
        {/if}
      </TakePicture>
    {/key}
  {/if}
{/snippet}

{#snippet withDrums()}
  {#if backing?.hits.length}
    <button onclick={() => start('drums')} title="Your recording, with the drums made up for it">{playing === 'drums' ? 'Stop' : 'Play with drums'}</button>
  {/if}
{/snippet}

{#snippet madeUp()}
  {#if editing && showBacking}
    <section class="music" aria-label="Drums with it">
      <div class="row" role="group" aria-label="Drums to go with it">
        <span class="small muted">Drums</span>
        <button aria-pressed={!style} onclick={() => chooseStyle(null)}>None</button>
        {#each stylesFor(beatsPerBar) as s (s)}
          <button aria-pressed={style === s} title={styleSays(s)} onclick={() => chooseStyle(s)}>{styleName(s)}</button>
        {/each}
      </div>
      {#if style && backing}
        <p class="small muted">{styleSays(style)}. They keep to your beat as it speeds up or slows down, add a kick where you lean on a note, and fill in where you stop for breath. They play with it wherever it plays.</p>
        <Drums beat={backing} {beatsPerBar} {tick} onuse={useBacking} onstroke={strokeOne} />
        <div class="row">
          <p class="small muted grow tip">{version.edits.backing?.drums ? 'Changed by you.' : 'Made up for this take: change any box.'}</p>
          <button class="quiet" onclick={undo} disabled={!history.length}>Undo</button>
          {#if version.edits.backing?.drums}<button class="quiet" onclick={() => chooseStyle(style)}>Back to the pattern</button>{/if}
        </div>
      {:else if style}
        <p class="small warn">No beat was found in this take, so there is nothing for drums to follow.</p>
      {:else}
        <p class="small muted">Choose a style and drums are made up to follow this take.</p>
      {/if}
    </section>
  {/if}
{/snippet}

<section class="card" aria-label={title(scrap)}>
  <div class="row version-row">
    {#if linked}
      <h2 class="grow"><a href="#/scrap/{scrap.id}">{title(scrap)}</a></h2>
      {@render moves?.()}
    {:else}
      <span class="grow small muted">Version</span>
    {/if}
    <select
      aria-label="Version of {title(scrap)}"
      value={version.id}
      onchange={(e) => {
        const id = e.currentTarget.value
        void change(() => (scrap.activeVersionId = id))
      }}
    >
      {#each scrap.versions as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
    </select>
    {#if editing}
      <button onclick={duplicate} title="Another version of the same recording, to change separately">Duplicate</button>
      {#if against}<button aria-pressed={comparing} onclick={() => (comparing = !comparing)} title="Compare it with another version of the same recording">Side by side</button>{/if}
      {#if scrap.versions.length > 1}
        <button class="quiet" onclick={() => change(() => removeVersion(scrap, version.id))} title="Its recording stays among your ideas">Remove</button>
      {/if}
    {/if}
  </div>

  <div class="player" class:with-words={linked && scrap.words.trim()}>
    <TapeDeck label={(playing === 'take' && scrap.versions.find((v) => v.id === side)?.name) || version.name} active={playing !== null} compact>
      <button class="primary" onclick={() => start('take')}>{playing === 'take' ? 'Stop' : 'Play recording'}</button>
      {#if sheet?.notes.length}
        <button onclick={() => start('tune')}>{playing === 'tune' ? 'Stop' : 'Play written tune'}</button>
        {#if sheet.chords.length}
          <button onclick={() => start('chords')} title="Your recording, with the chords strummed under it">
            {playing === 'chords' ? 'Stop' : 'Play with chords'}
          </button>
        {/if}
        {@render withDrums()}
        {#if editing}
          <button onclick={() => start('both')} title="Both together, at the pitch you sang, to check the notes">
            {playing === 'both' ? 'Stop' : 'Play both'}
          </button>
        {/if}
        <button aria-pressed={showSheet} onclick={() => (showSheet = !showSheet)}>Music</button>
        {#if editing}
          <button aria-pressed={showChords} onclick={() => { showChords = !showChords; trying = null }}>Chords</button>
          <button aria-pressed={showBacking} onclick={() => (showBacking = !showBacking)} title="Drums made up to go with it">Drums</button>
        {/if}
      {:else if strum && sheet}
        {#if sheet.chords.length}
          <button onclick={() => start('tune')} title="Only the chords that are written down">{playing === 'tune' ? 'Stop' : 'Play written chords'}</button>
          {#if editing}
            <button onclick={() => start('chords')} title="Both together, in the tuning you played in, to check the chords">
              {playing === 'chords' ? 'Stop' : 'Play both'}
            </button>
          {/if}
        {/if}
        {@render withDrums()}
        <button aria-pressed={showSheet} onclick={() => (showSheet = !showSheet)}>Chords</button>
        {#if editing}<button aria-pressed={showBacking} onclick={() => (showBacking = !showBacking)} title="Drums made up to go with it">Drums</button>{/if}
      {/if}
      {#if drums}
        <button onclick={() => start('tune')} disabled={!drums.hits.length} title="Only the drums that are written down">{playing === 'tune' ? 'Stop' : 'Play drums'}</button>
        {#if editing}
          <button onclick={() => start('both')} disabled={!drums.hits.length} title="Both together, to check the drums">{playing === 'both' ? 'Stop' : 'Play both'}</button>
        {/if}
        <button aria-pressed={showSheet} onclick={() => (showSheet = !showSheet)}>Drums</button>
      {/if}
      <button aria-pressed={editing} onclick={() => (editing = !editing)}>Edit</button>
    </TapeDeck>
    {#if linked && scrap.words.trim()}
      <p class="paper-scrap words">{scrap.words}</p>
    {/if}
  </div>

  {#if editing && comparing && against}
    <SideBySide
      kind={scrap.kind} {version} {others} {against} key={songKey ?? null} sounding={sideways(playing) ? side : null}
      onpick={(id) => (wanted = id)} onhear={hearSide} onuse={useOther}
    />
  {/if}
  {#if editing}
    <div class="settings" aria-label="Key, speed and timing">
      <div>
        <span>Transpose</span>
        <button aria-label="Down a semitone" onclick={() => shift({ transpose: transpose - 1 || undefined })}>−</button>
        <output aria-label="Semitones moved">{transpose > 0 ? '+' : ''}{transpose}</output>
        <button aria-label="Up a semitone" onclick={() => shift({ transpose: transpose + 1 || undefined })}>+</button>
      </div>
      <div>
        <span>Speed</span>
        <button aria-label="Slower" onclick={() => faster(-1)} disabled={speed <= speeds[0]}>−</button>
        <output aria-label="Speed">{Math.round(speed * 100)}%</output>
        <button aria-label="Faster" onclick={() => faster(1)} disabled={speed >= speeds.at(-1)!}>+</button>
      </div>
      <div>
        <span>Pull to the beat</span>
        <button aria-label="Pull it less" onclick={() => pullBy(-0.25)} disabled={!grid}>−</button>
        <output aria-label="Pulled to the beat">{Math.round(grid * 100)}%</output>
        <button aria-label="Pull it more" onclick={() => pullBy(0.25)} disabled={grid >= 1}>+</button>
      </div>
      {#if written?.notes.length}
        <div>
          <span>Pull into tune</span>
          <button aria-label="Tune it less" onclick={() => tuneBy(-0.25)} disabled={!inTune}>−</button>
          <output aria-label="Pulled into tune">{Math.round(inTune * 100)}%</output>
          <button aria-label="Tune it more" onclick={() => tuneBy(0.25)} disabled={inTune >= 1}>+</button>
          {#if inTune && preparing}<span class="small muted">Tuning…</span>{/if}
        </div>
        {#if inTune}
          <div>
            <span>Held</span>
            {#each Object.entries(GRIPS) as [g, name] (g)}
              <button aria-pressed={(version.edits.grip ?? 'gentle') === g} onclick={() => shift({ grip: g === 'gentle' ? undefined : (g as 'quick' | 'hard') })}>{name}</button>
            {/each}
          </div>
          <p class="small muted">Your voice is moved {inTune < 1 ? `${Math.round(inTune * 100)}% of the way ` : ''}to the notes on the page. {HELD[version.edits.grip ?? 'gentle']}. If it goes to a wrong note, put that right in the music.</p>
        {/if}
      {/if}
      {#if beatless}
        <p class="small warn">No beat was found in this take, so there is nothing to pull it to.</p>
      {:else if grid}
        <p class="small muted">{grid < 1 ? `Each ${scrap.kind === 'tune' ? 'note' : 'stroke'} is moved ${Math.round(grid * 100)}% of the way to a steady beat` : `Each ${scrap.kind === 'tune' ? 'note' : 'stroke'} is moved onto a steady beat`}, without changing its pitch.{transpose || speed !== 1 ? '' : ' The audio itself is not changed.'}</p>
      {/if}
      {#if transpose || speed !== 1}
        <p class="small muted">The recording plays {transpose ? `${Math.abs(transpose)} semitone${Math.abs(transpose) > 1 ? 's' : ''} ${transpose > 0 ? 'higher' : 'lower'}` : 'at its own pitch'}{speed !== 1 ? `, ${speed > 1 ? 'faster' : 'slower'}` : ''}. The audio itself is not changed.</p>
      {/if}
    </div>
  {/if}

  {#if problem}
    <p class="warn" role="alert">This take could not be read: {problem}</p>
  {:else if scrap.kind === 'beat'}
    {#if !listening}
      <p class="muted">Listening for the drums…</p>
    {:else if !drums}
      <p class="muted">No drums are written out, as this take has too few hits in it to find a beat. It is kept and can be played.</p>
    {:else}
      {@render howRead(null)}
      {@render drawn()}
      {#if showSheet}
        <section class="music" aria-label="Drums">
          <Drums
            beat={drums} {beatsPerBar} {tick} onuse={useDrums} onstroke={strokeOne} onhear={hearKind}
            onname={(i, drum) => useSounds(drums!.kinds.map((k, j) => (i === j ? drum : k.drum)))}
            onkinds={(many) => useSounds(soundsFor(listening!.hits, many))}
          />
          <div class="row">
            <p class="small muted grow tip">{version.edits.drums ? 'Your beat.' : 'As heard: a guess until you change it.'} Tap a box to put a stroke in or take it out.</p>
            <button class="quiet" onclick={undo} disabled={!history.length}>Undo</button>
            {#if version.edits.drums || version.edits.sounds}<button class="quiet" onclick={() => edit({ drums: undefined, sounds: undefined })}>Back to what was heard</button>{/if}
          </div>
          <div class="row" role="group" aria-label="How it plays elsewhere">
            <span class="small muted">From a list, and with other ideas, it plays</span>
            <button aria-pressed={!version.edits.asDrums} onclick={() => edit({ asDrums: undefined })}>As recorded</button>
            <button aria-pressed={!!version.edits.asDrums} onclick={() => edit({ asDrums: true })}>As drums</button>
          </div>
        </section>
      {:else}
        <p class="small muted">{DRUMS.toReversed().map((d) => [drums!.hits.filter((h) => h.drum === d).length, DRUM_NAMES[d].toLowerCase()] as const).filter(([n]) => n).map(([n, name]) => `${n} ${name}${n > 1 ? 's' : ''}`).join(', ')}{version.edits.asDrums ? '. Elsewhere it plays as drums.' : '.'}</p>
      {/if}
    {/if}
  {:else if scrap.kind === 'chords'}
    {#if !listening}
      <p class="muted">Listening for the chords…</p>
    {:else if !strum || !sheet || !songKey}
      <p class="muted">No chords are written out, as this take has too few strokes in it to find a beat. It is kept and can be played.</p>
    {:else}
      {@render howRead(sheet)}
      {@render drawn()}
      {#if !sheet.chords.length}
        <p class="muted">{version.edits.chords ? 'Every chord has been left out.' : 'No chords could be made out in this take.'}</p>
      {/if}
      {#if showSheet}
        <section class="music" aria-label="Chords">
          <ChordStrip
            {chords} {songKey} {transpose} {beatsPerBar} end={strum.end} {tick} onuse={useChords} onstrum={strumOne}
            options={(chords, i) => likely(listening!.rough, strum!, chords, i, songKey!)}
          />
          <div class="row">
            <p class="small muted grow tip">{version.edits.chords ? 'Your chords.' : 'As heard: a guess until you change it.'}</p>
            <button class="quiet" onclick={undo} disabled={!history.length}>Undo</button>
            {#if version.edits.chords}<button class="quiet" onclick={() => edit({ chords: undefined })}>Back to what was heard</button>{/if}
          </div>
        </section>
        {#if sheet.chords.length}<Shapes chords={sheet.chords} key={sheet.key} {capo} onstrum={strumOne} />{/if}
      {:else if sheet.chords.length}
        <p class="chart" aria-label="Chords, bar by bar">
          {#each chartLines(sheet.chords, sheet.key, beatsPerBar, end) as bar}<span>{bar}</span>{/each}
        </p>
      {/if}
      {@render madeUp()}
    {/if}
  {:else if !written || !sheet || !tex}
    <p class="muted">Listening for the tune…</p>
  {:else if !sheet.notes.length && version.edits.tune}
    <div class="row">
      <p class="grow">Every note has been deleted.</p>
      <button onclick={undo} disabled={!history.length}>Undo</button>
      <button onclick={() => edit({ tune: undefined })}>Back to what was heard</button>
    </div>
  {:else if !sheet.notes.length}
    <p class="warn">No tune could be made out in this take. It may be very quiet, or have several notes sounding at once.</p>
  {:else}
    {@render howRead(sheet)}
    {@render drawn()}
    {#if showSheet}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="music" onkeydown={onkey}>
      {#await import('./Sheet.svelte')}
        <p class="muted">Drawing the music…</p>
      {:then { default: Sheet }}
        <Sheet {tex} {tick} chosen={note} onpick={pick} />
      {:catch}
        <p class="warn" role="alert">The music could not be loaded. Check the connection and reload.</p>
      {/await}
      {#if tune && note && chosen !== null}
        <NoteTools {tune} at={chosen} name={noteName(note.pitch, sheet.key)} onfix={correct} onpick={choose} onundo={history.length ? undo : undefined} onclose={() => choose(null)} />
      {:else}
        <div class="row">
          <p class="small muted grow tip">Tap a note to correct it.</p>
          <button class="quiet" onclick={undo} disabled={!history.length}>Undo</button>
          {#if version.edits.tune}<button class="quiet" onclick={() => edit({ tune: undefined })}>Back to what was heard</button>{/if}
        </div>
      {/if}
      </div>
      {#if sheet.chords.length}<Shapes chords={sheet.chords} key={sheet.key} {capo} onstrum={strumOne} />{/if}
      <p class="muted small">
        {sheet.notes.length} notes{version.edits.tune ? ', corrected by hand' : ''}.
        {#if Math.abs(written.tuning) < 8}
          Sung in tune with a piano.
        {:else}
          Sung {Math.abs(written.tuning)} cents {written.tuning > 0 ? 'sharp' : 'flat'} of a piano; the page allows for it.
        {/if}
        {#if octaves}
          Written {Math.abs(octaves)} octave{Math.abs(octaves) > 1 ? 's' : ''} {octaves > 0 ? 'higher' : 'lower'} than sung.
        {/if}
      </p>
    {/if}
    {#if editing && showChords && tune}
      <ChordPanel
        {tune} songKey={songKey!} {transpose} {beatsPerBar}
        chosen={chords} hearing={trying?.name ?? null} onhear={hear} onuse={useChords} onstrum={strumOne} onundo={history.length ? undo : undefined}
      />
    {/if}
    {@render madeUp()}
  {/if}
</section>

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  h2 { min-width: min(8rem, 100%); overflow-wrap: anywhere; }
  h2 a { color: inherit; text-decoration-color: var(--line); text-underline-offset: 4px; }
  h2 a:hover { text-decoration-color: var(--accent); }
  .version-row select { min-width: 0; }
  .player { display: grid; grid-template-columns: minmax(0, 1fr); gap: 22px; align-items: start; }
  .words { margin: 6px 5px 0; font: 1rem/28px var(--hand); white-space: pre-wrap; overflow-wrap: anywhere; }
  @media (min-width: 800px) {
    .player.with-words { grid-template-columns: minmax(0, 1fr) minmax(0, 16rem); }
  }
  .music { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .tip { flex-basis: 10rem; }
  .chart { display: flex; flex-wrap: wrap; row-gap: 4px; }
  .chart span { padding: 0 10px; border-right: 1px solid var(--muted); font-weight: 600; }
  .chart span:first-child { padding-left: 0; }
  .chart span:last-child { border-right: 0; }
  .settings p { flex-basis: 100%; margin: 0; }
  /* The tune's own settings carry on the same band. */
  .settings:has(+ .settings) { border-bottom: 0; padding-bottom: 0; }
  .settings + .settings { border-top: 0; margin-top: -12px; }
  .settings { display: flex; flex-wrap: wrap; gap: 10px 22px; padding: 10px 0; border-block: 1px solid var(--line); }
  .settings select { min-width: 0; }
  .settings div { min-width: 0; display: flex; align-items: center; gap: 6px; }
  .settings span { font-size: 0.875rem; color: var(--muted); margin-right: 2px; }
  .settings button { min-width: 40px; padding-inline: 10px; }
  output { min-width: 3ch; padding: 4px; border-radius: 3px; text-align: center; font-family: var(--mono); background: #efe3cf; }
</style>
