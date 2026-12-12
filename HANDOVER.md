# Handover, 2026-12-12 (evening)

For the next Claude session. `CLAUDE.md` has the rules and `plan.md` the order of work; this is only what they do not
say. Rewrite it or delete it when you finish, so it never describes an older state.

## Where things are

Check with `gh release list` and `git status` rather than trusting this page.

* 0.4.0 adds sync through a shared folder. 0.3.0 added chord suggestions, 0.2.0 note correction.

Nobody has yet reported humming into this app, and the Android app has never been run by us. Ask how it went before
building on top of the analysis. A take that comes out wrong is worth more than any new feature: ask for it as a song
file, but do not put it in the repository, which is public.

## What was just finished: sync through a shared folder

The user chose Syncthing over Google Drive. `docs/sync.md` is the guide for them.

| File | Part it plays |
|---|---|
| `src/core/ledger.ts` | A song with who changed what. Two can be combined in any order, with the same result |
| `src/core/sync.ts` | One round: read what arrived, settle every song, then move audio, then write this device's files |
| `src/platform/folder.ts`, `SyncFolderPlugin.java` | The folder itself, in Chrome or Edge and on Android |
| `src/platform/memory.ts` | What this device remembers, in a database apart from the songs |
| `src/ui/sync.svelte.ts` | When: after a change, every 20 seconds while on screen, and on coming back |

Checked with 4000 random histories of three simulated devices with failures, half-written files and Syncthing's way of
settling conflicts; by breaking the code on purpose in seven ways, all caught; and in `npm run e2e` with two browsers and
real folders. **Not checked:** Syncthing itself, and anything in `SyncFolderPlugin.java`, which has only been compiled.

Look there first if the phone misbehaves:

* Whether Syncthing notices files the app writes. If not at once, it does at its next full scan, an hour by default.
* Whether names come out right. Android may add an ending or a number to a file it creates.
* How long listing a folder of a few hundred files takes, every 20 seconds, on the Redmi.

Known and left alone:

* If a song is deleted on the only device that has its audio, while another that has only the song so far goes on with
  it, the song comes back without sound. The screen says the recording has not arrived.
* Ledgers of deleted songs stay in the folder for good. They are small.

## Before that: chord suggestions

| File | Part it plays |
|---|---|
| `src/core/music/chords.ts` | What a chord is: notes, spelling, a strum to listen to, the chart as text |
| `src/core/music/harmony.ts` | Choosing chords for a tune, other choices for one chord, and where a chart falls after a new reading |
| `src/ui/ChordPanel.svelte` | The list of ideas with Hear and Use, and a menu for each chosen chord |
| `src/core/music/score.ts` | Names above the stave. A note held through a change is written as two, tied |

An accepted suggestion is a setting on the tune's version (`edits.chords`), not a new part. That answers the old question
of a Version with no recording: there is none. It also keeps the chords on the notes they were made for, which a separate
part could not do while parts do not line up. Older copies of the app ignore the setting, so `SCHEMA` did not change.

Checked with 62 unit tests, `npm run e2e`, and by looking at the pictures. **Nobody has listened to it.** The odds in
`CHANGES`, the weight `FIT`, and which chords count as adventurous are guesses until somebody has.

Known and left alone:

* A chord can be exchanged or left out, but not added where there is none or moved by a beat.
* In three-four, chords change only at bar lines.
* Suggestions follow the key. If the key is guessed wrong, so are they, and nothing on the panel says so.
* `voicing` is for the ear and may need more than four fingers. Chord shapes on the page need a real fingering.
* Undo is kept in memory only, and covers a version's settings. Key, transpose and beats in a bar belong to the song
  and are not undone by it.
* Changing beats in a bar on a corrected tune redraws the bar lines but leaves the notes and chords where they were.
* `octaveToFit` looks at the whole tune. Moving one note off the end of the neck moves everything by an octave.
* The note tools cover about a third of a phone screen.

## Next: a strummed recording becomes a chord chart

Today a `chords` part only plays; `PartCard` says "Chords are not written out yet". Best started with a real strum take.

Read first, both on the author's machine only:

* play-back, `lib/dsp/chroma.dart`: `chordMatchScore`. Its comments explain each penalty and what was measured.
  `bestChordMatch` picks by margin over the runner-up.
* sam, `analysis/chords.py`: 60 lines. Chroma per beat, plus 0.6 × a bass score from E2 to F#3, then a Viterbi with a
  flat cost for changing chord. It was given the song's 11 chords by hand. Here the list has to come from the key.

What is there already: `Chart` and `WrittenChord` in the model, names, the chart as text, and playback. The lists of
chords in a key are in `harmony.ts`, not exported. A chart from a strum can be saved in the same `edits.chords` on its
own version, and once there it should win over the analysis, as `edits.tune` does.

Things to settle before writing code:

* **Where the beats come from.** `findRhythm` takes single notes. A strum take needs its own beat map, from attacks
  (`findAttacks` in `notes.ts` is a start). Down and up strums fall on eighths, so expect the same half/double doubt.
* **Parts do not line up yet.** Each recording has its own beat map and its own first bar. A way is needed to say which
  bar of the tune a strum take starts at. Nothing in the model says this.
* **Where results live.** `Listening` holds only notes. Chroma and attacks depend only on the audio, so they belong
  on the slow, cached side; choosing chords from them belongs on the quick side, because it depends on the key.
  `listen()` is not told what kind of part it is for, and the cache is keyed by recording alone.

`fft` is in `pitch.ts`. `accompany` in `chords.ts` with `renderLine` gives test strums, but they are near-nut voicings
of the app's own making: also test wide six-string ones, because those are what broke play-back.

## Waiting on the user

1. How real hums came out, and whether the Android app records cleanly, sends a song, and updates over the top.
2. Whether the suggested chords sound right, and which do not.
3. Whether sync works on the real phone with Syncthing.

## Small traps

* alphaTab counts 960 to a quarter note and this app 480. It also draws before `api.tex()` returns, so in `Sheet` it
  is called inside `untrack`; without that Svelte loops until it gives up.
* alphaTex takes one pair of braces after a beat: `3.3.4 {d ch "C"}`. A second pair is an error.
* `\ks` for a minor key is named by its own tonic, not its relative major.
* In the end-to-end run, compare widths with the viewport, not `innerWidth`, which grows with content that is too wide.
* Passing steps do not show that the page looks right. Look at the pictures in `.e2e/`.
* `transcribe.test.ts` can time out at 5 s when the machine is busy with another build. Run it again before believing it.
