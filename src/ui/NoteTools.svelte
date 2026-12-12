<script lang="ts">
  import { SIXTEENTH, type Tune } from '../core/model'
  import * as fix from '../core/music/correct'

  /** `name` is what the note is called on the page, after any transposing. */
  let { tune, at, name, onfix, onpick, onundo, onclose }: {
    tune: Tune
    at: number
    name: string
    onfix: (next: Tune | null, select?: number) => void
    onpick: (at: number) => void
    /** Missing when there is nothing to undo. */
    onundo?: () => void
    onclose: () => void
  } = $props()

  const many = $derived(tune.notes.length)
</script>

{#snippet button(text: string, label: string, next: Tune | null, select = at)}
  <button aria-label={label} title={label} disabled={!next} onclick={() => onfix(next, select)}>{text}</button>
{/snippet}

<div class="tools" role="toolbar" aria-label="Correct the note">
  <div>
    <button aria-label="Note before" disabled={at === 0} onclick={() => onpick(at - 1)}>‹</button>
    <output aria-label="Chosen note">{name}</output>
    <button aria-label="Note after" disabled={at >= many - 1} onclick={() => onpick(at + 1)}>›</button>
  </div>
  <div>
    <span>Pitch</span>
    {@render button('−', 'Note down a semitone', fix.movePitch(tune, at, -1))}
    {@render button('+', 'Note up a semitone', fix.movePitch(tune, at, 1))}
  </div>
  <div>
    <span>Length</span>
    {@render button('−', 'Shorter', fix.setLength(tune, at, -SIXTEENTH))}
    {@render button('+', 'Longer', fix.setLength(tune, at, SIXTEENTH))}
  </div>
  <div>
    <span>Start</span>
    {@render button('←', 'Start earlier', fix.moveStart(tune, at, -SIXTEENTH))}
    {@render button('→', 'Start later', fix.moveStart(tune, at, SIXTEENTH))}
  </div>
  <div>
    {@render button('Split', 'Split into two notes', fix.splitNote(tune, at))}
    {@render button('Join', 'Join to the next note', fix.joinNext(tune, at))}
    {@render button('Add', 'Add a note after this one', fix.addAfter(tune, at), at + 1)}
    {@render button('Delete', 'Delete the note', fix.removeNote(tune, at), Math.max(0, at - 1))}
  </div>
  <div>
    <span>From here on</span>
    {@render button('←', 'Move this and all later notes earlier', fix.moveRest(tune, at, -SIXTEENTH))}
    {@render button('→', 'Move this and all later notes later', fix.moveRest(tune, at, SIXTEENTH))}
  </div>
  <div>
    <button class="quiet" disabled={!onundo} onclick={onundo}>Undo</button>
    <button class="quiet" onclick={onclose}>Done</button>
  </div>
</div>

<style>
  /* Stays in reach while the page scrolls: on a phone the music is taller than the screen. */
  .tools {
    position: sticky; bottom: 8px; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px 14px; padding: 10px;
    background: var(--card); border: 1px solid var(--accent); border-radius: 12px; box-shadow: 0 4px 18px rgb(0 0 0 / 0.18);
  }
  div > div { display: flex; align-items: center; gap: 4px; }
  span { font-size: 0.8125rem; color: var(--muted); }
  button { min-width: 40px; padding-inline: 9px; }
  output { min-width: 2.2em; text-align: center; font-weight: 600; }
</style>
