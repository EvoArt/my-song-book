<script lang="ts">
  import { PPQ, type Key, type WrittenChord } from '../core/model'
  import { chordName, endOf, sameChord, type Chord } from '../core/music/chords'
  import { addChord, chordAt, everyChord, moveChord, transposeChords } from '../core/music/harmony'
  import { transposeKey } from '../core/music/key'

  /** A chart to change by hand: a box for each beat. Chords here are as played, and only their names are transposed. */
  let { chords, songKey, transpose, beatsPerBar, end, tick = null, options, onuse, onstrum }: {
    chords: WrittenChord[]
    /** The key it was sung or played in. */
    songKey: Key
    transpose: number
    beatsPerBar: number
    /** Where the music is over. A chord may be put as far as the end of that bar. */
    end: number
    /** Where playback has got to, if it is to be shown here. */
    tick?: number | null
    /** What chord `i` could be instead, best first. */
    options: (chords: WrittenChord[], i: number) => Chord[]
    onuse: (chords: WrittenChord[]) => unknown
    /** Lets one chord be heard, given as it sounds. */
    onstrum: (chord: Chord) => void
  } = $props()

  const key = $derived(transposeKey(songKey, transpose))
  const sounding = (c: Chord): Chord => transposeChords([{ tick: 0, ...c }], transpose)[0]
  const name = (c: Chord) => chordName(sounding(c), key)

  const bar = $derived(beatsPerBar * PPQ)
  const bars = $derived(Math.max(1, Math.ceil(Math.max(end, endOf([], chords)) / bar)))

  /** Where the chord being changed is. */
  let at = $state<number | null>(null)
  const i = $derived(chords.findIndex((c) => c.tick === at))
  const id = (c: Chord) => `${c.root} ${c.quality}`
  /** What the chord could be instead. It is in the first list itself, wherever it came from. */
  const fitting = $derived.by(() => {
    if (i < 0) return []
    const list = options(chords, i)
    return list.some((c) => sameChord(c, chords[i])) ? list : [chords[i], ...list]
  })
  const others = $derived(everyChord(songKey).filter((c) => !fitting.some((f) => sameChord(f, c))))

  async function use(next: WrittenChord[], place: number) {
    at = place
    await onuse(next)
    const chord = next.find((c) => c.tick === place)
    if (chord) onstrum(sounding(chord))
  }
  function tap(place: number) {
    const there = chords.find((c) => c.tick === place)
    if (!there) void use(addChord(chords, place, options), place)
    else if (at === place) at = null
    else {
      at = place
      onstrum(sounding(there))
    }
  }
  function swap(to: string) {
    const chord = [...fitting, ...others].find((c) => id(c) === to)
    if (chord) void use(chords.with(i, { tick: chords[i].tick, root: chord.root, quality: chord.quality }), chords[i].tick)
  }
  const earlier = $derived(i < 0 ? null : moveChord(chords, i, -PPQ, bars * bar))
  const later = $derived(i < 0 ? null : moveChord(chords, i, PPQ, bars * bar))

  function says(place: number): string {
    const chord = chordAt(chords, place)
    const what = !chord ? 'no chord' : chord.tick === place ? name(chord) : `${name(chord)} goes on`
    return `Bar ${Math.floor(place / bar) + 1}, beat ${(place % bar) / PPQ + 1}: ${what}`
  }
</script>

<div class="strip">
  {#each { length: bars }, b (b)}
    <div class="bar">
      {#each { length: beatsPerBar }, k (k)}
        {@const place = b * bar + k * PPQ}
        {@const chord = chordAt(chords, place)}
        <button class:starts={chord?.tick === place} class:now={tick !== null && tick >= place && tick < place + PPQ} aria-pressed={at === place && i >= 0} aria-label={says(place)} onclick={() => tap(place)}>
          {chord && (chord.tick === place || k === 0) ? name(chord) : '·'}
        </button>
      {/each}
    </div>
  {/each}
</div>
{#if i >= 0}
  <div class="row tools" role="toolbar" aria-label="Change the chord">
    <select aria-label="Chord" value={id(chords[i])} onchange={(e) => swap(e.currentTarget.value)}>
      <optgroup label="Best fit first">
        {#each fitting as c (id(c))}<option value={id(c)}>{name(c)}</option>{/each}
      </optgroup>
      <optgroup label="Any other">
        {#each others as c (id(c))}<option value={id(c)}>{name(c)}</option>{/each}
      </optgroup>
    </select>
    <button aria-label="A beat earlier" disabled={!earlier} onclick={() => earlier && use(earlier, chords[i].tick - PPQ)}>←</button>
    <button aria-label="A beat later" disabled={!later} onclick={() => later && use(later, chords[i].tick + PPQ)}>→</button>
    <button onclick={() => onuse(chords.toSpliced(i, 1))}>Leave it out</button>
  </div>
{:else}
  <p class="small muted">Each box is a beat. Tap an empty one to put a chord there, or a chord to change or move it.</p>
{/if}

<style>
  .strip { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(230px, 100%), 1fr)); gap: 8px; }
  .bar { display: grid; grid-auto-columns: minmax(0, 1fr); grid-auto-flow: column; border: 1px solid var(--line); border-radius: 5px; background: var(--card); }
  .bar button { min-width: 0; padding: 0; border-color: transparent; background: none; font-size: 0.8125rem; font-weight: 400; color: var(--muted); white-space: nowrap; }
  .bar button.starts { background: var(--soft); color: var(--ink); font-weight: 700; }
  .bar button.now { box-shadow: inset 0 -4px var(--accent); }
  .bar button[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
  /* A long chart is taller than a phone, and these must be in reach of the chord that was tapped. */
  .tools { position: sticky; bottom: 0; z-index: 1; padding-block: 8px; background: var(--card); }
  select { padding-inline: 8px; }
</style>
