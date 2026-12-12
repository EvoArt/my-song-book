<script lang="ts">
  import { renderLine } from '../core/dsp/synth'
  import { toFloat } from '../core/dsp/wav'
  import { activeVersion, copyVersion, PPQ, removeVersion, type Edits, type Part, type Song, type Version } from '../core/model'
  import { keyName, transposeKey } from '../core/music/key'
  import { tickAt, timeAt } from '../core/music/rhythm'
  import { toAlphaTex } from '../core/music/score'
  import { sheetFor, write, type Listening } from '../core/transcribe'
  import { loadRecording } from '../platform/db'
  import { listenTo } from '../platform/listener'
  import { play, stop, type Layer } from '../platform/player'
  import { attempt, save } from './store.svelte'

  let { song, part }: { song: Song; part: Part } = $props()

  type Source = 'take' | 'tune' | 'both'

  const version = $derived(activeVersion(part))
  const recordingId = $derived(version.recordingId)
  let listening = $state.raw<Listening | null>(null)
  let problem = $state('')
  /** A phone starts with just the playback; the music and the corrections are there when asked for. */
  const roomy = matchMedia('(min-width: 800px)').matches
  let showSheet = $state(roomy)
  let editing = $state(roomy)
  let playing = $state<Source | null>(null)
  let tick = $state<number | null>(null)

  $effect(() => {
    if (part.kind !== 'tune') return
    const id = recordingId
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

  const written = $derived(listening && write(listening, song.beatsPerBar, version.edits))
  const sheet = $derived(written && sheetFor(song, version.edits, written))
  const tempo = $derived(song.tempo ?? written?.tempo ?? 100)
  const tex = $derived(
    sheet && toAlphaTex(sheet.notes, { title: song.title, key: sheet.key, tempo, beatsPerBar: song.beatsPerBar }),
  )
  /** The likeliest few, always including the one in use. */
  const keys = $derived.by(() => {
    if (!written || !sheet) return []
    const list = written.keys.slice(0, 5).map((k) => transposeKey(k.key, song.transpose))
    return list.some((k) => keyName(k) === keyName(sheet.key)) ? list : [sheet.key, ...list]
  })
  const octaves = $derived(sheet ? (sheet.moved - song.transpose) / 12 : 0)

  const change = (work: () => void) =>
    attempt(async () => {
      stop()
      work()
      await save(song)
    })
  const edit = (edits: Partial<Edits>) => change(() => Object.assign(version.edits, edits))
  const duplicate = () => change(() => copyVersion(song, part, $state.snapshot(version) as Version))

  function chooseKey(name: string) {
    const key = keys.find((k) => keyName(k) === name)
    // Stored as sung, so that transposing afterwards still starts from the right place.
    if (key) void change(() => (song.key = transposeKey(key, -song.transpose)))
  }

  const start = (what: Source) =>
    attempt(async () => {
      const again = playing === what
      stop()
      if (again) return
      const layers: Layer[] = []
      let place: (seconds: number) => number | null = () => null

      if (what !== 'tune') {
        const r = await loadRecording(recordingId)
        if (!r) throw new Error('The recording is missing.')
        layers.push({ samples: toFloat(r.pcm), sampleRate: r.sampleRate, gain: what === 'both' ? 0.8 : 1 })
        if (written?.notes.length) place = (s) => tickAt(written.beats, written.tempo, s)
      }
      if (what === 'both' && written) {
        // To check the page against the voice: at the pitch, tuning and timing it was sung with.
        const notes = written.notes.map((n, i) => ({
          start: written.heard[i].start,
          end: timeAt(written.beats, written.tempo, n.tick + n.length),
          midi: n.pitch + written.tuning / 100,
        }))
        layers.push({ samples: renderLine(notes, 44100), sampleRate: 44100, gain: 0.6 })
      }
      if (what === 'tune' && sheet) {
        const seconds = (ticks: number) => (ticks * 60) / (tempo * PPQ)
        const first = sheet.notes[0]?.tick ?? 0
        const notes = sheet.notes.map((n) => ({
          start: seconds(n.tick - first),
          end: seconds(n.tick - first + n.length),
          midi: n.pitch,
        }))
        layers.push({ samples: renderLine(notes, 44100), sampleRate: 44100 })
        place = (s) => first + (s * tempo * PPQ) / 60
      }

      playing = what
      const { position } = await play(layers, () => {
        playing = null
        tick = null
      })
      const follow = () => {
        if (playing !== what) return
        const at = place(position())
        tick = at !== null && at >= 0 ? at : null
        requestAnimationFrame(follow)
      }
      follow()
    })
</script>

<section class="card" aria-label={part.name}>
  <div class="row">
    <h2 class="grow">{part.name}</h2>
    <select
      aria-label="Version of {part.name}"
      value={version.id}
      onchange={(e) => {
        const id = e.currentTarget.value
        void change(() => (part.activeVersionId = id))
      }}
    >
      {#each part.versions as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
    </select>
    {#if editing}
      <button onclick={duplicate} title="Another version of the same recording, to change separately">Duplicate</button>
      <button class="quiet" onclick={() => change(() => removeVersion(song, part, version.id))} title="Its recording goes to Loose takes">Remove</button>
    {/if}
  </div>

  <div class="row">
    <button class="primary" onclick={() => start('take')}>{playing === 'take' ? 'Stop' : 'Play recording'}</button>
    {#if sheet?.notes.length}
      <button onclick={() => start('tune')}>{playing === 'tune' ? 'Stop' : 'Play written tune'}</button>
      {#if editing}
        <button onclick={() => start('both')} title="Both together, at the pitch you sang, to check the notes">
          {playing === 'both' ? 'Stop' : 'Play both'}
        </button>
      {/if}
      <button aria-pressed={showSheet} onclick={() => (showSheet = !showSheet)}>Music</button>
    {/if}
    <button aria-pressed={editing} onclick={() => (editing = !editing)}>Edit</button>
  </div>

  {#if part.kind !== 'tune'}
    <p class="muted small">
      {part.kind === 'chords' ? 'Chords are not written out yet.' : 'Beats are not turned into drums yet.'}
      The recording is kept and can be played.
    </p>
  {:else if problem}
    <p class="warn" role="alert">This take could not be read: {problem}</p>
  {:else if !written || !sheet || !tex}
    <p class="muted">Listening for the tune…</p>
  {:else if !sheet.notes.length}
    <p class="warn">No tune could be made out in this take. It may be very quiet, or have several notes sounding at once.</p>
  {:else}
    {#if editing}
      <div class="settings">
        <div>
          <span>Key</span>
          <select aria-label="Key" value={keyName(sheet.key)} onchange={(e) => chooseKey(e.currentTarget.value)}>
            {#each keys as k (keyName(k))}<option>{keyName(k)}</option>{/each}
          </select>
        </div>
        <div>
          <span>Transpose</span>
          <button aria-label="Down a semitone" onclick={() => change(() => (song.transpose -= 1))}>−</button>
          <output aria-label="Semitones moved">{song.transpose > 0 ? '+' : ''}{song.transpose}</output>
          <button aria-label="Up a semitone" onclick={() => change(() => (song.transpose += 1))}>+</button>
        </div>
        <div>
          <span>Octave</span>
          <button aria-label="Down an octave" onclick={() => edit({ octave: (version.edits.octave ?? 0) - 1 })}>−</button>
          <button aria-label="Up an octave" onclick={() => edit({ octave: (version.edits.octave ?? 0) + 1 })}>+</button>
        </div>
        <div>
          <span>Beats in a bar</span>
          {#each [3, 4] as n (n)}
            <button aria-pressed={song.beatsPerBar === n} onclick={() => change(() => (song.beatsPerBar = n))}>{n}</button>
          {/each}
        </div>
        <div>
          <span>Heard at {Math.round(written.tempo)} bpm</span>
          <button onclick={() => edit({ tempo: written.tempo / 2 })} disabled={written.tempo < 60}>Half</button>
          <button onclick={() => edit({ tempo: written.tempo * 2 })} disabled={written.tempo > 160}>Double</button>
        </div>
        <div>
          <span>Bar line</span>
          <button aria-label="Start a beat earlier in the bar" onclick={() => edit({ barShift: (version.edits.barShift ?? 0) - 1 })}>←</button>
          <button aria-label="Start a beat later in the bar" onclick={() => edit({ barShift: (version.edits.barShift ?? 0) + 1 })}>→</button>
        </div>
      </div>
    {/if}
    {#if showSheet}
      {#await import('./Sheet.svelte')}
        <p class="muted">Drawing the music…</p>
      {:then { default: Sheet }}
        <Sheet {tex} {tick} />
      {:catch}
        <p class="warn" role="alert">The music could not be loaded. Check the connection and reload.</p>
      {/await}
      <p class="muted small">
        {sheet.notes.length} notes.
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
  {/if}
</section>

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .settings { display: flex; flex-wrap: wrap; gap: 10px 22px; padding: 10px 0; border-block: 1px solid var(--line); }
  .settings div { display: flex; align-items: center; gap: 6px; }
  .settings span { font-size: 0.875rem; color: var(--muted); margin-right: 2px; }
  .settings button { min-width: 40px; padding-inline: 10px; }
  output { min-width: 2.2ch; text-align: center; font-variant-numeric: tabular-nums; }
</style>
