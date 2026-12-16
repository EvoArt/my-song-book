<script lang="ts">
  import type { Arrangement } from '../core/arrangement'
  import { arrangementTitle, contents, songOf } from './store.svelte'
  import { open } from './trial.svelte'

  /** `placed`: say which song each is with, where that is not plain from the page. */
  let { list, placed = false, onopen = () => {} }: { list: Arrangement[]; placed?: boolean; onopen?: () => void } = $props()

  function show(a: Arrangement) {
    onopen()
    open(a)
    scrollTo(0, 0)
  }
</script>

<ul>
  {#each list as a (a.id)}
    {@const song = placed ? songOf(a) : undefined}
    <li>
      <a href="#/try" onclick={() => show(a)}>
        <strong>{arrangementTitle(a)}</strong>
        <span class="muted small">{song ? `${song.title} · ` : ''}{contents(a)}</span>
      </a>
    </li>
  {/each}
</ul>

<style>
  ul { list-style: none; margin: 0; padding: 0; overflow: hidden; border: 1px solid var(--line); border-radius: 6px; background: var(--card); }
  li + li { border-top: 1px solid var(--line); }
  li:hover { background: #f4e8d7; }
  a { display: grid; align-content: center; min-height: 59px; padding: 7px 12px; color: inherit; text-decoration: none; overflow-wrap: anywhere; }
  a:focus-visible { outline-offset: -3px; }
</style>
