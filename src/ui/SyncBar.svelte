<script lang="ts">
  import { foldersWork } from '../platform/folder'
  import { attempt, when } from './store.svelte'
  import { choose, share, stopSharing, syncNow } from './sync.svelte'

  const off = () => attempt(async () => {
    if (confirm('Stop using this folder? Your songs stay here, and the files stay in the folder.')) await stopSharing()
  })
</script>

{#if foldersWork}
  <section aria-label="Sync">
    {#if share.name === null}
      <div class="row">
        <p class="grow small">
          To have the same songs on your phone and laptop, choose a folder that Syncthing keeps the same on both.
        </p>
        <button onclick={choose} disabled={share.working}>Choose sync folder</button>
      </div>
    {:else}
      <div class="row">
        <p class="grow small" role="status">
          {#if share.text}{share.text}
          {:else if share.asking}The browser needs a click from you to open “{share.name}” again.
          {:else if share.last}In step with the folder “{share.name}”.
          {:else}Opening “{share.name}”…{/if}
          <br />
          <span class="muted">
            {#if share.missing}{share.missing} recording{share.missing > 1 ? 's have' : ' has'} not arrived yet.{/if}
            {share.heard ? `Last news from another device: ${when(share.heard)}` : 'Nothing from another device yet.'}
          </span>
        </p>
        {#if share.asking}
          <button class="primary" onclick={syncNow} disabled={share.working}>Open the folder</button>
        {:else}
          <button onclick={choose} disabled={share.working}>Change folder</button>
        {/if}
        <button class="quiet" onclick={off} disabled={share.working}>Stop</button>
      </div>
    {/if}
    {#if share.problem}<p class="warn small" role="alert">{share.problem}</p>{/if}
  </section>
{/if}

<style>
  section { padding: 14px 0 0; border-top: 1px solid var(--line); }
  .grow { overflow-wrap: anywhere; min-width: 11rem; }
</style>
