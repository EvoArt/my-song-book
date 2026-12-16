# Handover, 2026-12-16

For the next Claude session. `CLAUDE.md` has the rules, `plan.md` the order of work. This is only what they do not say.
Rewrite it when you finish, so it never describes an older state.

## Cassette deck and lyric scraps (2026-12-16)

* Home and the song and scrap pages use the cassette deck. The spectrum display reads the playback mix through a
  Web Audio analyser. The recording panel still shows the microphone level separately.
* Lyric scraps use the existing words on each scrap. Edit them in “A few words” on the scrap page. Home shows
  a preview that opens the original scrap, and the song page shows the words next to its recording.

## Where things are

* 0.5.0 is released from `main`: piece A, scraps stand on their own. Ask before committing, pushing or releasing
  anything after it. That approval was for 0.5.0 only.
* B1, shifting a recording's key and speed, is committed as `93291ca`. The version is still 0.5.0.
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

## What B1 came to (2026-12-13)

* `signalsmith-stretch` 1.3.2 is a dependency. It is imported lazily, so it costs nothing until something is shifted. Its
  worklet loads from its own file (`signalsmith-stretch?url`, built as `assets/SignalsmithStretch-….mjs`), not a blob
  URL. Capacitor serves `.mjs` as JavaScript (`WebViewLocalServer.java`), and the service worker now caches `.mjs` too.
* `Edits.speed` is new; absent means 1. `transpose` now also moves the recording when it plays. `shiftOf(edits)` in
  `model.ts` turns a version into `{ semitones, rate }`. Nothing else in the data changed, so sync and song files carry
  it as part of the version without any change.
* `player.ts`: a layer with a shift goes through a stretch node, with formant compensation when it is a voice (a scrap of
  kind tune). An unshifted layer plays as before. `play` takes `from`, seconds of playing to skip. One clock node says
  when everything has finished. Stretch nodes are pooled, and the context is suspended when nothing plays. `render`
  does the same offline, for measuring.
* The scrap card has Transpose and Speed for every kind of scrap when editing, strums and beats included. Pressing
  either while something plays carries on from the same place, shifted. Written tune, chords and "Play both" all follow
  the same key and speed, and the score's tempo mark is the speed it plays at. The list's play buttons follow it too.
* Undo covers both, since they are edits.

Decided without asking, and easy to change if the user disagrees:

* Transpose moves the voice as well as the page. Someone who transposes only to get easier tab will hear their voice
  move. A capo option (M2) would be the answer to that, not a second key control.
* Speeds go in steps: 50, 60, 70, 75, 80 … 95, 100, 105 … 125, 133, 150, 175, 200%.

How it was checked:

* `npm run measure:shift`: a synthetic Ode to Joy hum shifted seven ways (−7 to +3 semitones, 80% to 150%) in Edge, read
  back by `listen`. Every pitch moved by exactly the shift, the rhythm and tuning were unchanged, and the first note
  started within 10 ms of where it should. At 150% it is read freely at half tempo, the known 140 bpm ambiguity. The WAVs
  are in `.shift/`, with a real singer from sam's stem shifted four ways. **Nobody has listened to them yet.**
* `npm run e2e` now changes the speed twice while the recording plays and checks it goes on playing, and plays a
  transposed take on the phone while offline. It found a real bug: a quick second tap stopped playback, as it came while
  the first was still starting again.
* `npm test`, `npm run check`.
* Not tried: Android. Whether a phone keeps up with the stretch, and how long the first shifted play takes to start
  there, are unknown.

## Next: the rest of B, playing scraps together

Before building more on the stretch, have the user listen to `.shift/` and to a shifted take of their own. How natural a
shifted voice or guitar sounds is the biggest unknown.

* Trying scraps together, one after another or on top of each other, wants `play` to start layers at different times.
  Today all layers start together, and `from` skips the same amount in each. A `start` per layer is the next change.
* Nudging while two scraps play would be smoother with the stretch's own `schedule` than with stopping and starting
  again, which is what the card does now. The node can change `rate` and `semitones` as it plays.
* A fit for a hum can start from what `listen` and `write` already give: key, tempo and beat map. A strum gives none of
  those yet.
* A fit is not a change to a scrap ("the scraps themselves are not changed"), so it should not be written into
  `edits.transpose` or `edits.speed`. It belongs to the arrangement, piece C, or to a trial that is never saved.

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

Wanted, but after A to C. Start with a real strum recording.

* Read play-back's `lib/dsp/chroma.dart` (`chordMatchScore`, `bestChordMatch`) and sam's `analysis/chords.py`. Both are on
  the author's machine only.
* `findRhythm` takes single notes, so a strum needs its own beat map, from attacks. `findAttacks` in `notes.ts` is a start.
* Chroma and attacks depend only on the audio, so they belong in `listen`, which is not told what kind of take it has.
  Choosing chords depends on the key, so it belongs in `write`.
* Save the chart in `edits.chords`, as suggestions are, and let a corrected one win over the analysis.
* Test with wide six-string voicings, which broke play-back. `voicing` in `chords.ts` only makes ones near the nut.

## Waiting on the user

1. How the shifted voice in `.shift/` sounds, and a shifted take of their own.
2. How real hums came out, and whether the Android app records cleanly, sends a song, and updates over the top. An
   update from 0.4.0 to 0.5.0 on the phone is the first real test of the database upgrade with real songs.
3. Whether the suggested chords sound right.
4. Whether sync works on the real phone with Syncthing.

## Small traps

* alphaTab counts 960 to a quarter note and this app 480. It also draws before `api.tex()` returns, so in `Sheet` it is
  called inside `untrack`; without that Svelte loops until it gives up.
* alphaTex takes one pair of braces after a beat: `3.3.4 {d ch "C"}`. A second pair is an error.
* `\ks` for a minor key is named by its own tonic, not its relative major.
* In the end-to-end run, compare widths with the viewport, not `innerWidth`, which grows with content that is too wide.
* The system's folder window cannot be worked from the end-to-end run. A folder inside the browser stands in for it.
* Another session may be working in this folder at the same time. It has happened. Look at `git status` before you start,
  and again before you commit.
