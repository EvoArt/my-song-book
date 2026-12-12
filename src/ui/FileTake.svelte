<script lang="ts">
  import { onMount } from 'svelte'
  import { toFloat } from '../core/dsp/wav'
  import { addPart, addTake, newSong, PART_NAMES, type Id, type PartKind, type Song } from '../core/model'
  import { deleteRecordings, loadRecording } from '../platform/db'
  import { listenTo } from '../platform/listener'
  import { play, stop } from '../platform/player'
  import { attempt, book, changed, refresh, save, when } from './store.svelte'

  let { recordingId, songId, onclose }: { recordingId: Id; songId: Id | null; onclose: () => void } = $props()

  // Only the starting choice; the user changes it from here.
  // svelte-ignore state_referenced_locally
  let target = $state<Id>(songId ?? '')
  let kind = $state<PartKind>('tune')
  let partId = $state<Id>('')
  let title = $state(`Idea, ${when(Date.now())}`)
  let playing = $state(false)
  let dialog: HTMLDialogElement

  const song = $derived(book.songs.find((s) => s.id === target))
  const matching = $derived(song?.parts.filter((p) => p.kind === kind) ?? [])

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
    let into: Song
    if (song) into = song
    else {
      book.songs.unshift(newSong(title.trim() || 'Untitled'))
      into = book.songs[0]
    }
    const part = matching.find((p) => p.id === partId)
    if (part) addTake(into, part, recordingId)
    else addPart(into, kind, recordingId)
    await save(into)
    onclose()
    location.hash = `#/song/${into.id}`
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
        {#each Object.entries(PART_NAMES) as [k, name] (k)}
          <button type="button" aria-pressed={kind === k} onclick={() => { kind = k as PartKind; partId = '' }}>{name}</button>
        {/each}
      </div>
    </fieldset>

    <label>
      Song
      <select bind:value={target} onchange={() => (partId = '')}>
        <option value="">A new song</option>
        {#each book.songs as s (s.id)}<option value={s.id}>{s.title}</option>{/each}
      </select>
    </label>

    {#if !song}
      <label>Title <input class="field" bind:value={title} onfocus={(e) => e.currentTarget.select()} /></label>
    {:else if matching.length}
      <label>
        Add it as
        <select bind:value={partId}>
          <option value="">A new part</option>
          {#each matching as p (p.id)}<option value={p.id}>Another version of {p.name}</option>{/each}
        </select>
      </label>
    {/if}

    <div class="row">
      <button class="primary grow">{song ? 'Add to song' : 'Start the song'}</button>
      <button type="button" onclick={() => dialog.close()}>Later</button>
      <button type="button" class="quiet danger" onclick={discard}>Delete</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(460px, calc(100vw - 24px)); padding: 18px; color: var(--ink); background: var(--card);
    border: 1px solid var(--line); border-radius: 14px;
  }
  dialog::backdrop { background: rgb(0 0 0 / 0.45); }
  form { display: grid; gap: 16px; }
  fieldset { margin: 0; padding: 0; border: 0; }
  legend, label { font-size: 0.875rem; color: var(--muted); }
  legend { padding: 0; margin-bottom: 4px; }
  label { display: grid; gap: 4px; }
  select, input { width: 100%; font-size: 1rem; color: var(--ink); }
</style>
