<script lang="ts">
  import type { Arrangement } from '../core/arrangement'
  import { arrangementTitle, contents, hearArrangement, heard, songOf } from './store.svelte'
  import { open } from './trial.svelte'

  /**
   * `placed`: say which song each is with, where that is not plain from the page. `onopen` is called before one is opened
   * or played, for a page that is playing something of its own.
   */
  let { list, placed = false, onopen = () => {} }: { list: Arrangement[]; placed?: boolean; onopen?: () => void } = $props()

  function show(a: Arrangement) {
    onopen()
    open(a)
    scrollTo(0, 0)
  }

  function hear(a: Arrangement) {
    if (heard.id !== a.id) onopen()
    void hearArrangement(a)
  }
</script>

<ul>
  {#each list as a (a.id)}
    {@const song = placed ? songOf(a) : undefined}
    {@const name = arrangementTitle(a)}
    <li class:playing={heard.id === a.id}>
      <button class="play" aria-label="{heard.id === a.id ? 'Stop' : 'Play'} {name}" onclick={() => hear(a)}>
        {#if heard.id === a.id}<span class="square"></span>{:else}<span class="triangle"></span>{/if}
      </button>
      <a href="#/try" onclick={() => show(a)}>
        <strong>{name}</strong>
        <span class="muted small">{song ? `${song.title} · ` : ''}{contents(a)}</span>
      </a>
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0; padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 6px; background: var(--card); }
  li { display: flex; align-items: center; }
  li + li { border-top: 1px solid var(--line); }
  li:hover, li.playing { background: #f4e8d7; }
  a { display: grid; flex: 1; min-width: 0; align-content: center; min-height: 59px; padding: 7px 12px; color: inherit; text-decoration: none; overflow-wrap: anywhere; }
  a:focus-visible, .play:focus-visible { outline-offset: -3px; }
  .play { flex: none; width: 44px; height: 44px; margin-left: 8px; padding: 0; display: grid; place-items: center; color: var(--accent); }
  .triangle { width: 0; height: 0; margin-left: 2px; border-style: solid; border-width: 6px 0 6px 9px; border-color: transparent transparent transparent currentColor; }
  .square { width: 10px; height: 10px; background: currentColor; }
</style>
