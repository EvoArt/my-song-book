<script lang="ts">
  import type { Key, Tune, WrittenChord } from '../core/model'
  import { chartLines, endOf, type Chord } from '../core/music/chords'
  import { alternatives, suggestChords, transposeChords } from '../core/music/harmony'
  import { transposeKey } from '../core/music/key'
  import ChordStrip from './ChordStrip.svelte'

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
</script>

<section aria-label="Chords">
  <div class="row">
    <h3 class="grow">{chosen.length ? 'Your chords' : 'Put in your own'}</h3>
    <button class="quiet" onclick={onundo} disabled={!onundo}>Undo</button>
    {#if chosen.length}<button class="quiet" onclick={() => onuse([])}>Remove all</button>{/if}
  </div>
  <ChordStrip
    chords={chosen} {songKey} {transpose} {beatsPerBar} {end} {onuse} {onstrum}
    options={(chords, i) => alternatives(tune.notes, chords, i, songKey)}
  />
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
</style>
