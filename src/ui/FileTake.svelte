<script lang="ts">
  import { onMount } from 'svelte'
  import { toFloat } from '../core/dsp/wav'
  import { addTake, KIND_NAMES, newScrap, newSong, type Id, type ScrapKind } from '../core/model'
  import { deleteRecordings, loadRecording } from '../platform/db'
  import { listenTo } from '../platform/listener'
  import { play, stop } from '../platform/player'
  import { attempt, book, changed, refresh, save, songOf, title, when } from './store.svelte'

  /** `songId` and `scrapId` say where it was recorded, which is the likely place for it. */
  let { recordingId, songId, scrapId, onclose }: { recordingId: Id; songId: Id | null; scrapId: Id | null; onclose: () => void } = $props()

  // Only the starting choices; the user changes them from here.
  // svelte-ignore state_referenced_locally
  const from = book.scraps.find((s) => s.id === scrapId && !s.loose)
  let kind = $state<ScrapKind>(from?.kind ?? 'tune')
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

  const file = () => attempt(async () => {
    const other = matching.find((s) => s.id === into)
    if (other) {
      addTake(other, recordingId)
      await save(other)
      onclose()
      location.hash = other.songId && place ? `#/song/${other.songId}` : `#/scrap/${other.id}`
      return
    }
    let songId: Id | null = place || null
    if (place === 'new') {
      const song = newSong(songTitle.trim() || 'Untitled')
      await save(song)
      songId = song.id
    }
    const scrap = newScrap(kind, recordingId, songId, name.trim())
    await save(scrap)
    onclose()
    location.hash = songId ? `#/song/${songId}` : `#/scrap/${scrap.id}`
  })

  const discard = () => attempt(async () => {
    if (!confirm('Delete this recording for good?')) return
    await deleteRecordings([recordingId])
    await refresh()
    changed()
    onclose()
  })
</script>

<dialog bind:this={dialog} {onclose} aria-labelledby="file-heading">
  <form onsubmit={(e) => { e.preventDefault(); void file() }}>
    <div class="row">
      <h2 id="file-heading" class="grow">Got it. Where does it go?</h2>
      <button type="button" onclick={listen}>{playing ? 'Stop' : 'Play'}</button>
    </div>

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
