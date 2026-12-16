<script lang="ts">
  import { PPQ, type Key, type Tune, type WrittenChord } from '../core/model'
  import { chartLines, chordName, endOf, sameChord, type Chord } from '../core/music/chords'
  import { addChord, alternatives, chordAt, everyChord, moveChord, suggestChords, transposeChords } from '../core/music/harmony'
  import { transposeKey } from '../core/music/key'

  let { tune, songKey, transpose, beatsPerBar, chosen, hearing, onhear, onuse, onstrum, onundo }: {
    tune: Tune
    /** The key it was sung in. Chords here are as sung too, and only their names are transposed. */
    songKey: Key
    transpose: number
    beatsPerBar: number
    /** The chords already chosen, if any. */
    chosen: WrittenChord[]
    /** The name of the suggestion being tried out. */
    hearing: string | null
    onhear: (name: string, chords: WrittenChord[]) => void
    onuse: (chords: WrittenChord[]) => unknown
    /** Lets one chord be heard, given as it sounds. */
    onstrum: (chord: Chord) => void
    /** Missing when there is nothing to undo. */
    onundo?: () => void
  } = $props()

  const key = $derived(transposeKey(songKey, transpose))
  const end = $derived(endOf(tune.notes))
  const suggestions = $derived(suggestChords(tune.notes, songKey, beatsPerBar))
  const sounding = (c: Chord): Chord => transposeChords([{ tick: 0, ...c }], transpose)[0]
  const name = (c: Chord) => chordName(sounding(c), key)

  const bar = $derived(beatsPerBar * PPQ)
  const bars = $derived(Math.max(1, Math.ceil(endOf(tune.notes, chosen) / bar)))

  /** Where the chord being changed is. */
  let at = $state<number | null>(null)
  const i = $derived(chosen.findIndex((c) => c.tick === at))
  const id = (c: Chord) => `${c.root} ${c.quality}`
  /** What the chord could be instead. It is in the first list itself, wherever it came from. */
  const fitting = $derived.by(() => {
    if (i < 0) return []
    const list = alternatives(tune.notes, chosen, i, songKey)
    return list.some((c) => sameChord(c, chosen[i])) ? list : [chosen[i], ...list]
  })
  const others = $derived(everyChord(songKey).filter((c) => !fitting.some((f) => sameChord(f, c))))

  async function use(next: WrittenChord[], tick: number) {
    at = tick
    await onuse(next)
    const chord = next.find((c) => c.tick === tick)
    if (chord) onstrum(sounding(chord))
  }
  function tap(tick: number) {
    const there = chosen.find((c) => c.tick === tick)
    if (!there) void use(addChord(tune.notes, chosen, tick, songKey), tick)
    else if (at === tick) at = null
    else {
      at = tick
      onstrum(sounding(there))
    }
  }
  function swap(to: string) {
    const chord = [...fitting, ...others].find((c) => id(c) === to)
    if (chord) void use(chosen.with(i, { tick: chosen[i].tick, root: chord.root, quality: chord.quality }), chosen[i].tick)
  }
  const earlier = $derived(i < 0 ? null : moveChord(chosen, i, -PPQ, bars * bar))
  const later = $derived(i < 0 ? null : moveChord(chosen, i, PPQ, bars * bar))

  function says(tick: number): string {
    const chord = chordAt(chosen, tick)
    const what = !chord ? 'no chord' : chord.tick === tick ? name(chord) : `${name(chord)} goes on`
    return `Bar ${Math.floor(tick / bar) + 1}, beat ${(tick % bar) / PPQ + 1}: ${what}`
  }
</script>

<section aria-label="Chords">
  <div class="row">
    <h3 class="grow">{chosen.length ? 'Your chords' : 'Put in your own'}</h3>
    <button class="quiet" onclick={onundo} disabled={!onundo}>Undo</button>
    {#if chosen.length}<button class="quiet" onclick={() => onuse([])}>Remove all</button>{/if}
  </div>
  <div class="strip">
    {#each { length: bars }, b (b)}
      <div class="bar">
        {#each { length: beatsPerBar }, k (k)}
          {@const tick = b * bar + k * PPQ}
          {@const chord = chordAt(chosen, tick)}
          <button class:starts={chord?.tick === tick} aria-pressed={at === tick && i >= 0} aria-label={says(tick)} onclick={() => tap(tick)}>
            {chord && (chord.tick === tick || k === 0) ? name(chord) : '·'}
          </button>
        {/each}
      </div>
    {/each}
  </div>
  {#if i >= 0}
    <div class="row" role="toolbar" aria-label="Change the chord">
      <select aria-label="Chord" value={id(chosen[i])} onchange={(e) => swap(e.currentTarget.value)}>
        <optgroup label="Best fit first">
          {#each fitting as c (id(c))}<option value={id(c)}>{name(c)}</option>{/each}
        </optgroup>
        <optgroup label="Any other">
          {#each others as c (id(c))}<option value={id(c)}>{name(c)}</option>{/each}
        </optgroup>
      </select>
      <button aria-label="A beat earlier" disabled={!earlier} onclick={() => earlier && use(earlier, chosen[i].tick - PPQ)}>←</button>
      <button aria-label="A beat later" disabled={!later} onclick={() => later && use(later, chosen[i].tick + PPQ)}>→</button>
      <button onclick={() => onuse(chosen.toSpliced(i, 1))}>Leave it out</button>
    </div>
  {:else}
    <p class="small muted">Each box is a beat. Tap an empty one to put a chord there, or a chord to change or move it.</p>
  {/if}
  <h3>{chosen.length ? 'Other ideas' : 'Chords that could go with this'}</h3>
  <ul>
    {#each suggestions as s (s.name)}
      <li aria-label={s.name} class:hearing={hearing === s.name}>
        <div class="grow">
          <strong>{s.name}</strong> <span class="small muted">{s.about}</span>
          <p class="chart">
            {#each chartLines(transposeChords(s.chords, transpose), key, beatsPerBar, end) as bar}<span>{bar}</span>{/each}
          </p>
        </div>
        <button aria-pressed={hearing === s.name} onclick={() => onhear(s.name, s.chords)}>Hear</button>
        <button onclick={() => onuse(s.chords)}>Use</button>
      </li>
    {/each}
  </ul>
</section>

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; padding-top: 12px; border-top: 1px solid var(--line); }
  h3 { font-size: 0.9375rem; }
  h3.grow { flex-basis: 8rem; }
  ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; }
  li.hearing { border-color: var(--accent); }
  li .grow { flex-basis: 220px; }
  .chart { display: flex; flex-wrap: wrap; row-gap: 2px; margin-top: 2px; }
  .chart span { padding: 0 10px; border-right: 1px solid var(--muted); font-weight: 600; }
  .chart span:first-child { padding-left: 0; }
  .chart span:last-child { border-right: 0; }
  .strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(230px, 100%), 1fr)); gap: 8px; }
  .bar { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; border: 1px solid var(--line); border-radius: 5px; background: var(--card); }
  .bar button { min-width: 0; padding: 0; border-color: transparent; background: none; font-size: 0.8125rem; font-weight: 400; color: var(--muted); white-space: nowrap; }
  .bar button.starts { background: var(--soft); color: var(--ink); font-weight: 700; }
  .bar button[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
  select { padding-inline: 8px; }
</style>
