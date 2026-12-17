<script lang="ts">
  import { onMount } from 'svelte'
  import { toFloat } from '../core/dsp/wav'
  import { addTake, firstEdits, KIND_NAMES, newScrap, newSong, type Id, type RecordingInfo, type ScrapKind } from '../core/model'
  import { deleteRecordings, loadRecording } from '../platform/db'
  import { listenTo } from '../platform/listener'
  import { play, stop } from '../platform/player'
  import type { Made } from './session.svelte'
  import { attempt, book, changed, refresh, save, songOf, title, when } from './store.svelte'

  /**
   * `songId` and `scrapId` say where it was recorded, which is the likely place for it. `over` is what it was played over, if
   * anything, and `join` puts it there.
   */
  let { recordingId, songId, scrapId, over = null, join, onclose }: {
    recordingId: Id; songId: Id | null; scrapId: Id | null; over?: Id | null; join?: Made['join']; onclose: () => void
  } = $props()

  // Only the starting choices; the user changes them from here.
  // svelte-ignore state_referenced_locally
  const from = book.scraps.find((s) => s.id === scrapId && !s.loose)
  const under = book.scraps.find((s) => s.id === over)
  // Something played over a tune is most likely not another tune.
  let kind = $state<ScrapKind>(under ? (under.kind === 'tune' ? 'chords' : 'tune') : (from?.kind ?? 'tune'))
  /** '' for among the ideas, 'new' for a new song, or a song's id. */
  // svelte-ignore state_referenced_locally
  let place = $state<string>(from ? (songOf(from)?.id ?? '') : (songId ?? ''))
  let into = $state<Id>(from?.id ?? '')
  let name = $state('')
  let songTitle = $state(`Song, ${when(Date.now())}`)
  let playing = $state(false)
  let dialog: HTMLDialogElement

  /** Ideas of the same kind in the chosen place, which this could be another take of. */
  const matching = $derived(
    place === 'new' ? [] : book.scraps.filter((s) => !s.loose && s.kind === kind && (place ? s.songId === place : !songOf(s))),
  )

  onMount(() => {
    dialog.showModal()
    // Started now so that the sheet is likely to be ready by the time the take is filed.
    listenTo(recordingId).catch(() => {})
    return stop
  })

  const listen = () => attempt(async () => {
    if (playing) return stop()
    const r = await loadRecording(recordingId)
    if (!r) return
    playing = true
    await play([{ samples: toFloat(r.pcm), sampleRate: r.sampleRate }], () => (playing = false))
  })

  /** Where it was played over something, the two of them are what the user wants to hear next. */
  function show(elsewhere: string, scrapId: Id, versionId: Id | null = null) {
    // Asked before closing, as what this was opened with is gone after that.
    const to = join ? '#/try' : elsewhere
    join?.(scrapId, versionId)
    onclose()
    location.hash = to
  }

  /** Left for later, it is among the ideas as it is. */
  function later() {
    const loose = join && book.scraps.find((s) => s.loose && s.versions[0].recordingId === recordingId)
    if (loose) show('', loose.id)
    else onclose()
  }

  const file = () => attempt(async () => {
    const edits = firstEdits(($state.snapshot(book.recordings[recordingId]) as RecordingInfo | undefined) ?? {})
    const other = matching.find((s) => s.id === into)
    if (other) {
      const version = addTake(other, recordingId, Date.now(), edits)
      await save(other)
      return show(other.songId && place ? `#/song/${other.songId}` : `#/scrap/${other.id}`, other.id, version.id)
    }
    let songId: Id | null = place || null
    if (place === 'new') {
      const song = newSong(songTitle.trim() || 'Untitled')
      await save(song)
      songId = song.id
    }
    const scrap = newScrap(kind, recordingId, songId, name.trim(), Date.now(), edits)
    await save(scrap)
    show(songId ? `#/song/${songId}` : `#/scrap/${scrap.id}`, scrap.id)
  })

  const discard = () => attempt(async () => {
    if (!confirm('Delete this recording for good?')) return
    await deleteRecordings([recordingId])
    await refresh()
    changed()
    onclose()
  })
</script>

<dialog bind:this={dialog} onclose={later} aria-labelledby="file-heading">
  <form onsubmit={(e) => { e.preventDefault(); void file() }}>
    <div class="row">
      <h2 id="file-heading" class="grow">Got it. Where does it go?</h2>
      <button type="button" onclick={listen}>{playing ? 'Stop' : 'Play'}</button>
    </div>

    {#if join}<p class="small muted">It is put on top of {under ? `“${title(under)}”` : 'what you played it over'}, just where you played it.</p>{/if}

    <fieldset>
      <legend>What is it?</legend>
      <div class="row">
        {#each Object.entries(KIND_NAMES) as [k, label] (k)}
          <button type="button" aria-pressed={kind === k} onclick={() => { kind = k as ScrapKind; into = '' }}>{label}</button>
        {/each}
      </div>
    </fieldset>

    <label>
      Put it
      <select bind:value={place} onchange={() => (into = '')}>
        <option value="">With my ideas</option>
        {#each book.songs as s (s.id)}<option value={s.id}>In {s.title}</option>{/each}
        <option value="new">In a new song</option>
      </select>
    </label>

    {#if place === 'new'}
      <label>Song title <input class="field" bind:value={songTitle} onfocus={(e) => e.currentTarget.select()} /></label>
    {/if}

    {#if matching.length}
      <label>
        Add it as
        <select bind:value={into}>
          <option value="">A new idea</option>
          {#each matching as s (s.id)}<option value={s.id}>Another take of {title(s)}</option>{/each}
        </select>
      </label>
    {/if}

    {#if !into}
      <label>Name <input class="field" bind:value={name} placeholder="{KIND_NAMES[kind]}, {when(Date.now())}" /></label>
    {/if}

    <div class="row">
      <button class="primary grow">Keep it</button>
      <button type="button" onclick={() => dialog.close()}>Later</button>
      <button type="button" class="quiet danger" onclick={discard}>Delete</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(460px, calc(100vw - 24px)); padding: 18px; color: var(--ink); background: var(--card);
    border: 1px solid var(--line); border-top: 5px solid var(--accent); border-radius: 7px;
    box-shadow: 0 10px 36px #2b231b55;
  }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  form { display: grid; gap: 16px; }
  fieldset { margin: 0; padding: 0; border: 0; }
  legend, label { font-size: 0.875rem; color: var(--muted); }
  legend { padding: 0; margin-bottom: 4px; }
  label { display: grid; gap: 4px; }
  select, input { width: 100%; font-size: 1rem; color: var(--ink); }
</style>
