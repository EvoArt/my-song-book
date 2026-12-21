# Handover, 2026-12-21

For the next Claude session. `CLAUDE.md` has the rules, `plan.md` the order of work. This is only what they do not say.
Rewrite it when you finish, so it never describes an older state.

## Where things are

* The user said on 2026-12-17 that they have no time to use the app for a few days. This and the next sessions are to carry on
  building without them, and they will start testing after that. So do not wait for an ear: take the next thing that can be
  built and checked without one, and keep "Waiting on the user", below, as the list they can start from. From 2026-12-18 they are
  trying it, and what gets in their way comes before the list under "Next".
* On 2026-12-18 the user started trying it on the laptop (`npm run dev`), with a strum of their own and drums made up for it. The
  first thing they said: lining the drums up with the chords was hard, because nothing showed where the strums were. So the next piece
  was a picture of the take on its card, below.
* 0.23.0: short blocks for MP3, which was the one thing left under "Next" that could be checked without an ear. Made on `main`, as
  nothing else was in progress. The user asked for it and the release.
* 0.22.0: three small fixes from the lists: what comes after a round that is not whole bars, the order of a song's scraps, and sliders
  that start in the middle. Made on `main`, as nothing else was in progress. The user asked for them and the release.
* 0.21.0: the smaller things left from the lists: an arrangement plays from a list, the search box finds arrangements, and a meter on
  the Try page. Made on `main`, as nothing else was in progress. The user asked for the next piece of work and its release. Nothing they
  reported is waiting.
* 0.20.0: MP3, which finishes M4. Made on `main`, as nothing else was in progress. The user asked for the next piece of work and its
  release. Nothing they reported is waiting.
* 0.19.0: that picture, and a scrap's page saved as MusicXML for score programs. Made on `main`, as nothing else was in progress. The
  user asked for the next piece of work and its release.
* 0.18.0: the mixer, on the Try page: solo, side, bass, middle and treble, evening out, a room, and a level for made-up drums. Made on
  `main`, as nothing else was in progress. The user asked for the next piece of work and its release.
* 0.17.0: drums made up for a tune or a strum, following its beat and accents, and a bar of a beat repeated over the rest. Made on
  `main`, as nothing else was in progress. The user asked for the next piece of work and its release.
* 0.16.0: a scrap or a trial is saved as a WAV and a MIDI file, in time with each other, the first of M4's exports. Made on `main`,
  as nothing else was in progress. The user asked for the next piece of work and its release.
* 0.15.0: a beat becomes drums, the first half of M4. Made on the branch `drums`, from 0.14.0, and released from `main`. The user asked
  for the next piece of work and its release.
* 0.14.0: the chords of a strum under a tune, and two versions of a take side by side, which finishes M3. Made on the branch
  `side-by-side`, from 0.13.0, and released from `main`. The user asked for the next piece of work and its release.
* 0.13.0: autotune (M3). The user asked for it on 2026-12-17, ahead of the rest of the list, and for the release.
* 0.12.0: recording along, the last of M2. The user asked for the release.
* 0.11.0: a strum becomes a chord chart, the largest thing that was left of M2. Made on the branch `strum-charts`, from 0.10.0,
  and released from `main`. The user asked for the release.
* 0.10.0: recordings can be pulled to the beat, and a fitted scrap follows the other's beat. The first item of M3. Made on the
  branch `gridding`, from 0.9.0, and released from `main`. The user asked for the release.
* 0.9.0: chords put in by hand, chord shapes and a capo. Everything in M2 that needs no real recording is now done, except recording along.
* 0.8.0: old ideas are brought up again, which finishes piece C, and with it A to C.
* 0.7.0: a scrap can go round under another, and arrangements can be kept. That finishes piece B and the first half of C.
  It was made on the branch `arrangements`, from 0.6.1, and released from `main`.
* 0.6.1 includes the cassette deck, live spectrum display, and lyrics and notes on paper scraps. Edit a scrap's
  lyrics in “A few words”. The home page shows lyric previews and song pages show the words with the recording.
* 0.6.0 added key and speed changes for recordings and trying scraps together (piece B in `plan.md`).
* Ask before committing, pushing or releasing subsequent work, unless the user's request already says to.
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

* A loose take shows as a tune and is analysed as one until the user says what it is.
* Converted scrap ledgers keep their `legacy/…` entries for good. Harmless, but untidy.
* The `songs` store from 0.4.0 should go in a later release, with a database version 4.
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
* As first built, every shifted take was silent. See "Give a stretch node its changes only through `schedule`" in `CLAUDE.md`.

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

* The key of a strum is sometimes a neighbour of the right one, a fifth away. Since 0.11.0 it can be corrected on its card.
* A loose take is heard as a tune until the user says what it is, so a strum not filed yet fits badly.
* The first play of a trial waits for the shifting: 3.4 s for 55 s of sound on the laptop. Not known for a phone.

## What C came to (0.7.0 and 0.8.0, 2026-12-16)

Going round:

* `Piece.times`: how often, or `AS_NEEDED` (0), for as long as those in its stack that do not go round as needed. The last
  time round is played to its end, even past theirs.
* One time round is whole bars, as many as there is music for; `roundBeats` corrects that. Without a beat it is the length of the
  sound and a breath.
* On top of something at the same speed (or half or double), each time round starts on that one's own beat map. The first in a
  stack goes by its own.

Arrangements:

* `Arrangement` is a `Trial` with a name and a place (a song, or none). Store `arrangements`, database version 3, ledger files
  `Arrangement (…) (…).json`. Versions before 0.7.0 pass over those files, so the ledger format and the schema did not go up.
* Kept from the Try page, listed there, on the first page, on its song and on the scraps in it. Opening one puts it on the
  bench, and Undo brings back what was there, until the app is reloaded.
* Roles are free text, with the usual ones offered.
* Keeping files any loose take in it as an idea.
* A song file has the song's arrangements, and any scraps they use from elsewhere.

Old ideas (0.8.0):

* The first page shows one idea a day at most, on paper under the deck, if one has been left alone for 14 days (`REST`). It stays
  for the day, or until it is put away. "Dig one out" and "Another" do the same at any time, for ideas of any age.
* The order is strictly by how long each has waited, and being brought up counts. `recall.ts` has the choice and
  `recall.svelte.ts` what this device remembers. Opening a scrap's page or playing it anywhere counts as looking at it. Opening the
  song it is in does not.
* Loose takes are included. An idea whose sound has not arrived yet is not.
* "Try it with something" puts it on the bench with an idea picked at random, not fitted. "Any one, at random" does that on the
  Try page. Undo brings back what was there.

Decided without asking, and easy to change if the user disagrees:

* Two weeks, and once a day. No notification on the phone.
* An idea looked at on the phone may still be brought up on the laptop, as that is not synced. Changes to an idea are, and count.
* An arrangement is tied to the take that was heard, but not to that take's settings. Transposing the scrap later is heard in
  it. If that loses somebody a find, keep a copy of `edits` on the piece.
* Deleting a scrap takes it out of what its arrangements show. The question before deleting names them. The piece itself stays,
  in case the scrap comes back.

How it was checked: `npm test`, with `SEEDS=4000` for sync, where every layout made must be found at the end unless somebody
replaced or deleted that very one. With the second of two changes thrown away on purpose, seed 21 noticed. `npm run
measure:trial`, and `npm run e2e`, screenshots looked at. Not tried: Android, and any human ear.

## Known and left alone, from C

* An idea changed on a device whose clock is wrong, and ahead, is not brought up until that time has passed.
* Ideas from before 0.8.0 count from when they were last changed. The first can come up by itself 14 days after that.

## What 0.9.0 came to: chords by hand, shapes, capo

* The chord panel has a strip with a box for each beat. Tapping an empty one puts in the chord that fits there best and is
  neither neighbour (`addChord`). Tapping a chord opens it: any chord at all can be chosen, best fits first. `moveChord` goes a
  beat at a time and stops at its neighbours. Works with no chords chosen yet, so a chart can be made from nothing.
* A chord may be put after the last note, as far as the end of the last bar. It rings for a beat (`endOf` in `chords.ts`).
* `shapes.ts` has the shapes: three that move along the neck for each quality, and a few that only go by the nut. The old
  `voicing` was for the ear only, and is now in `test/support/strum.ts`, so that the synthetic strums are what they were.
* `Edits.capo` is new; absent means none. Sync and song files carry it as part of the version, without any change. A device
  on an older version ignores it and keeps it.
* With a capo, the page names each chord twice, "E (D)": what sounds, then the shape. The shapes are named as held, with what
  they sound underneath. The chord panel says only what sounds.
* The shapes are under the music, so they are there on a phone without pressing Edit. The capo is under Edit.

Decided without asking, and easy to change if the user disagrees:

* The easiest shape is the only one shown. There is no picking another, and no finger numbers.
* The capo is never set by itself. The list only says which fret is easiest.
* Changing the capo changes how the chords sound when strummed, as it does on a guitar.

How it was checked: `npm test`, and `npm run e2e`, screenshots looked at. Not tried: Android, a guitarist, and any human ear.

## What 0.10.0 came to: pulling to the beat

* `Edits.grid`, 0 to 1, is how far each sound is pulled to a steady beat at the take's own tempo. Absent means not at all. Under
  Edit it is "Pull to the beat", in steps of 25%. Everything played with the recording follows it. Sync and song files carry it
  as part of the version. An older version ignores it and keeps it.
* It works for strums too. A strum is listened to the first time this is asked for, and the card says if no beat was found.
* `Fit.beat` in a trial: each sound goes to its place on the other's page, so both can drift. It needs the speed and the start
  fitted. "Fit them together" turns it on. Arrangements kept before have it off, and sound as they did.
* `grid.ts` has the warps. They go through Signalsmith Stretch in the same pass as key and speed.
* Fixed on the way: changing key or speed several times quickly while a take played could stop it, or leave it playing with no
  cursor and the wrong button. `starts` and `sounding` in `ScrapCard` are for that. The end-to-end run now taps quickly.

Decided without asking, and easy to change if the user disagrees:

* "Fit them together" follows the beat all the way. On a real singer that moves notes about as far as the figures in `CLAUDE.md`
  say. If it sounds unnatural, follow only the drift, by smoothing the pins over a few beats, or leave it off until asked for.
* Every sound is pulled, with no choice of only the beats or only the drift. Less strength is the way to keep some of the feel.

Known and left alone:

* It is only as good as the reading of the rhythm. A note read in the wrong place is moved to the wrong place, and an attack
  that was not there is a pin like any other. Correcting the tune by hand corrects the pull too. For a strum there is only
  Half and Double.
* Triplets and swing are pulled to sixteenths.
* A scrap follows what it is put on top of, or comes after. If the user fits the others to the second in a stack, the first does
  not follow it.
* Following a drifting tune, a riff is rendered anew for each time round, three at once. Not timed on a phone.

How it was checked: `npm test`, with `SEEDS=4000` for sync, `npm run measure:shift`, `npm run measure:trial`, and `npm run e2e`,
screenshots looked at. Not tried: Android, and any human ear.

## What 0.11.0 came to: the chords of a strum

* `roughly` now also gives `ringing`: pitch classes every 0.1 s, and the same for the lowest octave, E to E flat.
  `LISTENING_VERSION` is 3, so every recording is listened to once more, when it is next needed.
* `readStrum` in `chart.ts` gives the beat, the key and a chord for each beat. It tries all 24 keys and takes the one under
  which the chords make the most sense, which is also the key a trial fits to. If the user sets the key, the chords are chosen
  again by that one.
* It chooses from major, minor, dim, 7, m7 and maj7. It has no names for sus4, power chords or a bass note that is not the root.
* A strum's card has the controls a tune's has: key, capo, beats in a bar, half and double, bar line. "Chords" shows a box for
  each beat, with the shapes. "Play both" is the recording with the written chords strummed over it.
* `ChordStrip.svelte` is the boxes, taken out of `ChordPanel` and used for both. On a small screen, what changes a chord stays
  at the bottom while one is chosen.
* Sync and song files carry a changed chart as part of the version, as they did for tunes. Versions before 0.11.0 keep it on a
  strum and do not show it.

Decided without asking, and easy to change if the user disagrees:

* The chart is shown as a guess and is not stored. It may come out differently after an update, until the user changes a chord
  in it. From then on all of it is theirs.
* The bar line goes where the first stroke is. Someone who starts with an upstroke has to move it.
* On a phone the chart is there at once, bar by bar in a line, as it is small. The boxes come with "Chords".

Known and left alone:

* A major chord borrowed into the key is sometimes read as the key's own minor one: E in C major as Em.
* The boxes are beats, so a chord that changes between beats goes to one of them.
* A single chord left ringing can be heard as several strokes. It is then a chart of that one chord, at a made-up tempo.
* A strum not filed yet is still heard as a tune, until the user says what it is.
* The chords of a strum cannot yet be put under a tune it is tried with.

How it was checked: `npm test`, `npm run measure:strum`, `measure:trial` and `measure:shift`, and `npm run e2e`, which now
records a synthetic strum, and changes, plays, transposes and reloads its chart. Screenshots looked at. Sync was not changed,
and the long random test of it was not run. Not tried: Android, a real strum into a phone, and any human ear.

## What 0.12.0 came to: recording along

* "Play along" on the first page and on a song, and "Record over it" on a scrap and on the Try page, open `Along.svelte`: what is in
  the headphones (a click, any idea, or what is on the bench), its settings, and measuring the delay. "Record" is as it was, and
  records at once.
* `session.svelte.ts` makes the sound beforehand, count included, as one buffer, and knows what to do with the take. `Recorder`
  plays it. `along.ts` has all that can be tested without a browser.
* The count is the bar before the first note of what plays, at its own beat, and longer before an upbeat. Without a beat it is four
  clicks, 0.6 s apart.
* "Round and round" is for one scrap by itself, up to three minutes. It is the first choice if its recording is shorter than 20 s.
  Afterwards the scrap goes round as needed, and rounds before the player came in are left out.
* A take over something is put on the bench on top of it when it is filed, and also with "Later". Over a single scrap that replaces
  what was on the bench, and Undo brings it back. If the take runs on into what comes next, it goes with the last ones there, as it
  would push them back otherwise.
* `Edits.pulse` and `Piece.along` are new. Sync and song files carry them as part of the version and the arrangement. Versions before
  this keep them and ignore them.

Decided without asking, and easy to change if the user disagrees:

* A take over a tune is first offered as strumming, and over anything else as a tune.
* Nothing is moved onto the beat by itself. "Fit them together" does that, and leaves the key alone.
* The click is at 90 the first time, and then as it was last.

Known and left alone:

* Nothing notices that other headphones are in use, so the delay may be out of date. Without measuring it is what the browser says,
  with 20 ms for a microphone that says nothing.
* If a device is not equally late every time, takes land that far off. Nothing can be heard of it with headphones on. Where the
  count gets into the microphone it could be measured for each take, and that is not done.
* Without headphones, what is played is in the take as well, and is read as part of it.
* If what a take was played over was read at the wrong speed, so is the take. "Read it by that" turns it off.
* A take not filed yet loses its beat on the way to another device, as only the sound is sent.
* A take over several scraps one after another, into the second, has no beat given, as each may have its own.

How it was checked: `npm test`, `npm run measure:along`, `npm run measure:trial`, and `npm run e2e`, screenshots looked at. Sync was not
changed, and the long random test of it was not run. Not tried: any real sound card, headphones, Android, or a person.

## What 0.13.0 came to: autotune

* `Edits.inTune`, 0 to 1, is how far a voice is pulled to its notes, and `Edits.grip` how closely it is held: gently when absent,
  `quick` or `hard`. Under Edit it is "Pull into tune", in steps of 25%, for tunes only. Sync and song files carry both as part of
  the version. Versions before this keep them and ignore them.
* `retune.ts` is TD-PSOLA, written here. The stretch library moves pitch in steps too coarse to follow a voice. The
  method is old and short, so it was written rather than copied, which also leaves no licence to think about.
* It pulls to the notes on the page, not to a scale. A corrected note is sung as corrected. The singer's own tuning is kept, as
  the chords and the written tune already play at it.
* The worker does it. The last three results are kept in memory (`soundOf`). It takes about 1 to 1.5% of the length of the take on the
  laptop. Not known for a phone.
* A take recorded over another is moved to the other's tuning as well, once it is pulled into tune and fitted by key. Before that it is
  left as it was sung, as 0.12.0 did.
* `Listening` now has the pitch track. `LISTENING_VERSION` is 4, so every recording is listened to once more, when it is next needed.

Decided without asking, and easy to change if the user disagrees:

* It is off until asked for, and gentle first.
* There is no choice of scale. A note sung nearer to the wrong semitone goes to the wrong one until it is corrected in the music.

Known and left alone:

* Correcting a note while the take plays is heard the next time it is played, not at once.
* A breathy or noisy voice has been tried only as one real singer, on one stretch.

How it was checked: `npm test`, `npm run measure:tune`, `npm run measure:trial`, and `npm run e2e`, screenshots looked at. Sync was not
changed, and the long random test of it was not run. Not tried: Android, and any human ear.

## What 0.14.0 came to: chords under a tune, and side by side

* Each scrap in a trial shows its chords bar by bar, named as they sound there, with the bar that is sounding lit. A tune shows the
  ones chosen for it. One without any shows nothing.
* A strum that plays on top of a tune, or under it, has a button "Write its chords under …". They are saved on the take of the tune
  that the trial plays, as any chosen chords are. What was there before can be put back until the page is left.
* "Side by side", under Edit, is there when another version uses the same recording, which "Duplicate" makes. It lists only what
  differs. "Hear" on the other goes on from the same place. Changing a setting changes the version in use, and that is then the one
  that plays. "Use …" swaps them.
* `together.ts` and `compare.ts` have what can be tested without a browser.

Decided without asking, and easy to change if the user disagrees:

* Chords are written where they are heard, also when nothing has been fitted. Each goes to the nearest beat.
* They take the place of chords that were chosen before, rather than making another version of the take.
* Only two versions at a time, and only of one recording. Two different takes have no moments in common. They can be tried together
  on the Try page instead.

Known and left alone:

* A chord lasts until the next one, so the last one of a strum that stops early goes on to the end of the tune. "Go round" helps.
* If the tune goes round as well, only its first time counts.
* Changing the fit afterwards does not move chords already written. Writing them again does.
* A trial plays the recordings only, so chords written under a tune are not heard there.

How it was checked: `npm test`, `npm run check`, and `npm run e2e`, screenshots looked at. Sync was not changed, and the long random
test of it was not run. Not tried: Android, a real strum under a real tune, and any human ear.

## What 0.15.0 came to: drums

* `findHits` hears when something was hit, how hard, and how its sound is shared between eight bands. It is part of `listen`, so
  `LISTENING_VERSION` is 5, and every recording is listened to once more, when it is next needed. It takes 1 to 2% of a take's length
  on the laptop. Not known for a phone. Attacks are found by the same code as for strums, with its own settings (`Ear`).
* `readBeat` in `drums.ts` sorts the hits into one to three kinds, gives them drums, finds the beat, and writes a page. Which drum
  answers which decides between half and double speed, and where the bar starts. With one kind only, the first hit is on the one.
* The card of a beat has "Play drums", "Play both" and "Drums": what each sound is, with one to hear, and a box for each sixteenth.
  A change is heard at once if the drums are playing. On a phone there are two beats to a line.
* `Edits.sounds`, `Edits.drums` and `Edits.asDrums` are new. Sync and song files carry them as part of the version. Versions before this
  keep them and ignore them.
* `layerOf` (`listener.ts`, `layersOf` since 0.17.0) is how a list plays a scrap, and `sourceOf` (`mix.ts`) what a trial needs to know of one.

Decided without asking, and easy to change if the user disagrees:

* A beat plays as recorded in trials and lists until "As drums" is pressed. That is a setting on the take, not on the trial.
* There are three drums, all made in code (`kit.ts`). A stroke put in by hand is at 80%, and there is no changing how hard one is.
* The drums follow how it was played. "Pull to the beat" is the only way to make them straight.
* Told Half or Double, the first bar line stays at the same moment.

Known and left alone:

* Two drums struck at once are one sound, of a kind of their own if there are enough of them.
* Everything goes to sixteenths, so triplets and swing are written wrong, though they still play where they were played.
* A knock or a cough is a hit like any other. It can be taken out of the page, but has already had its say in the beat.
* A roll faster than about 50 ms a stroke is heard as fewer.
* Nothing adds a bar or copies one to the next. "Go round" in a trial does for a short one.
* A take not filed yet is still heard as a tune, until the user says what it is.
* "Play both" leaves out strokes put in before the recording begins. "Play drums" has them.

How it was checked: `npm test`, `npm run check`, `npm run measure:beat`, `measure:strum` and `measure:trial`, and `npm run e2e`, which now
records a synthetic beat, changes it, plays it under a strum and compares two versions of it. Screenshots looked at. Sync was not
changed, and the long random test of it was not run. Not tried: Android, anybody's mouth or table, and any human ear.

## What 0.16.0 came to: saving as WAV and MIDI

* "Save it as: Sound (WAV), Music (MIDI)" on a scrap's page, under the other buttons, and on the Try page, under the fit. On Android the
  file goes to the share menu, as a song file does. `giveFile` in `native.ts` does both, and `giveSong` uses it now.
* A scrap is saved as a trial of one piece, the take in use with every setting: key, speed, pull to the beat, into tune, and as drums
  if that is chosen. So the sound file starts where its sound does, as a trial's does, and not at the start of the recording.
* The sound is made as loud as it goes, to a peak of 0.89, 16-bit mono at the sample rate of the first recording, as `mixTrial` makes it.
  `mixTrial` now takes `keep`, so saving a scrap does not throw away what the Try page has worked out.
* The MIDI file: format 1, 480 to a quarter. A track for each piece's tune (piano), chords (steel guitar, as the shapes that are shown,
  held to the next) and drums (channel 10, kick 36, snare 38, closed hat 42). Silent pieces are left out. Named by the role and the scrap.
* Its bars and tempo are the lead's, with a tempo change at every beat that follows how it drifts. If the lead's bar line comes after
  the start, the file starts with a short bar, in sixteenths, at whatever tempo gets there. Everything else is placed by when it is
  heard, through the same `heardAt` and passes as the mix, so it is written off the beat if that is how it sounds.
* `test/support/midi.ts` reads MIDI files, written apart from the writer. The end-to-end run uses it too.

Decided without asking, and easy to change if the user disagrees:

* The MIDI follows the sound, not the page: a hum that speeds up gives a file whose tempo speeds up, and many tempo marks in a score
  program. "Pull to the beat" all the way gives one tempo. A plain page at one tempo would be `tempos: [one]` and ticks as written,
  for a scrap alone.
* Pitches are as they sound, after transposing, not the page's octave or the move onto the guitar neck.
* There is one of each file. Saving a trial as both makes two downloads, not a zip.

Known and left alone:

* A tune's notes all have the same loudness, as the page has none.
* What was played is written, not the kit's own sound: a stroke at 80% is velocity 108, whatever the drum.
* The key signature is the lead's, even when the lead is silent.
* Two pieces with the same name and role get tracks with the same name.

How it was checked: `npm test`, `npm run check`, `npm run e2e`, which now saves a tune with chords and a trial of it under a strum,
both ways, and drums going round, and reads them back. Screenshots looked at. mido, in a scratch venv, reads the files the run saved.
Not tried: any recording program or score program, Android's share menu with these files, and any human ear.

## What 0.17.0 came to: drums made up for a take

* "Drums", under Edit on a tune or a strum, offers styles: Straight, Half time, Four on the floor, Busy and Light in four, Waltz and
  Steady in three. Choosing one plays the take with them at once. "Play with drums" is then on the deck, also without Edit.
* `groove.ts` has the styles, each a bar written by hand, and `grooveFor`, which lays one over every bar the music lasts and then
  changes it to suit: a kick on the strongest eighth off the pattern's own and away from the snare (up to two a bar, by style), quieter
  in quieter bars, and a snare fill in the last beat of every fourth bar if the music is silent there. They come in on the first bar
  line, so an upbeat is sung alone. How much a note stands out is its loudness and its length up to a beat (`weightOf`). A strum has no
  loudness for each stroke, so only the length counts there.
* `Edits.backing` is `{ style, drums? }`. The style is worked out again on each reading, so Half, Double and the bar line take the drums
  along. Changing a box stores the whole pattern with its beat map, as a corrected beat is stored, and "Back to the pattern" or another
  style throws it away. A style for four in a bar is played in three as the first style for three, and the other way round.
* They play beside the recording wherever it plays: from a list (`layersOf`), in a trial (`Source.under`, at 0.6 of the take), while
  recording along over it, and in the saved WAV and MIDI (`writtenOf` puts them in `drums`, so the file gets a drums track for it). A
  trial says "with drums" on such a piece. Sync and song files carry `backing` as part of the version. Versions before this keep it and
  ignore it.
* A bar of any drums, a beat's or made up, has "Repeat →", which copies it over every bar after it (`copyBar`). The bars before stay.

Decided without asking, and easy to change if the user disagrees:

* Drums are on the take, not the trial, as chords are. Drums following a strum and drums following a tune are two different things, made
  on each. A drum part of its own, in a trial, would need a piece that is not a scrap.
* The styles, their bars and how far each follows are guesses. Light and Busy follow most, Four on the floor not at all.
* A fill only where the music stops, never under a held note. No crash cymbal, as the kit has only three drums.
* "Repeat →" copies forward only, so an intro can stay as it is.
* The kit is the one beats use, at 0.6 of the take. There is no level for it apart from the piece's.

Known and left alone:

* A soft upstroke the strum detector misses is not leaned on. In the end-to-end run the extra kick lands on "two and" instead of "one and"
  for that reason.
* The drums end with the bar the music ends in. Nothing rings on after, and there is no last hit on the next one.
* Triplets and swing are played straight, as the patterns are in sixteenths.
* Drums changed by hand stay at the same moments when the tune is corrected or read another way. Drums not changed follow the new notes.

How it was checked: `npm test` (`test/groove.test.ts`), `npm run check`, and `npm run e2e`, which now chooses drums for a strum, changes one
while they play, repeats a bar, plays them after a reload, plays them in a trial and reads them back from the MIDI file, and repeats a bar of
the recorded beat. Screenshots looked at. Sync was not changed, and the long random test of it was not run. Not tried: Android, and any
human ear.

## What 0.18.0 came to: the mixer

* Each piece on the Try page has "Mix", beside "Adjust": loudness (moved there), where it is between left and right, bass, middle and
  treble (±12 dB in steps of 3, at 200 Hz, 1 kHz and 4 kHz), "Even out" (a compressor with one knob), "Room" (how much goes into a
  reverb all the pieces share), "Its drums" when drums were made up for it, and "As it was recorded". "Solo" is beside "Silent". The
  summary line says what is set, so a closed one still shows it.
* The settings are new fields on `Piece`, filled in by `whole` for arrangements kept before. Sync and song files carry them as part of
  the layout, without any change. A device on 0.17.0 keeps them and plays the arrangement without them.
* `mixer.ts` takes the place of `mixDown` for trials (`mixDown` is still there, for the measuring tools and their tests). Each piece is
  summed, toned and evened out by itself, then placed between the speakers and sent to the room. Its made-up drums follow its level,
  side and room, but not its tone or evening out. A piece with no tone or evening out goes straight in, so a plain trial costs what it
  did. The room is Freeverb's tunings, worked out at about 16 kHz and only over the stretch where something was sent in.
* Evening out turns down by what is coming 5 ms later, as it can offline, and then brings the piece back up to its own peak. So the
  quiet parts come up. The amount moves the threshold (down to 30 dB under the peak) and the ratio (up to 6:1) together.
* Stereo: the player plays a layer with two sides, the WAV has two channels when the mix has, and the MIDI file has a pan on each
  tune and chord track. Drum tracks get none, as they share channel 10.

Decided without asking, and easy to change if the user disagrees:

* The mix is on the trial, not on a take, unlike made-up drums. A take's tone does not follow it to another trial.
* One room for all, of one size. The amount of it is the only setting.
* A piece in the middle is as loud on each side as it was in mono, which puts one all the way to the side 3 dB up.
* Made-up drums are not toned or evened out with the take they go with.
* "As they were" leaves the mix alone. "As it was recorded", in "Mix", leaves solo alone.

Known and left alone:

* While recording along, what is in the headphones is folded to mono. The side and the room are lost there.
* Every change mixes the whole trial again, room and all. Fine for a minute of trial on the laptop. A three-minute one with all of it on
  takes 4 s on the laptop, and more on a phone.
* There is no mix for one scrap by itself. A scrap's own page plays it plain. (A meter came in 0.21.0.)

How it was checked: `npm test` (`test/mixer.test.ts`, and the MIDI tests for solo and pan), `npm run check`, and `npm run e2e`, which now
puts the strum to the left and the tune in the room, plays it, saves it and reads both sides back, then solos the tune and finds the MIDI
file and the WAV have only the tune. Screenshots looked at. Sync was not changed, and the long random test of it was not run. Not tried:
Android, and any human ear.

## What 0.19.0 came to: the take drawn out, and scores

The take drawn out:


* On a scrap's card, when "Edit" is on, under how it is read: a strip with the recording's peaks (the loudest sample in each 10 ms,
  against the take's loudest, so that a quiet take is as tall as a loud one, and not in dB, which drew every stroke of a ringing strum
  at full height), a mark where each strum, note or hit was heard to
  start, the beats and numbered bar lines it is read by, the chords at their places, and drums (made up, or a beat's own) in three
  lanes, hats at the top as on the page. A red cursor follows what plays.
* Everything is at moments of the recording as it was made (`picture.ts`), whatever its speed or warp, so nothing there has to know
  about either.
* − and + zoom it, up to 32 times, and it scrolls to keep the cursor in view. Tapping it plays from there, with the drums if there are
  any, and leaves a dashed mark.
* "The one is here" moves the bar line as little as it can so that the beat nearest the cursor, or the mark, is the first of a bar. It
  goes through `barShift` as the arrows do, or through `shiftBar` for a corrected tune, and goes on playing. Each reader puts the bar
  line its own way, so it tries a beat at a time through the take's own reader (`oneAt`) instead of working the sign out.
* The peaks are read from the recording once it is in view, and a few dozen are kept (`peaksOfRecording`), so a song page does not
  read every recording at once.

Known and left alone:

* There is nothing for a beat found half a beat off (the "and"s taken for beats). The picture shows it. Half and Double do not
  choose which half.
* The strip is drawn whole, which a canvas allows up to 30 000 pixels across. A very long take is zoomed in less far.

How it was checked: `npm test` (`test/picture.test.ts`: the peaks, the columns, the beat lines, and the one put where it is asked for
through the readers of a strum, a hum, a beat and a corrected tune), `npm run check`, and `npm run e2e`, which on the strum with drums
finds the picture drawn and labelled, plays from a tap with the cursor there, zooms, puts the one where it was tapped, finds the chords
moved, and undoes it. Screenshots looked at. Not tried: Android, and whether it helps the user with their own strum.

Scores:

* "Score (MusicXML)" on a scrap's page, after WAV and MIDI. `musicxml.ts` has `scoreOf`, which works out the page as the card does, and
  `musicXml`, which writes it. `giveScore` in `platform/export.ts` saves it, through the share menu on Android. The file ends `.musicxml`.
* A tune is one part, "Guitar", with two staves: notation in a treble clef an octave down, as guitar music is written, and tab, with the
  capo on it and the frets counted from it, as alphaTab draws them. Notes are spelt in the key with `spell` (`chords.ts`, which chord
  names now use too), split as `splitLength` splits them for the page, and tied across bar lines and chord changes. Chords are named
  above as they sound, each with a diagram of the shape the card shows, drawn above the capo, and "Capo n" is written at the start.
* A strum's chords are written as those shapes, held until the next chord, in notation and tab, with names and diagrams above.
* Drums, a beat's own or made up for a tune or a strum, are a part of their own, "Drums", with as many bars: kick, snare and closed hat,
  hats with crosses, hits that fall together as one chord, each as long as the gap after it within the bar. How hard each was hit is in
  `dynamics`, as the MIDI file has it.
* One tempo, the take's own times its speed, and its beats in a bar. Nothing before the first bar line, as on the page.

Decided without asking, and easy to change if the user disagrees:

* One scrap at a time. A trial has no one page: its scraps need not share a key, a tempo or bar lines, and the MIDI file is for that.
* A hummed tune is written for guitar, as the card shows it, not for a voice.
* Diagrams show the shape above the capo, as printed music does, while the names say what sounds. The page's "E (D)" has no place in
  a chord symbol, so a score program shows "E" with a D shape under it.
* Drums are one voice, stems up, rather than hands above and feet below.

Known and left alone:

* The words of a scrap are not in it. They are not tied to notes.
* A note that cannot be fingered is kept in the notation and is a rest in the tab. The card has a rest in both. Since the tune is moved
  by octaves to fit the neck, that is rare.
* Triplets and swing are written as sixteenths, as on the page.

How it was checked: `npm test` (`test/musicxml.test.ts`: pages written by hand, and a synthetic hum, strum and beat through `scoreOf`,
read back with alphaTab's importer by `test/support/musicxml.ts`), xmllint against the MusicXML schema, and music21 in a scratch venv,
on four files. `npm run e2e` saves the score of the tune with chords and of the strum with drums made up for it, and reads them back.
Not tried: MuseScore or any score program a person uses, Android's share menu with this file.

## What 0.20.0 came to: MP3

* "Sound (MP3)" on a scrap's page and on the Try page, after "Sound (WAV)". `giveMp3` (`platform/export.ts`) makes the same mix as the
  WAV, as loud as it goes, and encodes it in a worker of its own (`mp3.worker.ts`), which goes when it is done.
* Every encoder there was to copy (LAME, shine, lamejs, wasm builds of LAME) is LGPL, and the repository has no licence of its own, so
  `src/core/dsp/mp3.ts` is an encoder written here: MPEG-1 Layer III, constant bit rate, 160 kbit/s mono or 256 joint stereo (always
  mid and side), long blocks only, with the bit reservoir. A rate MPEG-1 does not have (not 32, 44.1 or 48 kHz) is resampled first.
  Above 17 kHz is left out. An Info frame first gives players the length.
* The fixed tables of the standard (Huffman codes, the synthesis window, the band edges) are in `mp3tables.ts`, made by
  `tools/mp3tables.mjs` from PDMP3 (Unlicense), each code checked by decoding it through minimp3's (CC0) own tables. PDMP3 points its
  table 33 at the wrong place; the script reads it from where it is.
* The model of hearing is simple and written by hand: band energies spread on the Bark scale, 12 to 18 dB under, the threshold in quiet
  with full scale as 90 dB, and no more than twice the last granule's, against pre-echo. Each band is quantised as coarsely as its
  mask allows, scalefactors making up the difference; too many bits makes all of it coarser, and bits the reservoir cannot keep make
  all of it finer. A frame's bits are shared by how much each granule needs (`need`).
* An MP3 starts 1057 samples (22 ms at 48 kHz) after the WAV, as nothing in it tells a player to skip them. A LAME tag would, but players
  only read it when it says LAME or ffmpeg made the file, and it would not be true. So the WAV is the one in time with the MIDI file.

Decided without asking, and easy to change if the user disagrees:

* One quality, no choice: 160 mono, 256 stereo. `encodeMp3` takes `kbps` if a choice is wanted.
* Mid and side always, never left and right.
* The MP3 is for sending and listening. The WAV stays the one for a recording program.

Known and left alone:

* No short blocks. They came in 0.23.0, below.
* Encoding takes about 40 ms a second of sound in mono and 70 in stereo on the laptop: 13 s for three minutes of a stereo trial. Not
  timed on a phone. The filter bank is a third of it; a fast DCT for the polyphase matrix would help.
* SNR is all that was measured, and it is not hearing. LAME shapes its noise to be heard less and can score lower and sound better.

How it was checked: `npm test` (`test/mp3.test.ts`: the tables complete and prefix-free, the filter bank through the decoder's own half
written from the standard (`test/support/mp3.ts`) back within 60 dB, the frames, the reservoir never pointing too far back, padding at
44.1 kHz, silence costing nothing, resampling; and, where ffmpeg is installed, read back by it), `npm run measure:mp3`, and `npm run e2e`,
which saves a tune and a stereo mix as MP3 and has Edge decode them against their WAVs. Not tried: Android's share menu with an MP3, any
other player, and any human ear.

## What 0.21.0 came to: playing arrangements from lists, finding them, and a meter

* Every list of arrangements (home, a song, a scrap, the Try page) has a play button on each, as the ideas have. `hearArrangement`
  (`store.svelte.ts`) lays it out with `laidOut` (`platform/mix.ts`), as the bench would: each piece the take it names, pieces whose
  scrap or sound is not here left out. It is mixed with `keep` false, so what the bench has worked out stays. While it plays, `heard.id`
  is the arrangement's, so anything else from a list stops it, and the cassette deck names it and its Stop stops it.
* The search box and the chips on the home screen find arrangements too: by name, song, and the names and roles of what is in them. A
  tag finds those with an idea that has it, and "Not in a song" those with my ideas. While looking, those found are listed among the
  ideas under "Arrangements", and the list in the other column goes, so that nothing shows twice.
* The Try page has a meter under the picture once something has played: a bar for each side, or one for a mono mix, from −48 to 0 dB,
  with a mark for the loudest that falls back at 18 dB a second. It reads the mixed samples (`meterOf`, `levelAt` in `mixer.ts`), in
  stretches of 25 ms, looking at the one before as well, so that a hit between two frames of the screen is still seen. Under it: the
  loudest of the whole mix, and how far all of it was turned down, if something would have been too loud (`turnedDown`, said from
  1 dB). It goes when the trial is changed while stopped, as it would describe another mix.

Decided without asking, and easy to change if the user disagrees:

* The meter is on the Try page only, as nothing else is mixed. A scrap's own page has none.
* It is in dB, evenly spaced, as most meters are. The spectrum on the cassette deck stays as it was.
* An arrangement playing from a list goes on when it is opened, until something else plays.

Known and left alone:

* An arrangement played from a list is mixed from scratch unless it is the one on the bench, so a long one with shifted pieces takes a
  while to start. The button says Stop at once.
* The meter shows what is in the file, not what comes out of the speakers after the system's own volume.

How it was checked: `npm test` (`test/mixer.test.ts`: each side followed as loud as it is, one reading for a mono mix, a one-sample hit
seen in the next stretch, decibels, and how far the whole was turned down), `npm run check`, and `npm run e2e`, which on the phone finds
"Loop of it" by "chorus" and by "ode" with the ideas, and only there, plays it from the list until sound comes out and changes, stops it
from the deck, and on the laptop sees two bars of the meter move on a stereo mix. Screenshots `phone-found.png` and `try-meter.png`
looked at. Not tried: Android, and anybody using it.

## What 0.22.0 came to: three small fixes

* After a piece that goes round, what comes next on the bar (`barFor` in `trial.ts`) counts bars from the start of its last time round.
  When a round had been made a beat longer or shorter than whole bars, they were counted from the first, which put the next piece off
  the bar of what was last heard. Bars of pieces played on top of each other are counted as before.
* A song's scraps can be moved up and down its page with ↑ and ↓ beside each name. The order is on the song (`order`, `inSongOrder` and
  `movedIn` in `model.ts`), and syncs and goes into song files with it. Scraps it does not name come after, as first recorded, which is
  how every song stays until somebody moves one. "Try them together" and the home screen's list of what is in a song follow it.
* The sliders on the Try page are drawn by the app: filled from the middle for the side, bass, middle and treble, from the start for the
  rest, as far as the thumb, also while dragged (`filled` in `TryPage.svelte`).

Decided without asking, and easy to change if the user disagrees:

* Two orders made on two devices apart: the later one wins, whole, as for a title. Neither is half kept.
* ↑ and ↓, not dragging, as the Try page has.

How it was checked: `npm test` (the round of nine beats fails without the fix), `npm run check`, and `npm run e2e`, which moves Strum
above Tune in Ode on the phone, finds it so on the home screen and after a reload, moves it back, and checks the slider of a piece to the
left. Screenshots `phone-order.png` and `try-mix.png` looked at. Not tried: Android, and anybody using it.

## What 0.23.0 came to: short blocks for MP3

* Where something starts at once, the MP3 encoder (`mp3.ts`) codes the granule as three short blocks of 192 samples instead of one of
  576, so the noise of coding the attack stays within a few ms of it. Blocks either side take the start and stop windows, in the order
  the standard needs (`typeAfter`), and both channels of a stereo file switch together, as mid and side need.
* What counts as an attack (`attackIn`): the filter bank's 32 subbands in six groups, about an octave each, and a group's energy in 4 ms
  ten times what was near it in either of the 8 ms before, counting a tenth of the groups either side, and above about -60 dB. It
  looks one granule ahead, from subband samples it makes anyway, so the file starts where it did.
* The cap on noise, twice what was hidden just before, now goes from window to window inside short blocks and across between short and
  long, through what each line could hide (`masking`). Without that, a short window that held the start of a stroke let its noise into
  the quiet before it, and short blocks were worse than none.
* Each short window has its own subblock gain; the scalefactors, the two Huffman regions split at line 36, and the side information
  follow the standard. Mixed blocks are not used.
* The short band tables are in `mp3tables.ts`, read by `tools/mp3tables.mjs` from PDMP3 and checked against minimp3's, like the rest.
  `test/support/mp3.ts` decodes every kind of block, written from the standard apart from the encoder.

Decided without asking, and easy to change if the user disagrees:

* The thresholds (ten times, a tenth of the neighbours, -60 dB, twice) were chosen on synthetic strokes, a synthetic hum, and the real
  singer and band from sam, by reading the numbers. Nobody has listened.
* `encodeMp3(…, short = false)` keeps every block long. It is there to measure by, not offered to the user.

Known and left alone:

* On the synthetic beat it changes nothing that matters: its mouth sounds start softly, and the old cap already kept noise out of
  the gaps. What is left there against LAME (1.3 dB more in the 15 ms before a hit against 0.7) is the quiet between hits being coded
  at the threshold of hearing, not smearing: noise there is only 0.4 dB above the 15 ms before (LAME 0.1).
* A stretch that stops dead in the middle of a wave is a click and gets short blocks, which is right.

How it was checked: `npm test` (`test/mp3.test.ts`: the filter bank back within 60 dB through every kind of block at all three rates, a
click in the short window that holds it, the energy of a short window, block types in an order the standard allows and the same on
both sides, none in a hum that fades out, strokes with at least 5 dB less noise before them than with long blocks only, and short blocks
at 44.1 and 32 kHz read back by ffmpeg), `npm run measure:mp3`, which now has a row with long blocks only and a take of strokes, and
`npm run e2e`. Not tried: any player but ffmpeg and Edge, and any ear.

## Next

Without the user, in this order unless there is a reason for another:

1. Nothing small is left that is worth doing without the user. From the lists above, the next might be paging or grouping the home list
   if it grows long, or a mix for one scrap by itself, but neither has been asked for.
2. A faster polyphase filter for MP3, if a phone is slow to make one.

With the user, once they have time: any change to how hard a recording is pulled to the beat or into tune, to the odds in
`harmony.ts` and `drums.ts`, to the styles in `groove.ts`, or to how the kit sounds.

## Known and left alone

Sync:

* `SyncFolderPlugin.java` has been compiled and never run. If the phone misbehaves, look at whether Syncthing notices files
  the app writes, whether Android changed their names, and how long listing the folder takes.
* If a song is deleted on the only device that has its audio, while another device that has only the song so far goes on
  with it, the song comes back without sound.

Notes and chords:

* Chords start on beats, never between them. In three-four, suggested chords change only at bar lines.
* A capo high enough to leave the lowest note of a tune off the neck moves the whole tune up an octave, on the page and when the
  written tune plays. The page says so.
* Suggested chords follow the key. If that is wrong, so are they, and nothing says so. The odds in `harmony.ts` are guesses
  until somebody has listened.
* Changing beats in a bar on a corrected tune moves the bar lines but not the notes or chords.
* `octaveToFit` looks at the whole tune. Moving one note off the end of the neck moves everything by an octave.
* The note tools cover about a third of a phone screen.

## Waiting on the user

0. Recording along, first: measure the delay on the phone and on the laptop, a few times over, and see if it is the same each time.
   Then record something over a strum and hear whether it lies where it was played. And whether Android lets the app play and
   record at once, without turning down what plays or sending it to the earpiece.
1. How a voice pulled into tune sounds, gently and hard. The files from `npm run measure:tune` are a quick way to hear it on a real
   singer. Then how a shifted voice sounds, how one pulled to the beat sounds, and whether two fitted ideas sound together.
2. How real hums came out, and whether the Android app records cleanly, sends a song, and updates over the top. An
   update from 0.4.0 to 0.15.0 on the phone is the first real test of the database upgrade with real songs.
3. Whether the chords written for a real strum are the ones played, and whether they land on the right bars when written under a tune.
4. Whether a beat comes back right, beatboxed and tapped, on the phone: is every hit found, are the sounds told apart, does the bar
   start in the right place. Keep the ones that go wrong. And whether the kit is worth listening to.
5. Whether the suggested chords sound right, and whether the shapes and the capo offered are what a guitarist would play.
6. Whether sync works on the real phone with Syncthing.
7. Whether a saved WAV and MIDI open in the user's own recording or score program, line up there, and come through the share menu
   on the phone.
8. Whether drums made up for a real hum or strum keep with it, which styles are worth keeping, and whether the extra kicks and fills
   sound like a drummer or like a mistake.
9. How the mixer sounds: whether the room is a room, whether "Even out" helps a hum, and whether the tone steps are big enough.
10. Whether the picture of a take makes it easy to line the drums up with their own strum, and what was still hard.
11. Whether a saved score opens in the user's own score program, and whether its notation, tab, chord diagrams and drums look right there.
12. How a saved MP3 sounds against its WAV, on headphones: a hum, a strum, drums, and a mix with something to the side, and whether
    anything is smeared in front of a strum or a hit. The files from `npm run measure:mp3` in `.mp3/` have LAME's beside them, at the
    same bit rate, for comparison, and `strokes` is the hardest case.
13. Whether the meter is worth its room on a phone, and whether playing an arrangement from a list is how they would want to hear one.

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
* `python3` on Windows writes CRLF unless the file is opened with `newline=''`. The repository is LF. A whole-file diff means that.
* The mixer's timing test ("three minutes of four pieces … in a few seconds at most") fails in a full `npm test` while the laptop is
  busy (on 2026-12-18 Creative Cloud was, at 15 to 18 s against its 10), and passes by itself. It is a measure of the machine as much as
  of the code.
* `audible` in the end-to-end run can pass on what the speakers last had, as the player suspends its context when it stops a stretched
  layer and the analyser keeps its last samples. `sounding` needs the sound to change from one look to the next. Use it for anything new.
  The old checks were left as they were.
* Another session may be working in this folder at the same time. It has happened. Look at `git status` before you start,
  and again before you commit.
