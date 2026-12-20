<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { ROLES } from '../core/arrangement'
  import { activeVersion, type Chart, type Id, type Scrap, type Version } from '../core/model'
  import { keyName } from '../core/music/key'
  import { anyOther } from '../core/recall'
  import { same } from '../core/same'
  import { writtenOf, type Written } from '../core/export'
  import { audible, meterOf, type Meter as Levels } from '../core/mixer'
  import { barAt, besides, chordsUnder, linesOf, paperOf, type Paper } from '../core/together'
  import type { Listening } from '../core/transcribe'
  import { AS_NEEDED, carryOn, layOut, lengthOf, newPiece, type Fit, type Piece, type Placed } from '../core/trial'
  import { giveMidi, giveMp3, giveSound, type Outgoing } from '../platform/export'
  import { listenTo } from '../platform/listener'
  import { mixTrial, sourceOf, type Source } from '../platform/mix'
  import { play, stop, type Playing } from '../platform/player'
  import Arrangements from './Arrangements.svelte'
  import Meter from './Meter.svelte'
  import { attend } from './recall.svelte'
  import { arrangementTitle, attempt, book, clock, forgetArrangement, save, songOf, title } from './store.svelte'
  import { add, bench, change, clear, fitAll, keep, keptOne, open, standing, undo, unfit } from './trial.svelte'

  let { onalong }: { onalong: () => void } = $props()

  const scrapOf = (id: Id): Scrap | undefined => book.scraps.find((s) => s.id === id)
  const pieces = $derived(bench.now.pieces.filter((p) => scrapOf(p.scrapId)))
  /** The take a piece plays: the one it says, or whichever is in use. */
  const takeOf = (p: Piece): Version => {
    const scrap = scrapOf(p.scrapId)!
    return scrap.versions.find((v) => v.id === p.versionId) ?? activeVersion(scrap)
  }
  const leadId = $derived((pieces.find((p) => p.id === bench.now.leadId) ?? pieces[0])?.id)

  /** What was heard in each recording, or what is wrong with it. */
  const heard = new SvelteMap<Id, Listening | string>()
  $effect(() => {
    void book.arrivals
    const wanted = new Set(pieces.map((p) => takeOf(p).recordingId))
    untrack(() => {
      for (const id of wanted) {
        if (typeof heard.get(id) === 'object') continue
        listenTo(id).then((l) => heard.set(id, l), (e: Error) => heard.set(id, e.message))
      }
    })
  })
  const heardOf = (p: Piece) => heard.get(takeOf(p).recordingId)

  const sources = $derived.by(() => {
    const out = new Map<Id, Source>()
    const known = new Map<Id, Source>()
    for (const p of pieces) {
      const scrap = scrapOf(p.scrapId)!
      const { id, recordingId, edits } = takeOf(p)
      const listening = heard.get(recordingId)
      const info = book.recordings[recordingId]
      if (typeof listening !== 'object' || !info) continue
      const source = known.get(id) ?? sourceOf(scrap.kind, edits, listening, info)
      known.set(id, source)
      out.set(p.id, source)
    }
    return out
  })
  const placed = $derived(layOut({ pieces, leadId: bench.now.leadId }, new Map([...sources].map(([id, s]) => [id, s.traits]))))
  const where = $derived(new Map(placed.map((p) => [p.piece.id, p])))

  /** What is written out for each piece, if anything is. */
  const papers = $derived.by(() => {
    const out = new Map<Id, Paper>()
    const known = new Map<Id, Paper | null>()
    for (const p of pieces) {
      const { id, edits } = takeOf(p)
      const listening = heardOf(p)
      if (typeof listening !== 'object') continue
      const paper = known.has(id) ? known.get(id)! : paperOf(scrapOf(p.scrapId)!.kind, edits, listening)
      known.set(id, paper)
      if (paper) out.set(p.id, paper)
    }
    return out
  })
  const chartOf = (p: Piece): string[] => (where.has(p.id) && papers.has(p.id) ? linesOf(where.get(p.id)!, papers.get(p.id)!) : [])
  /** Which bar of its chart is sounding. */
  const barNow = (p: Piece): number | null => {
    const laid = playing?.laid.find((x) => x.piece.id === p.id)
    return laid && papers.has(p.id) ? barAt(laid, papers.get(p.id)!, at) : null
  }
  /** The tunes a strum plays with, each with the strum's chords as they would be written under it. */
  const under = $derived(new Map(pieces.filter((p) => scrapOf(p.scrapId)!.kind === 'chords').map((p) => [
    p.id,
    besides(pieces, p.id).flatMap((tune) => {
      const [a, b, page, chart] = [where.get(tune.id), where.get(p.id), papers.get(tune.id), papers.get(p.id)]
      if (!a || !b || !page || !chart || scrapOf(tune.scrapId)!.kind !== 'tune') return []
      const chords = chordsUnder(a, page, b, chart)
      return chords.length ? [{ tune, chords, there: same(chords, page.chords) }] : []
    }),
  ])))

  /** Chords put under tunes from here, latest last, and what each had before. Until the page is left. */
  let puts = $state.raw<{ versionId: Id; from: string; before: Chart | undefined; after: Chart }[]>([])
  /** The last put under the take a piece plays, unless its chords have been changed since. */
  const putUnder = (p: Piece) => {
    const { id, edits } = takeOf(p)
    const last = puts.findLast((x) => x.versionId === id)
    return last && same($state.snapshot(edits.chords), last.after) ? last : undefined
  }
  /** The one thing here that changes an idea, and so only for the button that says so. */
  const putChords = (tune: Piece, chords: Chart['chords'], from: string) => attempt(async () => {
    const [scrap, version, { beats, tempo }] = [scrapOf(tune.scrapId)!, takeOf(tune), papers.get(tune.id)!]
    const after = { chords, beats, tempo }
    puts = [...puts, { versionId: version.id, from, before: $state.snapshot(version.edits.chords) as Chart | undefined, after }]
    version.edits = { ...version.edits, chords: after }
    await save(scrap)
  })
  const putBack = (tune: Piece) => attempt(async () => {
    const last = putUnder(tune)
    if (!last) return
    const version = takeOf(tune)
    puts = puts.filter((x) => x !== last)
    version.edits = { ...version.edits, chords: last.before }
    await save(scrapOf(tune.scrapId)!)
  })
  const total = $derived(lengthOf(placed))
  /** Whether a piece is heard: not silent, and soloed if any is. */
  const isHeard = $derived(audible(pieces))
  const listening = $derived(pieces.some((p) => heardOf(p) === undefined))

  // One row of the picture for each layer sounding at once.
  const rows = $derived.by(() => {
    const ends: number[] = []
    return new Map(placed.map((p) => {
      let row = ends.findIndex((e) => e <= p.start + 0.3)
      if (row < 0) row = ends.length
      ends[row] = p.end
      return [p.piece.id, row]
    }))
  })
  const height = $derived(Math.max(0, ...rows.values()) + 1)

  /** What is playing, as it was laid out when it started. */
  let playing = $state.raw<{ laid: Placed[]; now: Playing } | null>(null)
  let busy = $state(false)
  let at = $state(0)
  /** How loud the mix last played is, moment by moment, and what it was turned down by. Until the trial changes while stopped. */
  let levels = $state.raw<{ meter: Levels; turnedDown: number } | null>(null)
  /** Counts what was asked for, so that only the latest is heard. */
  let turn = 0

  onMount(() => () => {
    turn++
    stop()
  })

  /** Plays the trial as it is laid out now. `from` is asked for at the last moment, as working it out takes a while. */
  const sound = (from: () => number) => attempt(async () => {
    const mine = ++turn
    const laid = placed
    const sampleRate = book.recordings[sources.get(laid[0].piece.id)!.recordingId].sampleRate
    busy = true
    try {
      const mix = await mixTrial(laid, sources, sampleRate)
      const { left, right } = mix
      if (mine !== turn) return
      levels = { meter: meterOf(mix, sampleRate), turnedDown: mix.turnedDown ?? 1 }
      const now = await play([{ samples: left, right: right === left ? undefined : right, sampleRate }], () => {
        if (mine === turn) playing = null
      }, from())
      if (mine !== turn) return
      playing = { laid, now }
      attend(...laid.filter((p) => isHeard(p.piece)).map((p) => p.piece.scrapId))
      follow(mine)
    } finally {
      if (mine === turn) busy = false
    }
  })

  /** What is being saved to a file, while it is made. */
  let saving = $state<'sound' | 'mp3' | 'midi' | null>(null)
  const saveAs = (what: 'sound' | 'mp3' | 'midi') => attempt(async () => {
    if (saving) return
    saving = what
    try {
      const laid = placed
      const written = new Map<Id, Written>()
      for (const p of pieces) {
        const listening = heardOf(p)
        const w = typeof listening === 'object' && writtenOf(scrapOf(p.scrapId)!.kind, takeOf(p).edits, listening)
        if (w) written.set(p.id, w)
      }
      const out: Outgoing = {
        name: kept ? arrangementTitle(kept) : 'Tried together', placed: laid, sources, written, leadId: bench.now.leadId,
        names: new Map(pieces.map((p) => [p.id, `${p.role ? `${p.role}: ` : ''}${title(scrapOf(p.scrapId)!)}`])),
        sampleRate: book.recordings[sources.get(laid[0].piece.id)!.recordingId].sampleRate,
      }
      await (what === 'sound' ? giveSound(out) : what === 'mp3' ? giveMp3(out) : giveMidi(out))
    } finally {
      saving = null
    }
  })

  function follow(mine: number) {
    if (mine !== turn || !playing) return
    at = playing.now.position()
    requestAnimationFrame(() => follow(mine))
  }

  function halt() {
    turn++
    busy = false
    playing = null
    stop()
  }

  // Anything changed while it plays is heard at once, from the same place in the music. What a piece is called, or that
  // it now says which take it plays, is nothing to hear.
  const sounds = (all: Placed[]) => JSON.stringify(all.map((p) => { const s = sources.get(p.piece.id); return [s?.recordingId, s?.retune, s?.strokes, p] }), (k, v) => (k === 'role' || k === 'versionId' ? undefined : v))
  let last = '[]'
  $effect(() => {
    const next = placed
    untrack(() => {
      const now = sounds(next)
      if (now === last) return
      last = now
      if (!playing && !busy) return void (levels = null)
      if (!next.length) return halt()
      const was = playing
      void sound(() => (was && playing ? carryOn(playing.laid, next, playing.now.position()) : 0))
    })
  })

  const set = (p: Piece, to: Partial<Piece>) => change((b) => void Object.assign(b.pieces.find((x) => x.id === p.id)!, to))
  const toggle = (p: Piece, part: keyof Fit) => set(p, { fit: { ...p.fit, [part]: !p.fit[part] } })
  const nudged = (p: Piece) => p.semitones !== 0 || p.speed !== 1 || p.beats !== 0 || Math.abs(p.seconds) > 1e-6
  const move = (p: Piece, by: number) => change((b) => {
    // Past a neighbour on display: one whose scrap is gone is not.
    const other = b.pieces.findIndex((x) => x.id === pieces[pieces.indexOf(p) + by]?.id)
    const from = b.pieces.findIndex((x) => x.id === p.id)
    if (other >= 0) b.pieces.splice(other, 0, ...b.pieces.splice(from, 1))
  })
  const remove = (p: Piece) => change((b) => void (b.pieces = b.pieces.filter((x) => x.id !== p.id)))

  /** Whether there is something it plays with that says when to stop. */
  const hasCompany = (p: Piece) => besides(pieces, p.id).some((x) => x.times !== AS_NEEDED)
  const goRound = (p: Piece) => set(p, { times: p.times !== 1 ? 1 : hasCompany(p) ? AS_NEEDED : 2 })
  const beatsOf = (n: number) => `${n} beat${n === 1 ? '' : 's'}`

  const kept = $derived(keptOne())
  const stands = $derived(kept ? standing(kept) : null)
  let name = $state('')
  /** Where to keep a new one. Until the user says, with the song that all of it comes from. */
  let chosenPlace = $state<string | null>(null)
  const place = $derived.by(() => {
    if (chosenPlace !== null) return chosenPlace
    const songs = new Set(pieces.map((p) => songOf(scrapOf(p.scrapId)!)?.id ?? ''))
    return songs.size === 1 ? [...songs][0] : ''
  })
  /** Not here: deleted, or on their way from another device. */
  const absent = $derived(bench.now.pieces.length - pieces.length)
  const others = $derived(book.arrangements.filter((a) => a.id !== kept?.id).sort((a, b) => b.createdAt - a.createdAt))

  // Changed on another device and not here: show it as it is now.
  $effect(() => {
    if (kept && stands === 'older') untrack(() => open(kept))
  })

  const keepNew = (called: string, songId: Id | null) => attempt(async () => {
    await keep(null, called, songId)
    name = ''
    chosenPlace = null
  })
  const drop = () => attempt(async () => {
    if (!kept || !confirm(`Delete the arrangement “${arrangementTitle(kept)}”? The ideas in it are kept.`)) return
    await forgetArrangement(kept)
  })

  const TONE = [['low', 'Bass'], ['mid', 'Middle'], ['high', 'Treble']] as const
  const { pan, low, mid, high, even, room, drumLevel } = newPiece('', '')
  /** A piece that the mix leaves as it is. */
  const PLAIN = { pan, low, mid, high, even, room, drumLevel }
  const sideOf = (pan: number) => (pan === 0 ? 'Middle' : `${Math.round(Math.abs(pan) * 100)}% ${pan < 0 ? 'left' : 'right'}`)
  /** What the mix does to a piece, in a few words, or nothing if it leaves it alone. */
  const mixSays = (p: Piece) => [
    p.pan && (p.pan < 0 ? 'left' : 'right'),
    TONE.filter(([band]) => p[band]).map(([band, label]) => `${label.toLowerCase()} ${signed(p[band])}`).join(', '),
    p.even && 'evened out',
    p.room && 'in the room',
    p.drumLevel !== 1 && sources.get(p.id)?.under && `drums at ${Math.round(p.drumLevel * 100)}%`,
  ].filter(Boolean).join(', ')
  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
  /** What it was recorded over, if it is on top of that, and so goes where that goes. */
  const playedOver = (p: Piece): Piece | null => {
    if (!p.along || !p.over) return null
    for (let i = pieces.indexOf(p) - 1; i >= 0; i--) {
      if (pieces[i].id === p.along.id) return pieces[i]
      if (!pieces[i].over) return null
    }
    return null
  }
  const later = (p: Piece) => {
    const beats = p.beats ? `${signed(p.beats)} beat${Math.abs(p.beats) === 1 ? '' : 's'}` : ''
    const ms = Math.round(p.seconds * 1000)
    return [beats, ms ? `${signed(ms)} ms` : ''].filter(Boolean).join(', ') || (playedOver(p) && !p.fit.start ? 'As it was played' : '0')
  }

  /** What the app makes of a piece, and what is being done to it. */
  function says(p: Piece): string {
    const l = heardOf(p)
    if (l === undefined) return 'Listening…'
    if (typeof l === 'string') return `Cannot be played: ${l}`
    const laid = where.get(p.id)
    const t = sources.get(p.id)?.traits
    if (!laid || !t) return ''
    const key = scrapOf(p.scrapId)!.kind === 'beat' ? `Beat, ${sources.get(p.id)!.strokes ? 'as drums' : 'as recorded'}` : t.key && laid.key ? (keyName(t.key) === keyName(laid.key) ? keyName(t.key) : `${keyName(t.key)} → ${keyName(laid.key)}`) : 'No key'
    const [a, b] = [Math.round((t.tempo ?? 0) * t.own.rate), Math.round(laid.tempo ?? 0)]
    const round = p.times === 1 ? '' : laid.passes.length === 1 ? ' · once is enough' : ` · ${laid.passes.length} times round`
    const under = playedOver(p)
    const over = under ? ` · recorded over ${title(scrapOf(under.scrapId)!)}` : ''
    const drums = sources.get(p.id)?.under ? ' · with drums' : ''
    return `${key} · ${!b ? 'no beat found' : a === b ? `${b} bpm` : `${a} → ${b} bpm`}${drums}${round}${over}`
  }

  const beatSays = (p: Piece, laid: Placed) =>
    laid.tempo === null ? 'None was found in it'
      : laid.follows ? 'Keeps to the other’s all the way'
      : p.fit.beat ? 'Needs the speed and start fitted, to one with a beat'
      : 'Keeps its own'

  const byName = (a: Scrap, b: Scrap) => title(a).localeCompare(title(b))
  const groups = $derived(
    [
      { name: 'Ideas', scraps: book.scraps.filter((s) => !songOf(s)).sort((a, b) => b.updatedAt - a.updatedAt) },
      ...book.songs.map((song) => ({ name: song.title, scraps: book.scraps.filter((s) => s.songId === song.id).sort(byName) })),
    ].filter((g) => g.scraps.length),
  )

  const here = $derived(book.scraps.filter((s) => book.recordings[activeVersion(s).recordingId]))
  const atRandom = () => {
    const any = anyOther(here, pieces.map((p) => scrapOf(p.scrapId)!))
    if (any) add(any.id)
  }

  /**
   * Fills a slider from its start, or from its middle when it is `centred`, as far as its thumb, also while it is dragged and
   * before the change is made. A browser's own fills from the start, which says a side or a tone is all the way down when it is
   * only off the middle.
   */
  function filled(node: HTMLInputElement, how: { value: number; centred?: boolean }) {
    const paint = (value: number, centred = false) => {
      const [min, max] = [Number(node.min), Number(node.max)]
      node.style.setProperty('--p', String((value - min) / (max - min)))
      node.style.setProperty('--from', centred ? '0.5' : '0')
    }
    let centred = how.centred
    paint(how.value, centred)
    const dragged = () => paint(Number(node.value), centred)
    node.addEventListener('input', dragged)
    return {
      update: (next: typeof how) => {
        centred = next.centred
        paint(next.value, centred)
      },
      destroy: () => node.removeEventListener('input', dragged),
    }
  }

  function seek(e: MouseEvent & { currentTarget: HTMLElement }) {
    const box = e.currentTarget.getBoundingClientRect()
    const to = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * total
    void sound(() => to)
  }
</script>

<main class="detail-page">
  <header class="row detail-header">
    <a class="detail-back" href="#/" aria-label="All ideas">←</a>
    <h1 class="grow">{kept ? arrangementTitle(kept) : 'Try together'}</h1>
    <button onclick={undo} disabled={!bench.past.length}>Undo</button>
  </header>

  {#if pieces.length}
    <section class="card bench" aria-label="Play them">
      <div class="row">
        {#if playing || busy}
          <button class="primary" onclick={halt}>Stop</button>
        {:else}
          <button class="primary" onclick={() => sound(() => 0)} disabled={!placed.length}>Play</button>
        {/if}
        <span class="small muted" role="status">{listening ? 'Listening to them…' : busy && !playing ? 'Getting ready…' : clock(playing ? at : total)}</span>
      </div>
      {#if placed.length}
        <!-- The same can be done by ear with Play; this is a shortcut for a pointer. -->
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="picture" style:height="{height * 34 + 6}px" onclick={seek} title="Play from here">
          {#each placed as p (p.piece.id)}
            <span
              class="block" class:lead={p.piece.id === leadId} class:silent={!isHeard(p.piece)}
              style:left="{(p.start / total) * 100}%" style:width="{((p.end - p.start) / total) * 100}%" style:top="{(rows.get(p.piece.id) ?? 0) * 34 + 4}px"
            >
              {#each p.passes.slice(1) as zero, n (n)}<i style:left="{((zero - p.passes[0]) / (p.end - p.start)) * 100}%"></i>{/each}
              {p.piece.role ? `${p.piece.role}: ` : ''}{title(scrapOf(p.piece.scrapId)!)}
            </span>
          {/each}
          {#if playing}<span class="head" style:left="{(Math.min(at, total) / total) * 100}%"></span>{/if}
        </div>
      {/if}
      {#if levels}<Meter meter={levels.meter} turnedDown={levels.turnedDown} at={at} playing={!!playing} />{/if}
    </section>
    <div class="row">
        <button onclick={fitAll} disabled={pieces.length < 2}>Fit them together</button>
        <button onclick={onalong} disabled={!placed.length} title="Hear this while you record something to go with it">Record over it</button>
        <button onclick={unfit} disabled={pieces.every((p) => !nudged(p) && !Object.values(p.fit).some(Boolean))}>As they were</button>
        <button class="quiet" onclick={() => { halt(); clear() }}>Clear</button>
    </div>
    <div class="row">
      <span class="small muted">Save it as</span>
      <button onclick={() => saveAs('sound')} disabled={!placed.length || listening || !!saving} title="Everything as you hear it here, mixed into one sound file">
        {saving === 'sound' ? 'Mixing…' : 'Sound (WAV)'}
      </button>
      <button onclick={() => saveAs('mp3')} disabled={!placed.length || listening || !!saving} title="The same mix, a fifth of the size, for sending and listening to. The WAV is the one to line up with the MIDI file">
        {saving === 'mp3' ? 'Mixing…' : 'Sound (MP3)'}
      </button>
      <button onclick={() => saveAs('midi')} disabled={!placed.length || listening || !!saving} title="The tunes, chords and drums, each where you hear it here, to go with the sound file">
        {saving === 'midi' ? 'Writing…' : 'Music (MIDI)'}
      </button>
    </div>
  {:else}
    <p class="muted">
      Put two ideas side by side, or one on top of the other, and hear what happens. They need not be in the same key or at
      the same speed. The ideas themselves stay as they are, unless you write the chords of one under another.
    </p>
  {/if}

  {#if absent && pieces.length}
    <p class="small muted">{absent === 1 ? 'One more idea in this is' : `${absent} more ideas in this are`} not here: deleted, or on the way from another device.</p>
  {/if}

  <ol>
    {#each pieces as p, i (p.id)}
      {@const name = title(scrapOf(p.scrapId)!)}
      {@const laid = where.get(p.id)}
      {@const chart = chartOf(p)}
      {@const put = putUnder(p)}
      <li class="card" aria-label={name}>
        <div class="row">
          <a class="grow name" href="#/scrap/{p.scrapId}">{name}</a>
          <button class="quiet" aria-label="Move {name} up" disabled={i === 0} onclick={() => move(p, -1)}>↑</button>
          <button class="quiet" aria-label="Move {name} down" disabled={i === pieces.length - 1} onclick={() => move(p, 1)}>↓</button>
          <button class="quiet" aria-label="Take {name} away" onclick={() => remove(p)}>×</button>
        </div>
        <p class="small muted">{says(p)}</p>
        {#if chart.length}
          {@const now = barNow(p)}
          <p class="chart" aria-label="Chords of {name} here, bar by bar">
            {#each chart as bar, b (b)}<span class:now={b === now}>{bar}</span>{/each}
          </p>
        {/if}
        {#if put}
          <div class="row">
            <p class="small muted grow" role="status">The chords of “{put.from}” are written under it now{put.before?.chords.length ? ', in place of the ones it had' : ''}.</p>
            <button class="quiet" onclick={() => putBack(p)}>{put.before?.chords.length ? 'Put the old ones back' : 'Take them out again'}</button>
          </div>
        {/if}
        <div class="row">
          {#if i > 0}
            <button aria-pressed={!p.over} onclick={() => set(p, { over: false })}>After</button>
            <button aria-pressed={p.over} onclick={() => set(p, { over: true })}>On top</button>
          {/if}
          <button aria-pressed={p.times !== 1} title={hasCompany(p) ? 'Again and again, for as long as the others play' : 'More than once'} onclick={() => goRound(p)}>Go round</button>
          <button aria-pressed={!p.volume} onclick={() => set(p, { volume: p.volume ? 0 : 1 })}>Silent</button>
          {#if pieces.length > 1}
            <button aria-pressed={p.solo} title="Hear only this, and any other with Solo on" onclick={() => set(p, { solo: !p.solo })}>Solo</button>
          {/if}
          {#if pieces.length > 1}
            {#if p.id === leadId}
              <span class="small muted">The others are fitted to this one</span>
            {:else}
              <button onclick={() => change((b) => void (b.leadId = p.id))}>Fit the others to this</button>
            {/if}
          {/if}
        </div>
        {#each under.get(p.id) ?? [] as { tune, chords, there } (tune.id)}
          {@const other = title(scrapOf(tune.scrapId)!)}
          <div class="row">
            <button disabled={there} title="As they fall here, to keep with the tune" onclick={() => putChords(tune, chords, name)}>
              {there ? `Its chords are under “${other}”` : `Write its chords under “${other}”`}
            </button>
          </div>
        {/each}
        <label class="role">
          <span class="small muted">Here it is the</span>
          <input class="field" aria-label="What {name} is here" placeholder="verse, chorus…" list="roles" value={p.role} onchange={(e) => set(p, { role: e.currentTarget.value.trim() })} />
        </label>
        {#if laid}
          <details>
            <summary>Adjust</summary>
            <div class="nudges">
              <div>
                {#if p.id !== leadId}<button aria-label="Fit the key" aria-pressed={p.fit.key} onclick={() => toggle(p, 'key')}>Fit</button>{/if}
                <span>Key</span>
                <button aria-label="Down a semitone" onclick={() => set(p, { semitones: p.semitones - 1 })}>−</button>
                <output aria-label="Semitones moved">{signed(Math.round(laid.shift.semitones))}</output>
                <button aria-label="Up a semitone" onclick={() => set(p, { semitones: p.semitones + 1 })}>+</button>
              </div>
              <div>
                {#if p.id !== leadId}<button aria-label="Fit the speed" aria-pressed={p.fit.speed} onclick={() => toggle(p, 'speed')}>Fit</button>{/if}
                <span>Speed</span>
                <button aria-label="Slower" disabled={p.speed <= 0.5} onclick={() => set(p, { speed: Math.round((p.speed - 0.02) * 100) / 100 })}>−</button>
                <output aria-label="Speed">{Math.round(laid.shift.rate * 100)}%</output>
                <button aria-label="Faster" disabled={p.speed >= 2} onclick={() => set(p, { speed: Math.round((p.speed + 0.02) * 100) / 100 })}>+</button>
              </div>
              {#if i > 0}
                <div>
                  <button aria-label="Fit the start" title="Start on the bar" aria-pressed={p.fit.start} onclick={() => toggle(p, 'start')}>Fit</button>
                  <span>Start</span>
                  <output class="wide" aria-label="Moved by">{later(p)}</output>
                  <button aria-label="A beat earlier" onclick={() => set(p, { beats: p.beats - 1 })}>−1</button>
                  <button aria-label="A little earlier" onclick={() => set(p, { seconds: p.seconds - 0.03 })}>−</button>
                  <button aria-label="A little later" onclick={() => set(p, { seconds: p.seconds + 0.03 })}>+</button>
                  <button aria-label="A beat later" onclick={() => set(p, { beats: p.beats + 1 })}>+1</button>
                </div>
                {#if p.id !== leadId}
                  <div>
                    <button aria-label="Fit the beat" title="Move each note or stroke to the other's beat" aria-pressed={p.fit.beat} onclick={() => toggle(p, 'beat')}>Fit</button>
                    <span>Beat</span>
                    <output class="wide" aria-label="Beat">{beatSays(p, laid)}</output>
                  </div>
                {/if}
              {/if}
              {#if p.times !== 1}
                <div>
                  <button aria-label="As often as needed" title="For as long as the others play" aria-pressed={p.times === AS_NEEDED} onclick={() => set(p, { times: p.times === AS_NEEDED ? Math.max(2, laid.passes.length) : AS_NEEDED })}>Fit</button>
                  <span>Times</span>
                  <button aria-label="Once less" disabled={laid.passes.length <= 1} onclick={() => set(p, { times: laid.passes.length - 1 })}>−</button>
                  <output aria-label="Times round">{laid.passes.length}</output>
                  <button aria-label="Once more" onclick={() => set(p, { times: laid.passes.length + 1 })}>+</button>
                </div>
                <div>
                  <span>Each time</span>
                  <button aria-label="Each time a beat shorter" disabled={(laid.round ?? laid.every) <= 1} onclick={() => set(p, { roundBeats: p.roundBeats - 1 })}>−1</button>
                  <output class="wide" aria-label="Length of each time">{laid.round ? beatsOf(laid.round) : `${laid.every.toFixed(1)} s`}</output>
                  <button aria-label="Each time a beat longer" onclick={() => set(p, { roundBeats: p.roundBeats + 1 })}>+1</button>
                </div>
              {/if}
              {#if scrapOf(p.scrapId)!.versions.length > 1}
                <label>
                  <span>Take</span>
                  <select aria-label="Take of {name}" value={scrapOf(p.scrapId)!.versions.some((v) => v.id === p.versionId) ? p.versionId : ''} onchange={(e) => set(p, { versionId: e.currentTarget.value || null })}>
                    <option value="">Whichever is in use</option>
                    {#each scrapOf(p.scrapId)!.versions as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
                  </select>
                </label>
              {/if}
            </div>
          </details>
          <details>
            <summary>Mix{mixSays(p) ? ` · ${mixSays(p)}` : ''}</summary>
            <div class="nudges">
              <label>
                <span>Loudness</span>
                <input type="range" min="0" max="2" step="0.1" value={p.volume} use:filled={{ value: p.volume }} onchange={(e) => set(p, { volume: Number(e.currentTarget.value) })} />
                <output>{Math.round(p.volume * 100)}%</output>
              </label>
              <label>
                <span>Where</span>
                <input type="range" min="-1" max="1" step="0.25" value={p.pan} use:filled={{ value: p.pan, centred: true }} aria-label="Left or right" onchange={(e) => set(p, { pan: Number(e.currentTarget.value) })} />
                <output>{sideOf(p.pan)}</output>
              </label>
              {#each TONE as [band, label] (band)}
                <label>
                  <span>{label}</span>
                  <input type="range" min="-12" max="12" step="3" value={p[band]} use:filled={{ value: p[band], centred: true }} aria-label={label} onchange={(e) => set(p, { [band]: Number(e.currentTarget.value) })} />
                  <output>{signed(p[band])} dB</output>
                </label>
              {/each}
              <label>
                <span>Even out</span>
                <input type="range" min="0" max="1" step="0.25" value={p.even} use:filled={{ value: p.even }} aria-label="Even out" title="Brings the quiet parts up towards the loud ones" onchange={(e) => set(p, { even: Number(e.currentTarget.value) })} />
                <output>{Math.round(p.even * 100)}%</output>
              </label>
              <label>
                <span>Room</span>
                <input type="range" min="0" max="1" step="0.25" value={p.room} use:filled={{ value: p.room }} aria-label="Room" title="How much of it rings on in a room, which all of them share" onchange={(e) => set(p, { room: Number(e.currentTarget.value) })} />
                <output>{Math.round(p.room * 100)}%</output>
              </label>
              {#if sources.get(p.id)?.under}
                <label>
                  <span>Its drums</span>
                  <input type="range" min="0" max="2" step="0.1" value={p.drumLevel} use:filled={{ value: p.drumLevel }} aria-label="Loudness of its drums" onchange={(e) => set(p, { drumLevel: Number(e.currentTarget.value) })} />
                  <output>{Math.round(p.drumLevel * 100)}%</output>
                </label>
              {/if}
              <div><button onclick={() => set(p, { ...PLAIN, volume: 1 })} disabled={!mixSays(p) && p.volume === 1}>As it was recorded</button></div>
            </div>
          </details>
        {/if}
      </li>
    {/each}
  </ol>

  {#if groups.length}
    <select aria-label="Add an idea" value="" onchange={(e) => { const id = e.currentTarget.value; e.currentTarget.value = ''; if (id === 'any') atRandom(); else if (id) add(id) }}>
      <option value="">Add an idea…</option>
      {#if anyOther(here, pieces.map((p) => scrapOf(p.scrapId)!))}<option value="any">Any one, at random</option>{/if}
      {#each groups as g (g.name)}
        <optgroup label={g.name}>
          {#each g.scraps as s (s.id)}<option value={s.id}>{title(s)}</option>{/each}
        </optgroup>
      {/each}
    </select>
  {:else}
    <p class="muted">Record an idea first.</p>
  {/if}

  {#if kept}
    <section class="card keep" aria-label="Kept">
      <div class="row">
        <h2 class="grow">Kept</h2>
        <span class="small muted" role="status">{stands === 'changed' ? 'Changed since' : stands === 'apart' ? 'Changed here and on another device' : 'Just as it is here'}</span>
      </div>
      <label>Name <input class="field" placeholder={arrangementTitle(kept)} bind:value={kept.name} onchange={() => attempt(() => save(kept))} /></label>
      <label>
        Where it is
        <select value={songOf(kept)?.id ?? ''} onchange={(e) => { kept.songId = e.currentTarget.value || null; void attempt(() => save(kept)) }}>
          <option value="">With my ideas</option>
          {#each book.songs as s (s.id)}<option value={s.id}>In {s.title}</option>{/each}
        </select>
      </label>
      <div class="row">
        {#if stands === 'changed'}<button class="primary" onclick={() => attempt(() => keep(kept))}>Keep the changes</button>{/if}
        {#if stands === 'changed' || stands === 'apart'}
          <button onclick={() => keepNew(kept.name && `${kept.name} (another)`, songOf(kept)?.id ?? null)}>Keep as another</button>
          <button onclick={() => open(kept)}>Back to what was kept</button>
        {/if}
        <button class="quiet danger" onclick={drop}>Delete</button>
      </div>
    </section>
  {:else if pieces.length}
    <form class="card keep" aria-label="Keep it" onsubmit={(e) => { e.preventDefault(); void keepNew(name, place || null) }}>
      <h2>Sounds good?</h2>
      <p class="small muted">Keep it as an arrangement, beside any others. The ideas stay as they are, and can be in as many as you like.</p>
      <label>Name <input class="field" placeholder="Slow version, loud ending…" bind:value={name} /></label>
      <label>
        Keep it
        <select value={place} onchange={(e) => (chosenPlace = e.currentTarget.value)}>
          <option value="">With my ideas</option>
          {#each book.songs as s (s.id)}<option value={s.id}>In {s.title}</option>{/each}
        </select>
      </label>
      <div class="row"><button class="primary">Keep it</button></div>
    </form>
  {/if}

  {#if others.length}
    <section class="kept" aria-label="Kept before">
      <h2>{kept ? 'Others you kept' : 'Kept before'}</h2>
      <Arrangements list={others} placed onopen={halt} />
    </section>
  {/if}
  <datalist id="roles">{#each ROLES as r (r)}<option value={r}></option>{/each}</datalist>
</main>

<style>
  main { max-width: 760px; }
  /* What is playing stays in view here, rather than the name. */
  header { position: static; }
  h1 { font-size: clamp(1.3rem, 4vw, 2.2rem); overflow-wrap: anywhere; }
  .bench { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .picture { position: relative; overflow: hidden; border-radius: 8px; background: var(--bg); cursor: pointer; }
  .block {
    position: absolute; height: 30px; padding: 4px 8px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    border: 1px solid var(--accent); border-radius: 6px; background: var(--soft); color: var(--accent); font-size: 0.875rem;
  }
  .block i { position: absolute; top: 0; bottom: 0; border-left: 1px dashed currentColor; opacity: 0.6; }
  .lead { background: var(--accent); color: var(--on-accent); }
  .silent { opacity: 0.4; }
  .head { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--rec); }
  ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .name { color: inherit; font-weight: 600; overflow-wrap: anywhere; }
  .chart { display: flex; flex-wrap: wrap; row-gap: 4px; margin-left: -10px; }
  .chart span { padding: 0 10px; border-right: 1px solid var(--muted); font-weight: 600; }
  .chart span:last-child { border-right: 0; }
  .chart .now { border-radius: 3px; background: var(--accent); color: var(--on-accent); }
  li .row p.grow { flex-basis: 12rem; }
  li .row button { max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
  summary { padding: 8px 0; color: var(--muted); cursor: pointer; }
  .nudges { display: grid; gap: 10px; }
  .nudges div, .nudges label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .nudges span { min-width: 4rem; color: var(--muted); font-size: 0.875rem; }
  .nudges button { padding: 6px 12px; }
  output { min-width: 3rem; text-align: center; font-variant-numeric: tabular-nums; }
  .wide { flex: 1 0 8rem; text-align: left; }
  input[type='range'] {
    --thumb: 18px;
    --a: calc(var(--thumb) / 2 + (100% - var(--thumb)) * min(var(--p, 0), var(--from, 0)));
    --b: calc(var(--thumb) / 2 + (100% - var(--thumb)) * max(var(--p, 0), var(--from, 0)));
    flex: 1; max-width: 16rem; height: 28px; margin: 0; background: transparent; appearance: none; -webkit-appearance: none; cursor: pointer;
  }
  input[type='range']::-webkit-slider-runnable-track {
    height: 6px; border-radius: 3px;
    background: linear-gradient(to right, var(--line) var(--a), var(--accent) var(--a) var(--b), var(--line) var(--b));
  }
  input[type='range']::-moz-range-track {
    height: 6px; border-radius: 3px;
    background: linear-gradient(to right, var(--line) var(--a), var(--accent) var(--a) var(--b), var(--line) var(--b));
  }
  input[type='range']::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none; width: var(--thumb); height: var(--thumb); margin-top: calc(3px - var(--thumb) / 2);
    border: 2px solid var(--card); border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 1px var(--accent);
  }
  input[type='range']::-moz-range-thumb {
    width: var(--thumb); height: var(--thumb); box-sizing: border-box;
    border: 2px solid var(--card); border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 1px var(--accent);
  }
  input[type='range']:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
  select { width: 100%; }
  .nudges select { flex: 1; width: auto; min-width: 0; }
  .role { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .role input { flex: 1; min-width: 0; max-width: 16rem; }
  .keep { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; border-top: 5px solid var(--accent); }
  .keep label { display: grid; gap: 4px; color: var(--muted); font-size: 0.875rem; }
  .keep input, .keep select { width: 100%; color: var(--ink); font-size: 1rem; }
  .kept { display: grid; grid-template-columns: minmax(0, 1fr); gap: 11px; }
</style>
