<script lang="ts">
  import type { Key, WrittenChord } from '../core/model'
  import { chordName, type Chord } from '../core/music/chords'
  import { distinct, handsKey, shapeFor, shapeOf } from '../core/music/shapes'
  import ChordShape from './ChordShape.svelte'

  /** Chords and key as they sound. */
  let { chords, key, capo, onstrum }: {
    chords: WrittenChord[]
    key: Key
    capo: number
    onstrum: (chord: Chord) => void
  } = $props()
</script>

<section aria-label="Chord shapes">
  <ul>
    {#each distinct(chords) as c (`${c.root} ${c.quality}`)}
      {@const shape = shapeFor(c, capo)}
      {@const name = chordName(c, key)}
      {@const hands = chordName(shapeOf(c, capo), handsKey(key, capo))}
      <li>
        <button onclick={() => onstrum(c)} aria-label="Hear {name}{capo ? `, held as ${hands}` : ''}: {shape.frets.map((f) => f ?? 'x').join(' ')}">
          <strong>{hands}</strong>
          <ChordShape {shape} />
          {#if capo}<span class="small muted">sounds {name}</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
  {#if capo}<p class="small muted">With the capo on fret {capo}. The tab and the shapes are counted from it.</p>{/if}
</section>

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 6px; }
  ul { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
  button { display: grid; justify-items: center; gap: 2px; padding: 6px 8px; font-weight: 400; }
</style>
