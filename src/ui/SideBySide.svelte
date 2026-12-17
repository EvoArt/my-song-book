<script lang="ts">
  import { differences } from '../core/compare'
  import type { Id, Key, ScrapKind, Version } from '../core/model'

  /** Two versions of one take: what differs, and a button for each, to go from one to the other as they play. */
  let { kind, version, others, against, key, sounding, onpick, onhear, onuse }: {
    kind: ScrapKind
    /** The one in use. */
    version: Version
    /** The other versions of the same recording. */
    others: Version[]
    /** Which of those is beside it. */
    against: Version
    /** What the take is guessed to be in. */
    key: Key | null
    /** The one being played, if either is. */
    sounding: Id | null
    onpick: (id: Id) => void
    onhear: (v: Version) => unknown
    onuse: () => unknown
  } = $props()

  const apart = $derived(differences(kind, version.edits, against.edits, key))
  const pair = $derived([version, against])
</script>

<section aria-label="Side by side">
  {#if others.length > 1}
    <label class="row">
      <span class="small muted">Beside {version.name}</span>
      <select aria-label="Which to put beside it" value={against.id} onchange={(e) => onpick(e.currentTarget.value)}>
        {#each others as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
      </select>
    </label>
  {/if}
  <table>
    <thead>
      <tr>
        <td></td>
        {#each pair as v (v.id)}
          <th scope="col" class:sounding={sounding === v.id}>
            <span>{v.name}</span>
            <button aria-pressed={sounding === v.id} aria-label="{sounding === v.id ? 'Stop' : 'Hear'} {v.name}" onclick={() => onhear(v)}>{sounding === v.id ? 'Stop' : 'Hear'}</button>
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>
      {#each apart as { what, is } (what)}
        <tr><th scope="row">{what}</th><td>{is[0]}</td><td>{is[1]}</td></tr>
      {/each}
    </tbody>
  </table>
  <div class="row">
    <p class="small muted grow">
      {#if apart.length}
        While one plays, press Hear on the other to go on from the same place.
      {:else}
        They are the same so far. Change something, and it changes {version.name} only.
      {/if}
    </p>
    <button onclick={onuse} title="The settings and the music shown here are then those of {against.name}">Use {against.name}</button>
  </div>
</section>

<style>
  section { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; padding: 10px 0 0; }
  select { min-width: 0; flex: 1; max-width: 16rem; }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 0.875rem; }
  th, td { padding: 6px 8px; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; overflow-wrap: anywhere; }
  tbody th { padding-left: 0; font-weight: 400; color: var(--muted); }
  thead th span { display: block; margin-bottom: 4px; }
  thead th.sounding { box-shadow: inset 0 -4px var(--accent); }
  .grow { flex-basis: 12rem; }
</style>
