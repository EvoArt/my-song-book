<script lang="ts">
  import { onMount } from 'svelte'
  import { activeVersion, KIND_NAMES, type Scrap } from '../core/model'
  import { importSong } from '../platform/songfile'
  import Arrangements from './Arrangements.svelte'
  import OldIdea from './OldIdea.svelte'
  import { bringUp, digOut, recall } from './recall.svelte'
  import type { Arrangement } from '../core/arrangement'
  import { arrangementTitle, attempt, book, changed, clock, contents, hearArrangement, hearScrap, heard, refresh, scrapsIn, songOf, title, when } from './store.svelte'
  import SyncBar from './SyncBar.svelte'
  import TapeDeck from './TapeDeck.svelte'

  let { onrecord, onalong }: { onrecord: () => void; onalong: () => void } = $props()
  let picker: HTMLInputElement
  let text = $state('')
  let selected = $state('')
  /** '' for everything, 'ideas' for those in no song, or a tag. */
  let only = $state('')

  const bringIn = (files: FileList | null) => attempt(async () => {
    for (const f of files ?? []) await importSong(new Uint8Array(await f.arrayBuffer()))
    picker.value = ''
    await refresh()
    changed()
  })

  const tags = $derived([...new Set(book.scraps.flatMap((s) => s.tags))].sort())
  const scraps = $derived([...book.scraps].sort((a, b) => b.updatedAt - a.updatedAt))
  const lyrics = $derived(scraps.filter((s) => s.words.trim()))
  const tape = $derived(scraps.find((s) => s.id === (heard.id || selected)) ?? scraps[0])
  /** An arrangement playing from a list is what the deck has in it, and what its Stop stops. */
  const reel = $derived(book.arrangements.find((a) => a.id === heard.id))
  const words = (s: Scrap) => [title(s), s.words, ...s.tags, songOf(s)?.title ?? ''].join(' ').toLowerCase()
  const asked = $derived(text.trim().toLowerCase().split(/\s+/))
  const shown = $derived(
    scraps
      .filter((s) => (only === '' ? true : only === 'ideas' ? !songOf(s) : s.tags.includes(only)))
      .filter((s) => asked.every((w) => words(s).includes(w))),
  )
  const arrangements = $derived([...book.arrangements].sort((a, b) => b.createdAt - a.createdAt))
  /** Looking for something: then arrangements are found among the ideas, as well as listed on their own. */
  const looking = $derived(!!text.trim() || only !== '')
  /** An arrangement is found by its name, its song, and the names and roles of what is in it. A tag finds those with an idea that has it. */
  const arrangementWords = (a: Arrangement) => [arrangementTitle(a), contents(a), songOf(a)?.title ?? ''].join(' ').toLowerCase()
  const found = $derived(
    looking
      ? arrangements
          .filter((a) => (only === '' ? true : only === 'ideas' ? !songOf(a) : a.layout.pieces.some((p) => book.scraps.find((s) => s.id === p.scrapId)?.tags.includes(only))))
          .filter((a) => asked.every((w) => arrangementWords(a).includes(w)))
      : [],
  )
  /** Those that can be played: the sound of one may still be on its way from another device. */
  const here = $derived(book.scraps.filter((s) => book.recordings[activeVersion(s).recordingId]))
  const old = $derived(here.find((s) => s.id === recall.up?.id))
  // Also when the app is come back to, as a phone may keep it open for days.
  const remind = () => {
    if (document.visibilityState === 'visible') bringUp(here)
  }
  onMount(remind)

  const length = (s: Scrap) => {
    const r = book.recordings[activeVersion(s).recordingId]
    return r ? clock(r.length / r.sampleRate) : 'on its way'
  }

  function toggle(s: Scrap) {
    selected = s.id
    void hearScrap(s)
  }
</script>

<svelte:document onvisibilitychange={remind} />

<main>
  <header>
    <div class="brand">
      <span class="brand-mark" aria-hidden="true"><i></i><i></i></span>
      <h1>My Song Book</h1>
    </div>
    <button class="import" onclick={() => picker.click()}>Open a song file</button>
    <input bind:this={picker} type="file" accept=".zip,application/zip" multiple hidden onchange={(e) => bringIn(e.currentTarget.files)} />
  </header>

  <div class="workspace">
    <div class="column">
      <section aria-labelledby="deck-heading">
        <h2 id="deck-heading">Cassette deck</h2>
        <TapeDeck label={reel ? arrangementTitle(reel) : tape ? title(tape) : 'No tape loaded'} active={!!heard.id}>
          <button class="record-key" onclick={onrecord}><span class="dot" aria-hidden="true"></span>Record</button>
          <button class="deck-play" disabled={!tape} aria-label={heard.id ? 'Stop tape' : 'Play tape'} onclick={() => (reel ? hearArrangement(reel) : tape && toggle(tape))}>
            {#if heard.id}<span class="square" aria-hidden="true"></span>Stop{:else}<span class="triangle" aria-hidden="true"></span>Play{/if}
          </button>
          <button class="deck-along" onclick={onalong} title="Record to a click, or over an idea">Play along</button>
          <p class="hint">Hum it, strum it or tap it</p>
        </TapeDeck>
      </section>

      {#if old}<OldIdea scrap={old} scraps={here} onplay={() => toggle(old)} />{/if}

      <section aria-labelledby="ideas-heading">
        <div class="row">
          <h2 id="ideas-heading" class="grow">Ideas</h2>
          {#if here.length > 1 && !old}<button class="quiet" title="One you have not looked at for a while" onclick={() => digOut(here)}>Dig one out</button>{/if}
          {#if book.scraps.length > 1}<a class="try" href="#/try">Try some together</a>{/if}
        </div>
        {#if scraps.length}
          <div class="search">
            <input class="field find" type="search" placeholder="Find by name, words, tag or song" aria-label="Find an idea or arrangement" bind:value={text} />
          </div>
          <div class="chips" role="group" aria-label="Show">
            <button aria-pressed={only === ''} onclick={() => (only = '')}>Everything</button>
            <button aria-pressed={only === 'ideas'} onclick={() => (only = only === 'ideas' ? '' : 'ideas')}>Not in a song</button>
            {#each tags as tag (tag)}
              <button aria-pressed={only === tag} onclick={() => (only = only === tag ? '' : tag)}>{tag}</button>
            {/each}
          </div>
          {#if shown.length}
            <ul class="library">
              {#each shown as s (s.id)}
                {@const song = songOf(s)}
                <li class:playing={heard.id === s.id}>
                  <button class="play" aria-label="{heard.id === s.id ? 'Stop' : 'Play'} {title(s)}" onclick={() => toggle(s)}>
                    {#if heard.id === s.id}<span class="square"></span>{:else}<span class="triangle"></span>{/if}
                  </button>
                  <a href="#/scrap/{s.id}">
                    <span class="grow">
                      <strong>{title(s)}</strong><br />
                      <span class="muted small">
                        {s.loose ? 'Not filed yet' : song ? song.title : 'Idea'} · {KIND_NAMES[s.kind]}{#each s.tags as tag (tag)}{' · '}<span class="tag">{tag}</span>{/each}
                      </span>
                    </span>
                    <span class="reading">{length(s)}</span>
                  </a>
                </li>
              {/each}
            </ul>
          {:else if !found.length}
            <p class="empty muted">Nothing like that.</p>
          {/if}
          {#if found.length}
            <h3 class="found">Arrangements</h3>
            <Arrangements list={found} placed />
          {/if}
        {:else}
          <p class="empty muted">Nothing yet. Record an idea and it is kept here.</p>
        {/if}
      </section>
    </div>

    <div class="column">
      <section class="lyrics" aria-labelledby="lyrics-heading">
        <h2 id="lyrics-heading">Lyric scraps</h2>
        <div class="scraps">
          {#each lyrics as s (s.id)}
            <a class="paper-scrap" href="#/scrap/{s.id}">
              <span class="label-type">{title(s)}</span>
              <p>{s.words}</p>
            </a>
          {:else}
            <div class="paper-scrap blank">
              <p>Lyrics and notes from your ideas will show up here.</p>
            </div>
          {/each}
        </div>
      </section>

      <section aria-labelledby="songs-heading">
        <h2 id="songs-heading">Songs</h2>
        {#if book.songs.length}
          <ul class="library songs">
            {#each book.songs as s (s.id)}
              <li>
                <a href="#/song/{s.id}">
                  <span class="grow"><strong>{s.title}</strong><br /><span class="muted small">{scrapsIn(s.id).map(title).join(', ') || 'Empty'}</span></span>
                  <span class="reading">{when(s.updatedAt)}</span>
                </a>
              </li>
            {/each}
          </ul>
        {:else}
          <p class="empty muted">No songs yet. Glue an idea into one when it is ready.</p>
        {/if}
      </section>

      <!-- While looking for something, those found are with the ideas. -->
      {#if arrangements.length && !looking}
        <section aria-labelledby="arrangements-heading">
          <h2 id="arrangements-heading">Arrangements</h2>
          <Arrangements list={arrangements} placed />
        </section>
      {/if}
    </div>
  </div>

  <SyncBar />
</main>

<style>
  main { width: min(100% - 48px, 1152px); margin: 0 auto; padding: 26px 0 42px; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; padding-bottom: 22px; border-bottom: 1px solid var(--line); }
  .brand { display: flex; align-items: center; min-width: 0; gap: 14px; }
  h1 { font-size: clamp(2rem, 5vw, 3.45rem); letter-spacing: -0.058em; }
  .brand-mark {
    flex: none; display: flex; align-items: center; justify-content: space-evenly;
    width: 45px; height: 32px; padding: 0 4px; border: 2px solid var(--accent); border-radius: 5px;
    background: linear-gradient(transparent 25%, #ddbf9d 26% 70%, transparent 71%);
  }
  .brand-mark i { width: 9px; height: 9px; border-radius: 50%; border: 2px solid var(--accent); }
  .import { background: transparent; }
  .workspace { display: grid; grid-template-columns: minmax(0, 1.57fr) minmax(0, 1fr); gap: clamp(27px, 4vw, 56px); margin: 25px 0 31px; align-items: start; }
  .column { display: grid; grid-template-columns: minmax(0, 1fr); gap: 25px; }
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 11px; }
  h2 { font-size: clamp(1.35rem, 2.4vw, 1.75rem); letter-spacing: -0.035em; }
  .record-key, .deck-play, .deck-along { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-width: 86px; min-height: 44px; }
  .dot { width: 9px; height: 9px; background: #ffbf9e; border-radius: 50%; }
  .hint { color: #dbccb3; margin-left: auto; font-size: 0.82rem; }
  .search { position: relative; }
  .search::before {
    position: absolute; top: 12px; left: 13px; width: 11px; height: 11px;
    border: 1.5px solid var(--muted); border-radius: 50%; content: ''; pointer-events: none;
  }
  .search::after {
    position: absolute; top: 23px; left: 23px; width: 6px; height: 1.5px;
    transform: rotate(45deg); background: var(--muted); content: ''; pointer-events: none;
  }
  .find { width: 100%; padding-left: 34px; }
  .try { padding: 8px 0; color: var(--accent); }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; }
  .chips button { min-height: 33px; padding: 3px 11px; border-radius: 4px; font-size: 0.84rem; overflow-wrap: anywhere; }
  .library { list-style: none; margin: 0; padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 6px; background: var(--card); }
  li { display: flex; align-items: center; }
  li + li { border-top: 1px solid var(--line); }
  li a { display: flex; flex: 1; min-width: 0; align-items: center; gap: 11px; min-height: 59px; padding: 7px 12px; color: inherit; text-decoration: none; overflow-wrap: anywhere; }
  li a:focus-visible, .play:focus-visible { outline-offset: -3px; }
  li:hover, li.playing { background: #f4e8d7; }
  .reading { color: var(--muted); font: 0.72rem/1.3 var(--mono); text-align: right; }
  .play { flex: none; width: 44px; height: 44px; margin-left: 8px; padding: 0; display: grid; place-items: center; color: var(--accent); }
  .triangle { width: 0; height: 0; margin-left: 2px; border-style: solid; border-width: 6px 0 6px 9px; border-color: transparent transparent transparent currentColor; }
  .square { width: 10px; height: 10px; background: currentColor; }
  .tag { color: var(--accent); }
  .found { margin-top: 6px; font-size: 1.05rem; }
  .empty { border: 1px dashed #c7b69c; background: #fbf5e96b; border-radius: 6px; padding: 17px 14px; font-size: 0.875rem; }
  .scraps { display: grid; gap: 20px; padding: 13px 9px 9px; }
  .paper-scrap { display: block; transform: rotate(-1.5deg); text-decoration: none; }
  .paper-scrap:nth-child(even) { --paper: #f4decd; transform: rotate(1deg); }
  .paper-scrap .label-type { display: block; color: #704a30; overflow-wrap: anywhere; }
  .paper-scrap p {
    margin-top: 8px; line-height: 28px; font-family: var(--hand); font-size: 1rem;
    white-space: pre-wrap; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; line-clamp: 6; overflow: hidden;
  }
  .paper-scrap:hover .label-type { text-decoration: underline; }
  .blank { min-height: 164px; display: grid; align-content: center; }
  .blank p { max-width: 26ch; margin: 0 0 0 3px; }

  @media (max-width: 730px) {
    main { width: min(100% - 32px, 530px); padding-top: 16px; }
    header { padding-bottom: 14px; }
    .workspace { grid-template-columns: minmax(0, 1fr); gap: 22px; margin-top: 19px; }
    .column { gap: 22px; }
  }
  @media (max-width: 375px) {
    .brand { gap: 9px; }
    .brand-mark { width: 36px; height: 27px; }
    .hint { margin-left: 0; width: 100%; }
  }
</style>
