# My Song Book

A songwriting notebook. Hum a tune or strum chords into it, and the recording becomes the start of a song, or
another part of one, with notation, guitar tab, versions, and later chords, beats and a mix.

Read `plan.md` for what is being built and in what order. Update its checkboxes as work lands. `HANDOVER.md` is where
the last session stopped and what comes next.

Phone (Android) = capture and playback, kept simple. Laptop (Windows) = the heavy work. One web app serves both: in
the browser on the laptop, wrapped by Capacitor as an APK on the phone.

## Commands

```
npm run dev       # http://localhost:5173
npm test          # vitest, no browser needed
npm run check     # svelte-check / TypeScript
npm run build
npm run e2e       # builds, then drives the real app in Edge with a WAV as the microphone; screenshots in .e2e/
npm run apk       # builds the Android app into dist-apk/
npm run phone     # builds, then opens the browser version on a phone plugged in by USB
npm run measure        # how often synthetic tunes come back exactly right
npm run measure:voice  # agreement with sam's analysis of a real vocal stem
```

Run Vitest through these scripts. Called directly from a terminal whose path starts with a lowercase `c:` it
loads itself twice and every file fails with "failed to find the current suite"; `tools/vitest.mjs` prevents that.

`python` on this machine is 2.7; use `python3`. librosa is not installed.

## Layout

| Path | What it does |
|---|---|
| `src/core/` | Pure TypeScript: no DOM, no Svelte, no Web Audio. Everything here is unit-tested |
| `src/core/model.ts` | Song, Part, Version, Recording |
| `src/core/dsp/` | Pitch track, note segmentation, resampling, WAV |
| `src/core/music/` | Key, rhythm (beat map), corrections, chords and suggesting them, tab fingering, notation (alphaTex) |
| `src/core/sync.ts`, `ledger.ts` | Keeping a shared folder and this device the same; who changed what |
| `src/core/transcribe.ts` | The whole chain: samples → written tune |
| `src/platform/` | Microphone, storage, playback, the analysis worker, song files |
| `src/ui/` | Svelte components |
| `test/` | Unit tests, and `test/support/` synthetic hums |
| `tools/` | End-to-end run, and the real-vocal measurement |

## Rules that are easy to break

**A recording is never modified.** Timing, tuning and key changes are settings on a Version, applied when
playing or drawing. Two versions may share one recording, so deleting a version must not delete audio another
still uses.

**Save first, analyse second.** The audio goes to storage the moment recording stops, before any analysis and
before asking where to file it. An idea that is lost cannot be hummed again. An unfiled take is listed on the
home screen until it is filed or deleted.

**Never hardcode a sample rate.** Take it from the `AudioContext` that recorded. play-back's ancestor assumed
44100 on a 48000 device and every note came out about 1.5 semitones off.

**Ask for raw audio.** `echoCancellation`, `noiseSuppression` and `autoGainControl` are all off. They are built
for speech and they eat held notes and strums.

**Say which microphone fault it is.** Refused, no audio delivered, pure digital silence and too quiet have
different fixes. Digital silence with permission granted is usually MIUI's second privacy switch (Settings >
Privacy protection > Special permissions > Microphone). `describeFault` is the only place that wording lives.

**What was sung is kept.** Pitches are rounded to the nearest semitone relative to the singer's own tuning,
and never moved into a scale. A note outside the guessed key is probably meant.

**A key or tempo is a guess until the user says otherwise.** Show the alternatives. Once the user sets one,
re-analysis must not overwrite it.

**A corrected tune belongs to the user.** Once `edits.tune` exists, `write` uses it and the analysis has no say. Only
"Back to what was heard" removes it. Corrections in `correct.ts` return a new tune and never change the old one,
because versions and undo share it. They work on pitches as sung, before transposing.

**`heard` and `notes` do not match by index.** They did until notes could be corrected. To find when a written note
happens in the recording, use `timeAt(beats, tempo, tick)`.

**Chords belong to a version of the tune, not to a part of their own.** `edits.chords` holds them with the beat map they
were placed on, as sung, before transposing. `placeChords` finds where they fall when the tune is read at another speed
or from another bar line. So a new reading must leave that map alone, and a correction to a note must save the chords
again on the corrected tune's map, or they would follow the note.

**The odds in `harmony.ts` are opinions.** They are written by hand. Do not replace them with Chordonomicon's, which
are CC BY-NC, while this repository is public. Change them because of how something sounded to a person.

**Transposing is done on the notes, then the tab is fingered again.** Shifting fret numbers gives unplayable
tab.

**Raise `LISTENING_VERSION` in `db.ts` when anything `listen()` uses changes.** Results are cached per recording,
so without it old songs keep their old notes.

**`listen` is slow and `write` is quick.** `listen` depends only on the audio and is cached. Every setting on a
version goes through `write`, which is cheap enough to run on each click. Keep it that way round.

**A device only writes sync files with its own name on them.** Something else carries the folder between devices, and
files come late, in any order and half written. So two devices never write one file, a missing file means nothing, and
things are deleted only because a ledger says so. `ledger.ts` explains how changes made apart are put together. If you
change either file, run `npm test` with `SEEDS=4000`. Random histories found a lost take that no hand-written test had.

**Songs on display are the ones to sync.** `swapSong` in `store.svelte.ts` checks and replaces the copy on screen in one
go, because the next edit saves that copy whole. Writing a synced song only to the database would lose it.

**Call `changed()` after anything the user does that is worth syncing.** `save` does it already.

**Android differences live in `native.ts`,** apart from the sync folder (`folder.ts`, `SyncFolderPlugin.java`). In the app a
file goes to the share menu instead of a download, and leaving the app ends and saves the take, because Android silences an app that is off screen.

## Releasing

The repository is public: <https://github.com/EvoArt/my-song-book>. No email addresses, full names, local paths or
recordings in it. Commits use the GitHub noreply address, set in this clone's git config.

1. Raise `version` in `package.json`. Android's version number is made from it and must go up.
2. `npm test`, `npm run check`, `npm run e2e`, then `npm run apk`.
3. Commit, push, then `gh release create v<version> dist-apk/my-song-book-<version>.apk`.

**The signing key must never change.** It is in `~/.android/my-song-book/`, outside the repository. Android refuses
an update signed with a different key, and the only way round that is to uninstall, which deletes every song. Never
generate a replacement, and never commit it. For the same reason the app id `io.github.evoart.songbook` is fixed.

Capacitor 9 needs Java 21, kept as a standalone copy in `%LOCALAPPDATA%/Programs/jdk-21` so that play-back's Java 17
is left alone. No emulator runs on this machine, so whatever only happens on Android needs a real phone.

## How a hum becomes a page

1. `pitch.ts`: YIN, but keeping several candidates per 10 ms frame, with Viterbi choosing the path. Depth and place
   of each dip are both interpolated. With raw depths, a string whose period is not a whole number of samples
   reads an octave low.
2. `notes.ts`: removes the singer's own tuning offset, splits into semitones by Viterbi, cuts at fresh attacks,
   and folds scoops into the note they lead to.
3. `rhythm.ts`: Viterbi over (place in the bar, tempo), so the beat may drift. Its `BeatMark`s tie moments in the
   recording to places on the page; gridding will use them as warp markers.
4. `key.ts`, `tab.ts`, `score.ts`: key profiles, fingering by least hand movement, alphaTex for alphaTab.

An unvoiced frame is `NaN`. Anything that sums or averages pitch must skip them: one slipped into the tuning
estimate once and silently emptied about half of all takes.

## What has been measured (2026-12-12)

* Synthetic hums (30 cents sharp, vibrato, scoops, 18 ms of jitter, 8% tempo drift): every pitch, rhythm and key
  right, except that tunes of nearly all crotchets at 140 bpm are read at half speed. That is a true ambiguity,
  and is what the Half and Double buttons are for.
* Synthetic picked strings: nearly all right. A soft re-pick of a ringing string is sometimes missed.
* One real singer, from a stem in `sam`: pitch within a quarter tone of librosa's pYIN in 99.6% of the frames pYIN
  was sure of, no octave errors. 88% of the note starts in sam's transcription found, 94% of those at the same
  pitch, and about a sixth more notes than it has. That is agreement with another program, not accuracy.
* Chord suggestions have been looked at for four traditional tunes, and Twinkle gets its usual chords. Nobody has
  listened to any of them.
* No person has hummed or played into it yet, and the Android app has been built but not run.

## Lessons carried over from play-back and sam

* A repeated note at the same pitch is found by its attack, not by pitch. Compare short blocks (~23 ms), not
  whole analysis windows.
* Chroma cannot tell one note from several. Measure what one harmonic series leaves unexplained instead.
* For chords: pick by margin over the runner-up, not by absolute score. Measure absent tones against the energy
  the chord claims, or open six-string voicings score zero. Keep the candidate list to the key.
* A bass-note term separates slash chords (sam, `analysis/chords.py`).
* Synthetic tests prove the structure, not the accuracy. Say so when reporting.
* Delay and reverb from a guitar interface look like repeated notes. Ask for a clean signal.

Sources: `~/apps/play-back` (Dart) and `../sam` (Python), both on the author's machine only.

## Reporting

Detection can only be judged on real takes by a person with a voice or a guitar. State what was measured and on
what. Do not describe a synthetic result as if it were a real one.
