# Handover, 2026-12-12

For the next Claude session. `CLAUDE.md` has the rules and `plan.md` the order of work; this is only what they do not
say. Rewrite it or delete it when you finish, so it never describes an older state.

## Where things are

Version 0.2.0 is released. It added note correction to 0.1.0.

Nobody has yet reported humming into this app, and the Android app has never been run by us. Ask how it went before
building on top of the analysis. A take that comes out wrong is worth more than any new feature: ask for it as a song
file, but do not put it in the repository, which is public.

## What was just finished: correcting notes

| File | Part it plays |
|---|---|
| `src/core/music/correct.ts` | Every correction, as a function from one tune to a new one. `null` means it cannot be done |
| `src/ui/NoteTools.svelte` | The buttons. Each is disabled when its function returns `null` |
| `src/ui/Sheet.svelte` | Turns a click into a place in the music, and draws the box round the chosen note |
| `src/ui/PartCard.svelte` | Which note is chosen, the keys, undo, saving |

The first correction copies the written tune into `version.edits.tune`, and from then on `write()` uses that. Half,
Double and Bar line change the corrected tune directly. "Back to what was heard" deletes it.

Checked with 50 unit tests and `npm run e2e` (Edge, a synthetic hum, laptop and phone-sized pages). Not checked on a
real phone.

Known and left alone:

* Undo is kept in memory only, and covers a version's settings. Key, transpose and beats in a bar belong to the song
  and are not undone by it.
* Until the user sets the key, it is guessed from the corrected notes, so a correction can change the key signature.
* `octaveToFit` looks at the whole tune. Moving one note off the end of the neck moves everything by an octave.
* Changing beats in a bar on a corrected tune redraws the bar lines but leaves the notes where they were.
* The tools cover about a third of a phone screen.

## Next: chords

Two pieces, in this order. The second can be tested without any audio, so swap them if there are still no real takes.

### 1. A strummed recording becomes a chord chart

Today a `chords` part only plays; `PartCard` says "Chords are not written out yet".

Read first, both on the author's machine only:

* play-back, `lib/dsp/chroma.dart`: `chordMatchScore`. Its comments explain each penalty and what was measured.
  `bestChordMatch` picks by margin over the runner-up.
* sam, `analysis/chords.py`: 60 lines. Chroma per beat, plus 0.6 × a bass score from E2 to F#3, then a Viterbi with a
  flat cost for changing chord. It was given the song's 11 chords by hand. Here the list has to come from the key.

Things to settle before writing code:

* **Where the beats come from.** `findRhythm` takes single notes. A strum take needs its own beat map, from attacks
  (`findAttacks` in `notes.ts` is a start). Down and up strums fall on eighths, so expect the same half/double doubt.
* **Parts do not line up yet.** Each recording has its own beat map and its own first bar. A chart "on the song's
  beat map" needs a way to say which bar of the tune a strum take starts at. Nothing in the model says this.
* **Where results live.** `Listening` holds only notes. Chroma and attacks depend only on the audio, so they belong
  on the slow, cached side; choosing chords from them belongs on the quick side, because it depends on the key.
  `listen()` is not told what kind of part it is for, and the cache is keyed by recording alone.
* **Corrections.** Use the same pattern as tunes: a corrected chart saved in `edits`, which then wins.
* **Transposing.** `song.transpose` must move the chords as well.

`fft` is in `pitch.ts`. `pluck` in `synth.ts` can be layered into strums for tests; use wide six-string voicings,
because those are what broke play-back.

### 2. Chord suggestions under a melody

Input is `sheet.notes` and `sheet.key`, so it uses corrected notes without extra work. Offer several harmonisations,
plain to adventurous, each playable over the tune. Viterbi over the key's chords: how well a chord fits the notes
sounding in its bar or half bar, weighted by length and beat, plus how usual each change is. Write the odds of each
change by hand to begin with. Chordonomicon's are CC BY-NC, and this repository is public.

A suggestion the user accepts should become a part of the song, which raises a question: every Version needs a
`recordingId`, and this has no recording. Decide that with the model in front of you, before the interface.

Above the stave, alphaTex can carry chord names on a beat. `score.ts` is where they would go.

## Waiting on the user

1. How real hums came out, and whether the Android app records cleanly, sends a song, and updates over the top.
2. Sync: is Google Drive acceptable? It needs a free Google Cloud project, which only they can create.

## Small traps

* alphaTab counts 960 to a quarter note and this app 480. It also draws before `api.tex()` returns, so in `Sheet` it
  is called inside `untrack`; without that Svelte loops until it gives up.
* `\ks` for a minor key is named by its own tonic, not its relative major.
* In the end-to-end run, compare widths with the viewport, not `innerWidth`, which grows with content that is too wide.
* Passing steps do not show that the page looks right. Look at the pictures in `.e2e/`.
