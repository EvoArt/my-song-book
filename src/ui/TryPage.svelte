<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import { SvelteMap } from 'svelte/reactivity'
  import { activeVersion, type Id, type Scrap } from '../core/model'
  import { keyName } from '../core/music/key'
  import type { Listening } from '../core/transcribe'
  import { carryOn, layOut, lengthOf, traitsOf, type Fit, type Piece, type Placed } from '../core/trial'
  import { listenTo } from '../platform/listener'
  import { mixTrial, type Source } from '../platform/mix'
  import { play, stop, type Playing } from '../platform/player'
  import { attempt, book, clock, songOf, title } from './store.svelte'
  import { add, bench, change, fitAll, undo, unfit } from './trial.svelte'

  const scrapOf = (id: Id): Scrap | undefined => book.scraps.find((s) => s.id === id)
  const pieces = $derived(bench.now.pieces.filter((p) => scrapOf(p.scrapId)))
  const leadId = $derived((pieces.find((p) => p.id === bench.now.leadId) ?? pieces[0])?.id)

  /** What was heard in each recording, or what is wrong with it. */
  const heard = new SvelteMap<Id, Listening | string>()
  $effect(() => {
    void book.arrivals
    const wanted = new Set(pieces.map((p) => activeVersion(scrapOf(p.scrapId)!).recordingId))
    untrack(() => {
      for (const id of wanted) {
        if (typeof heard.get(id) === 'object') continue
        listenTo(id).then((l) => heard.set(id, l), (e: Error) => heard.set(id, e.message))
      }
    })
  })
  const heardOf = (p: Piece) => heard.get(activeVersion(scrapOf(p.scrapId)!).recordingId)

  const sources = $derived.by(() => {
    const out = new Map<Id, Source>()
    for (const p of pieces) {
      const scrap = scrapOf(p.scrapId)!
      const { recordingId, edits } = activeVersion(scrap)
      const listening = heard.get(recordingId)
      const info = book.recordings[recordingId]
      if (typeof listening !== 'object' || !info || out.has(scrap.id)) continue
      out.set(scrap.id, { recordingId, peak: info.peak, voice: scrap.kind === 'tune', traits: traitsOf(scrap.kind, edits, listening) })
    }
    return out
  })
  const placed = $derived(layOut({ pieces, leadId: bench.now.leadId }, new Map([...sources].map(([id, s]) => [id, s.traits]))))
  const where = $derived(new Map(placed.map((p) => [p.piece.id, p])))
  const total = $derived(lengthOf(placed))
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
    const sampleRate = book.recordings[sources.get(laid[0].piece.scrapId)!.recordingId].sampleRate
    busy = true
    try {
      const samples = await mixTrial(laid, sources, sampleRate)
      if (mine !== turn) return
      const now = await play([{ samples, sampleRate }], () => {
        if (mine === turn) playing = null
      }, from())
      if (mine !== turn) return
      playing = { laid, now }
      follow(mine)
    } finally {
      if (mine === turn) busy = false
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

  // Anything changed while it plays is heard at once, from the same place in the music.
  let last: Placed[] = []
  $effect(() => {
    const next = placed
    untrack(() => {
      if (JSON.stringify(next) === JSON.stringify(last)) return
      last = next
      if (!playing && !busy) return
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

  const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0')
  const later = (p: Piece) => {
    const beats = p.beats ? `${signed(p.beats)} beat${Math.abs(p.beats) === 1 ? '' : 's'}` : ''
    const ms = Math.round(p.seconds * 1000)
    return [beats, ms ? `${signed(ms)} ms` : ''].filter(Boolean).join(', ') || '0'
  }

  /** What the app makes of a piece, and what is being done to it. */
  function says(p: Piece): string {
    const l = heardOf(p)
    if (l === undefined) return 'Listening…'
    if (typeof l === 'string') return `Cannot be played: ${l}`
    const laid = where.get(p.id)
    const t = sources.get(p.scrapId)?.traits
    if (!laid || !t) return ''
    const key = t.key && laid.key ? (keyName(t.key) === keyName(laid.key) ? keyName(t.key) : `${keyName(t.key)} → ${keyName(laid.key)}`) : 'No key'
    const [a, b] = [Math.round((t.tempo ?? 0) * t.own.rate), Math.round(laid.tempo ?? 0)]
    return `${key} · ${!b ? 'no beat found' : a === b ? `${b} bpm` : `${a} → ${b} bpm`}`
  }

  const byName = (a: Scrap, b: Scrap) => title(a).localeCompare(title(b))
  const groups = $derived(
    [
      { name: 'Ideas', scraps: book.scraps.filter((s) => !songOf(s)).sort((a, b) => b.updatedAt - a.updatedAt) },
      ...book.songs.map((song) => ({ name: song.title, scraps: book.scraps.filter((s) => s.songId === song.id).sort(byName) })),
    ].filter((g) => g.scraps.length),
  )

  function seek(e: MouseEvent & { currentTarget: HTMLElement }) {
    const box = e.currentTarget.getBoundingClientRect()
    const to = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * total
    void sound(() => to)
  }
</script>

<main>
  <header class="row">
    <a class="back" href="#/" aria-label="All ideas">←</a>
    <h1 class="grow">Try together</h1>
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
              class="block" class:lead={p.piece.id === leadId} class:silent={!p.piece.volume}
              style:left="{(p.start / total) * 100}%" style:width="{((p.end - p.start) / total) * 100}%" style:top="{(rows.get(p.piece.id) ?? 0) * 34 + 4}px"
            >{title(scrapOf(p.piece.scrapId)!)}</span>
          {/each}
          {#if playing}<span class="head" style:left="{(Math.min(at, total) / total) * 100}%"></span>{/if}
        </div>
      {/if}
    </section>
    <div class="row">
        <button onclick={fitAll} disabled={pieces.length < 2}>Fit them together</button>
        <button onclick={unfit} disabled={pieces.every((p) => !nudged(p) && !p.fit.key && !p.fit.speed && !p.fit.start)}>As they were</button>
    </div>
  {:else}
    <p class="muted">
      Put two ideas side by side, or one on top of the other, and hear what happens. They need not be in the same key or at
      the same speed. Nothing here changes the ideas themselves.
    </p>
  {/if}

  <ol>
    {#each pieces as p, i (p.id)}
      {@const name = title(scrapOf(p.scrapId)!)}
      {@const laid = where.get(p.id)}
      <li class="card" aria-label={name}>
        <div class="row">
          <a class="grow name" href="#/scrap/{p.scrapId}">{name}</a>
          <button class="quiet" aria-label="Move {name} up" disabled={i === 0} onclick={() => move(p, -1)}>↑</button>
          <button class="quiet" aria-label="Move {name} down" disabled={i === pieces.length - 1} onclick={() => move(p, 1)}>↓</button>
          <button class="quiet" aria-label="Take {name} away" onclick={() => remove(p)}>×</button>
        </div>
        <p class="small muted">{says(p)}</p>
        <div class="row">
          {#if i > 0}
            <button aria-pressed={!p.over} onclick={() => set(p, { over: false })}>After</button>
            <button aria-pressed={p.over} onclick={() => set(p, { over: true })}>On top</button>
          {/if}
          <button aria-pressed={!p.volume} onclick={() => set(p, { volume: p.volume ? 0 : 1 })}>Silent</button>
          {#if pieces.length > 1}
            {#if p.id === leadId}
              <span class="small muted">The others are fitted to this one</span>
            {:else}
              <button onclick={() => change((b) => void (b.leadId = p.id))}>Fit the others to this</button>
            {/if}
          {/if}
        </div>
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
              {/if}
              <label>
                <span>Loudness</span>
                <input type="range" min="0" max="2" step="0.1" value={p.volume} onchange={(e) => set(p, { volume: Number(e.currentTarget.value) })} />
              </label>
            </div>
          </details>
        {/if}
      </li>
    {/each}
  </ol>

  {#if groups.length}
    <select aria-label="Add an idea" value="" onchange={(e) => { if (e.currentTarget.value) add(e.currentTarget.value); e.currentTarget.value = '' }}>
      <option value="">Add an idea…</option>
      {#each groups as g (g.name)}
        <optgroup label={g.name}>
          {#each g.scraps as s (s.id)}<option value={s.id}>{title(s)}</option>{/each}
        </optgroup>
      {/each}
    </select>
  {:else}
    <p class="muted">Record an idea first.</p>
  {/if}
</main>

<style>
  main { max-width: 760px; margin: 0 auto; padding: 12px 16px 48px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; }
  header { flex-wrap: nowrap; }
  .back { padding: 6px 10px; font-size: 1.4rem; color: inherit; text-decoration: none; }
  .bench { position: sticky; top: 0; z-index: 2; display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .picture { position: relative; overflow: hidden; border-radius: 8px; background: var(--bg); cursor: pointer; }
  .block {
    position: absolute; height: 30px; padding: 4px 8px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    border: 1px solid var(--accent); border-radius: 6px; background: var(--soft); color: var(--accent); font-size: 0.875rem;
  }
  .lead { background: var(--accent); color: var(--on-accent); }
  .silent { opacity: 0.4; }
  .head { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--rec); }
  ol { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
  li { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .name { color: inherit; font-weight: 600; overflow-wrap: anywhere; }
  summary { padding: 8px 0; color: var(--muted); cursor: pointer; }
  .nudges { display: grid; gap: 10px; }
  .nudges div, .nudges label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .nudges span { min-width: 4rem; color: var(--muted); font-size: 0.875rem; }
  .nudges button { padding: 6px 12px; }
  output { min-width: 3rem; text-align: center; font-variant-numeric: tabular-nums; }
  .wide { flex: 1 0 8rem; text-align: left; }
  input[type='range'] { flex: 1; max-width: 16rem; }
  select { width: 100%; }
</style>
