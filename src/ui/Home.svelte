<script lang="ts">
  import { activeVersion, KIND_NAMES, type Scrap } from '../core/model'
  import { importSong } from '../platform/songfile'
  import { attempt, book, changed, clock, hearScrap, heard, refresh, scrapsIn, songOf, title, when } from './store.svelte'
  import SyncBar from './SyncBar.svelte'

  let { onrecord }: { onrecord: () => void } = $props()
  let picker: HTMLInputElement
  let text = $state('')
  /** '' for everything, 'ideas' for those in no song, or a tag. */
  let only = $state('')

  const bringIn = (files: FileList | null) => attempt(async () => {
    for (const f of files ?? []) await importSong(new Uint8Array(await f.arrayBuffer()))
    picker.value = ''
    await refresh()
    changed()
  })

  const tags = $derived([...new Set(book.scraps.flatMap((s) => s.tags))].sort())
  const words = (s: Scrap) => [title(s), s.words, ...s.tags, songOf(s)?.title ?? ''].join(' ').toLowerCase()
  const shown = $derived(
    book.scraps
      .filter((s) => (only === '' ? true : only === 'ideas' ? !songOf(s) : s.tags.includes(only)))
      .filter((s) => text.trim().toLowerCase().split(/\s+/).every((w) => words(s).includes(w)))
      .sort((a, b) => b.updatedAt - a.updatedAt),
  )
  const length = (s: Scrap) => {
    const r = book.recordings[activeVersion(s).recordingId]
    return r ? clock(r.length / r.sampleRate) : 'on its way'
  }
</script>

<main>
  <header class="row">
    <h1 class="grow">My Song Book</h1>
    <button onclick={() => picker.click()}>Open a song file</button>
    <input bind:this={picker} type="file" accept=".zip,application/zip" multiple hidden onchange={(e) => bringIn(e.currentTarget.files)} />
  </header>

  <div class="capture">
    <button class="record" onclick={onrecord} aria-label="Record"><span></span></button>
    <p class="muted">Hum it, strum it or tap it</p>
  </div>

  <section aria-labelledby="ideas-heading">
    <div class="row">
      <h2 id="ideas-heading" class="grow">Ideas</h2>
      {#if book.scraps.length > 1}<a class="try" href="#/try">Try some together</a>{/if}
    </div>
    {#if book.scraps.length}
      <input class="field find" type="search" placeholder="Find by name, words, tag or song" aria-label="Find an idea" bind:value={text} />
      <div class="chips" role="group" aria-label="Show">
        <button aria-pressed={only === ''} onclick={() => (only = '')}>Everything</button>
        <button aria-pressed={only === 'ideas'} onclick={() => (only = only === 'ideas' ? '' : 'ideas')}>Not in a song</button>
        {#each tags as tag (tag)}
          <button aria-pressed={only === tag} onclick={() => (only = only === tag ? '' : tag)}>{tag}</button>
        {/each}
      </div>
      {#if shown.length}
        <ul>
          {#each shown as s (s.id)}
            {@const song = songOf(s)}
            <li>
              <button class="play" aria-label="{heard.id === s.id ? 'Stop' : 'Play'} {title(s)}" onclick={() => hearScrap(s)}>
                {#if heard.id === s.id}<span class="square"></span>{:else}<span class="triangle"></span>{/if}
              </button>
              <a href="#/scrap/{s.id}">
                <span class="grow">
                  {title(s)}<br />
                  <span class="muted small">
                    {s.loose ? 'Not filed yet' : song ? song.title : 'Idea'} · {KIND_NAMES[s.kind]}{#each s.tags as tag (tag)}{' · '}<span class="tag">{tag}</span>{/each}
                  </span>
                </span>
                <span class="muted small">{length(s)}</span>
              </a>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">Nothing like that.</p>
      {/if}
    {:else}
      <p class="muted">Nothing yet. Record an idea and it is kept here.</p>
    {/if}
  </section>

  <section>
    <h2>Songs</h2>
    {#if book.songs.length}
      <ul>
        {#each book.songs as s (s.id)}
          <li>
            <a href="#/song/{s.id}">
              <span class="grow">{s.title}<br /><span class="muted small">{scrapsIn(s.id).map(title).join(', ') || 'Empty'}</span></span>
              <span class="muted small">{when(s.updatedAt)}</span>
            </a>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">No songs yet. Glue an idea into one when it is ready.</p>
    {/if}
  </section>

  <SyncBar />
</main>

<style>
  main { max-width: 680px; margin: 0 auto; padding: 16px 16px 48px; display: grid; grid-template-columns: minmax(0, 1fr); gap: 28px; }
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .capture { display: grid; justify-items: center; gap: 12px; padding: 20px 0 4px; }
  .record { width: 148px; height: 148px; border-radius: 50%; border: 6px solid var(--rec); background: none; display: grid; place-items: center; }
  .record span { width: 108px; height: 108px; border-radius: 50%; background: var(--rec); transition: transform 0.12s; }
  .record:hover:not(:disabled) { border-color: var(--rec); }
  .record:active span { transform: scale(0.92); }
  .find { width: 100%; }
  .try { padding: 8px 0; color: var(--accent); }
  .chips { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px; }
  .chips button { flex: none; min-height: 34px; padding: 4px 12px; border-radius: 17px; font-size: 0.875rem; }
  ul { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: var(--card); }
  li { display: flex; align-items: center; }
  li + li { border-top: 1px solid var(--line); }
  li a {
    display: flex; flex: 1; min-width: 0; align-items: center; gap: 12px; min-height: 56px; padding: 8px 14px;
    color: inherit; text-decoration: none; overflow-wrap: anywhere;
  }
  li a:hover { background: var(--soft); }
  .play { flex: none; width: 44px; height: 44px; min-height: 0; margin-left: 8px; padding: 0; border-radius: 50%; display: grid; place-items: center; }
  .triangle { width: 0; height: 0; margin-left: 3px; border-style: solid; border-width: 8px 0 8px 13px; border-color: transparent transparent transparent var(--accent); }
  .square { width: 12px; height: 12px; background: var(--accent); }
  .tag { color: var(--accent); }
</style>
