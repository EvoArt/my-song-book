# Handover, 2026-12-16

For the next Claude session. `CLAUDE.md` has the rules, `plan.md` the order of work. This is only what they do not say.
Rewrite it when you finish, so it never describes an older state.

## Where things are

* 0.6.0 is released from `main`: key and speed of a recording, and trying scraps together (piece B in `plan.md`). The
  user asked for that release. Ask before committing, pushing or releasing anything after it.
* A restyle of the whole look (paper, a cassette deck with a spectrum meter) is on branch `restyle`, merged with
  0.6.0 but not released: the user's approval covered 0.6.0 only, so ask before committing further, pushing or
  releasing it. `TryPage.svelte` came from 0.6.0 and has not been dressed to match; it takes its colours from the
  variables, so it follows the new palette, but no one has looked at it.
* Nobody has reported humming into it, using the Android app, or syncing with real Syncthing. Ask first. If tunes come out
  badly, that matters more than what follows.

## The user has said what this is for

Read the top of `CLAUDE.md` and of `plan.md`: a scrapbook, and scraps are not supposed to line up. Scraps "can also move
between songs and be kept in a general idea folder, with either folder names or maybe tags for navigation and
searching". When a choice is not covered here, ask which option makes it easier to play around, or harder to lose an
idea.

## What A came to

* `Scrap` replaces `Part` and is stored on its own (`scraps` store, `Scrap (…) (…).json` ledgers). `songId` is null
  among the ideas, and a song that is not here counts as none.
* Key, transpose and beats in a bar are on each version's `Edits`. `write(listening, edits)` and `sheetFor(edits, t)`
  no longer take a song.
* Loose takes are made up as scraps on the spot (`looseScrap`, marked `loose`), with the recording's id. Not stored or
  synced until the user changes something on one. If a stored scrap already has that id, the loose one gets a random
  id, for display only.
* The home screen lists every scrap, newest first, with a play button, a search box, and chips for "Not in a song" and
  each tag. A scrap has its own page (`#/scrap/<id>`): name, words, kind, tags, where it is, copy, delete. A song page
  shows its scraps oldest first, and can glue in an idea.
* After recording, "With my ideas" is the first answer. Recording from a scrap's page offers another take of it.
* A copy is a new scrap with the version being heard, on the same recording.
* Database version 2: `songs2` and `scraps` are filled from 0.4.0's `songs`, which is left untouched. If another tab
  still runs 0.4.0, the upgrade is blocked and the app says to close it. That message has not been seen working.
* Song files are schema 2: the song plus its scraps. Schema 1 files are converted on opening.
  `test/fixtures/ode-0.4.0.songbook.zip` is one made by 0.4.0.
* Sync: one ledger per song and per scrap, format 2. Old song ledgers (format 1) are converted entry by entry, keeping
  device and number: takes go to their part's scrap, each also saying the scrap's name, kind and song; `active/<part>`
  becomes `active`; song key, transpose and metre go to every scrap as `legacy/…`, and are put on a version only while
  that version has not been changed since. `order` is dropped. The takes ledger is unchanged, still format 1.
* A song deleted on a device still on 0.4.0 is deleted with its scraps, as 0.4.0 promised its user, unless they were
  changed elsewhere meanwhile. Deleted on an updated device, its scraps stay.

### How it was checked

* `npm test`, with `SEEDS=4000` for sync. The random test now starts about half the devices on 0.4.0, runs some of
  them with 0.4.0's own sync (`test/support/v0.4.0/`), updates them at random, and also moves, copies, tags, renames
  and deletes scraps and songs.
* Broken on purpose, each was noticed: ideas not counted as used by sync; converted scrap ledgers not given the old
  `seen`; converted ledgers not remembered before writing. The last was a real bug, found by seed 233: a scrap's
  ledger was lost and the device would have reused its own numbers.
* `npm run e2e`, which now also files a take among the ideas, moves, tags, finds and plays one on a 360px phone screen,
  glues one into a song, opens the 0.4.0 song file, and builds 0.4.0 from its tag, makes a song with it in Edge, and
  opens that database with this version. Screenshots looked at.
* `npm run check`.
* Not tried: Android, a real Syncthing, a real 0.4.0 phone.

## Known and left alone, from A

* Scraps in a song are in the order they were first recorded. There is no reordering; arrangements are piece C.
* A loose take shows as a tune and is analysed as one until the user says what it is.
* Converted scrap ledgers keep their `legacy/…` entries for good. Harmless, but untidy.
* The `songs` store from 0.4.0 should go in a later release, with a database version 3.
* The home list may get long. Nothing pages or groups it.
* `relist` reads every recording's description after each save. Fine for hundreds; not measured beyond that.

## What B came to (0.6.0, 2026-12-16)

Key and speed of one recording:

* `signalsmith-stretch` 1.3.2, imported lazily. Its worklet loads from its own file (`signalsmith-stretch?url`), not a blob
  URL. Capacitor serves `.mjs` as JavaScript, and the service worker caches `.mjs` too.
* `Edits.speed` is new; absent means 1. `transpose` now also moves the recording. `shiftOf(edits)` turns a version into
  `{ semitones, rate }`. Sync and song files carry it as part of the version, without any change.
* `play` takes `from`, seconds of playing to skip. Stretch nodes are pooled, and the context is suspended when nothing
  plays. A voice (a scrap of kind tune) gets formant compensation.
* As first built, every shifted take was silent. See "Give a stretch node one change at a time" in `CLAUDE.md`.

Trying scraps together (`#/try`, from the first page, a song or a scrap):

* A trial is a list of pieces. Each plays after the one before or on top of it. `layOut` in `trial.ts` gives every piece a
  shift and a start; the page draws that and `mix.ts` plays it. Nothing is stored in a scrap, or synced.
* The fit has three parts for each piece: key, speed and start. All are off until the user presses "Fit them together".
  Any can be switched off or nudged. The others are fitted to the first, or to whichever the user says.
* Key: the fewest semitones that give both the same notes, so a minor key fits its relative major. Tuning is matched too.
  Speed: the smallest change that makes the beats agree, at half or double if need be. Start: on the other's bar line.
* A change while it plays mixes again and goes on from the same place in the music (`carryOn`).
* `listen` now also returns `rough` (`strum.ts`): where the sound is, when it is struck, how much of each pitch class.
  `LISTENING_VERSION` is 2, so every recording is listened to once more, when it is next needed.
* A strum's beat is found by `findRhythm`, from its attacks, with the first stroke taken to be on the one. Its key is the
  best match to its pitch classes.

Decided without asking, and easy to change if the user disagrees:

* Transpose moves the voice as well as the page. Someone who transposes only to get easier tab will hear their voice
  move. A capo option (M2) would be the answer to that, not a second key control.
* A trial starts with the scraps as they are, not fitted.
* Scraps in a trial are brought to about the same loudness, by their peaks.
* There is one trial at a time. "Try them together" on a song replaces it, and Undo brings the old one back.

How it was checked: see the measurements in `CLAUDE.md`, and `npm run measure:strum` and `measure:trial`. The end-to-end run
tries two scraps together on a 360px screen and listens to the speakers. Not tried: Android, and any human ear.

## Known and left alone, from B

* One speed cannot follow a hum that speeds up. Such a tune comes in right and drifts off the other's beat. Gridding (M3)
  is the answer: the beat maps to warp by are there.
* The key of a strum is sometimes a neighbour of the right one, a fifth away. There is nowhere to correct the key or tempo
  of a strum, as its card has no such controls. In a trial it can be nudged.
* A loose take is heard as a tune until the user says what it is, so a strum not filed yet fits badly.
* The first play of a trial waits for the shifting: 3.4 s for 55 s of sound on the laptop. Not known for a phone.
* A piece cannot be repeated, short of adding it again, and that puts it after the whole stack. So a two-bar riff cannot
  go round under a tune yet. It is in `plan.md`.

## Next

1. Have the user listen: `npm run measure:shift` and `measure:trial` write WAVs to `.shift/` and `.trial/`. Better still, two
   real ideas of their own on the Try page. How natural a shifted voice or guitar sounds is the biggest unknown.
2. Repeating a short piece under a long one.
3. Piece C: keeping an arrangement. A trial is nearly one already. `Trial` is plain data, so it can become a synced thing
   with a name and a role for each piece (verse, chorus, bridge). It needs its own ledger kind, like songs and scraps.

## Known and left alone

Sync:

* `SyncFolderPlugin.java` has been compiled and never run. If the phone misbehaves, look at whether Syncthing notices files
  the app writes, whether Android changed their names, and how long listing the folder takes.
* If a song is deleted on the only device that has its audio, while another device that has only the song so far goes on
  with it, the song comes back without sound.

Notes and chords:

* A chord can be exchanged or left out, but not added or moved. In three-four, chords change only at bar lines.
* Suggested chords follow the key. If that is wrong, so are they, and nothing says so. The odds in `harmony.ts` are guesses
  until somebody has listened.
* Changing beats in a bar on a corrected tune moves the bar lines but not the notes or chords.
* `octaveToFit` looks at the whole tune. Moving one note off the end of the neck moves everything by an octave.
* The note tools cover about a third of a phone screen.

## Later: a strummed recording becomes a chord chart

Wanted, but after A to C. Start with a real strum recording of the user's.

* Read play-back's `lib/dsp/chroma.dart` (`chordMatchScore`, `bestChordMatch`) and sam's `analysis/chords.py`. Both are on
  the author's machine only.
* `strum.ts` already gives a strum's attacks, and the pitch classes of the whole take. `strumRhythm` in `trial.ts` gives the
  beat. A chart needs the pitch classes beat by beat instead, which depend only on the audio and so belong in `listen`.
  Choosing chords depends on the key, so it belongs in `write`.
* `realGuitar` in `tools/sam.mjs` is a real strummed guitar to measure with, and sam has its chords.
* Save the chart in `edits.chords`, as suggestions are, and let a corrected one win over the analysis.
* Test with wide six-string voicings, which broke play-back. `voicing` in `chords.ts` only makes ones near the nut.

## Waiting on the user

1. How a shifted voice sounds, and whether two fitted ideas sound together.
2. How real hums came out, and whether the Android app records cleanly, sends a song, and updates over the top. An
   update from 0.4.0 to 0.6.0 on the phone is the first real test of the database upgrade with real songs.
3. Whether the suggested chords sound right.
4. Whether sync works on the real phone with Syncthing.

## Small traps

* alphaTab counts 960 to a quarter note and this app 480. It also draws before `api.tex()` returns, so in `Sheet` it is
  called inside `untrack`; without that Svelte loops until it gives up.
* alphaTex takes one pair of braces after a beat: `3.3.4 {d ch "C"}`. A second pair is an error.
* `\ks` for a minor key is named by its own tonic, not its relative major.
* In the end-to-end run, compare widths with the viewport, not `innerWidth`, which grows with content that is too wide.
* The system's folder window cannot be worked from the end-to-end run. A folder inside the browser stands in for it.
* The end-to-end run uses port 4179 and the one after. `E2E_PORT` moves it, if another session is running its own.
* Its microphone is a file that starts when the microphone opens. On a busy machine the first recording can start late and
  cut the first note, which then shows as a failure much further on. That is why the hum starts with 2.5 s of nothing.
* `test/fixtures/ode-0.4.0.songbook.zip` has only a quarter of a second of sound in it.
* Another session may be working in this folder at the same time. It has happened. Look at `git status` before you start,
  and again before you commit.
