<script lang="ts">
  import { onMount } from 'svelte'
  import type { Id } from '../core/model'
  import { keepStorage } from '../platform/db'
  import { stop } from '../platform/player'
  import Along from './Along.svelte'
  import type { Made, Session } from './session.svelte'
  import FileTake from './FileTake.svelte'
  import Home from './Home.svelte'
  import Record from './Record.svelte'
  import ScrapPage from './ScrapPage.svelte'
  import SongPage from './SongPage.svelte'
  import TryPage from './TryPage.svelte'
  import { attempt, book, changed, refresh } from './store.svelte'
  import { holdSync, startSync } from './sync.svelte'

  let hash = $state(location.hash)
  /** Where the microphone was opened from, while it is open: the likely place for the take. */
  type From = { songId: Id | null; scrapId: Id | null }
  let recording = $state.raw<(From & { session: Session | null }) | null>(null)
  let filing = $state.raw<(From & { recordingId: Id; over: Id | null; join?: Made['join'] }) | null>(null)
  /** Choosing what to play along with, and what is offered first. */
  let choosing = $state.raw<(From & { first: string }) | null>(null)

  const song = $derived(book.songs.find((s) => hash === `#/song/${s.id}`))
  const scrap = $derived(book.scraps.find((s) => hash === `#/scrap/${s.id}`))

  onMount(() => {
    void keepStorage()
    let stopSync = () => {}
    void attempt(async () => {
      await refresh()
      stopSync = startSync()
    })
    return () => stopSync()
  })

  function record({ songId, scrapId }: From, session: Session | null = null) {
    stop()
    holdSync(true)
    choosing = null
    recording = { songId, scrapId, session }
  }

  /** `first` is a scrap's id, 'bench' for what is being tried together, or 'click'. */
  function along(from: From, first = 'click') {
    stop()
    choosing = { ...from, first }
  }

  async function recorded(recordingId: Id | null, join?: Made['join']) {
    const { songId, scrapId, session } = recording ?? { songId: null, scrapId: null, session: null }
    recording = null
    await attempt(refresh)
    if (recordingId) changed()
    holdSync(false)
    if (recordingId) filing = { songId, scrapId, recordingId, over: session?.over?.id ?? null, join }
  }
</script>

<svelte:window onhashchange={() => { stop(); hash = location.hash }} />

{#if book.message}
  <div class="message" role="alert">
    <span class="grow">{book.message}</span>
    <button class="quiet" onclick={() => (book.message = '')}>Close</button>
  </div>
{/if}

{#if !book.ready}
  <p class="muted loading">Opening…</p>
{:else if song}
  {#key song.id}
    <SongPage {song} onrecord={() => record({ songId: song.id, scrapId: null })} onalong={() => along({ songId: song.id, scrapId: null })} />
  {/key}
{:else if scrap}
  {#key scrap.id}
    {@const from = { songId: scrap.songId, scrapId: scrap.loose ? null : scrap.id }}
    <ScrapPage {scrap} onrecord={() => record(from)} onalong={() => along({ songId: scrap.songId, scrapId: null }, scrap.id)} />
  {/key}
{:else if hash === '#/try'}
  <TryPage onalong={() => along({ songId: null, scrapId: null }, 'bench')} />
{:else}
  <Home onrecord={() => record({ songId: null, scrapId: null })} onalong={() => along({ songId: null, scrapId: null })} />
{/if}

{#if choosing}<Along first={choosing.first} onstart={(session) => record(choosing!, session)} onclose={() => (choosing = null)} />{/if}
{#if recording}<Record session={recording.session} ondone={recorded} />{/if}
{#if filing}<FileTake {...filing} onclose={() => (filing = null)} />{/if}

<style>
  .loading { padding: 40px 16px; text-align: center; }
  .message {
    position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px;
    padding: 8px 16px; background: var(--card); border-bottom: 2px solid var(--rec);
  }
</style>
