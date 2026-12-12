<script lang="ts">
  import type { Key, Tune, WrittenChord } from '../core/model'
  import { chartLines, chordName, sameChord, type Chord } from '../core/music/chords'
  import { alternatives, suggestChords, transposeChords } from '../core/music/harmony'
  import { transposeKey } from '../core/music/key'

  let { tune, songKey, transpose, beatsPerBar, chosen, hearing, onhear, onuse }: {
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
    onuse: (chords: WrittenChord[]) => void
  } = $props()

  const key = $derived(transposeKey(songKey, transpose))
  const end = $derived(Math.max(0, ...tune.notes.map((n) => n.tick + n.length)))
  const suggestions = $derived(suggestChords(tune.notes, songKey, beatsPerBar))
  const name = (c: Chord) => chordName(transposeChords([{ tick: 0, ...c }], transpose)[0], key)

  /** What each chosen chord could be instead, with itself always in the list. */
  const choices = $derived(
    chosen.map((c, i) => {
      const others = alternatives(tune.notes, chosen, i, songKey)
      return others.some((o) => sameChord(o, c)) ? others : [c, ...others]
    }),
  )

  function change(i: number, to: string) {
    const chord = choices[i].find((c) => name(c) === to)
    onuse(chord ? chosen.with(i, { tick: chosen[i].tick, root: chord.root, quality: chord.quality }) : chosen.toSpliced(i, 1))
  }
</script>

<section aria-label="Chords">
  {#if chosen.length}
    <div class="row">
      <h3 class="grow">Your chords</h3>
      <button class="quiet" onclick={() => onuse([])}>Remove the chords</button>
    </div>
    <div class="row">
      {#each chosen as c, i (c.tick)}
        <select aria-label="Chord {i + 1}" value={name(c)} onchange={(e) => change(i, e.currentTarget.value)}>
          {#each choices[i] as o (name(o))}<option>{name(o)}</option>{/each}
          <option value="">Leave out</option>
        </select>
      {/each}
    </div>
    <p class="small muted">Each list starts with what fits the notes there best.</p>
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
  ul { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 8px; }
  li.hearing { border-color: var(--accent); }
  li .grow { flex-basis: 220px; }
  .chart { display: flex; flex-wrap: wrap; row-gap: 2px; margin-top: 2px; }
  .chart span { padding: 0 10px; border-right: 1px solid var(--muted); font-weight: 600; }
  .chart span:first-child { padding-left: 0; }
  .chart span:last-child { border-right: 0; }
  select { padding-inline: 8px; }
</style>
