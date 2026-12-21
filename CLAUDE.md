# My Song Book

A scrapbook for musical ideas: the equivalent in sound of notes written on a hanky and glued to the right page. A song is
a page of scraps, hummed or strummed at different times, in different keys and at different speeds. The user plays with
them, tries one as the chorus and another as the bridge, shifts one to fit the other, and stumbles on something good.

So: **scraps do not have to agree.** Never need them to share a key, tempo, metre or beat, and never treat it as a
fault when they do not. Fitting them together is something the user does for fun, with the app's help, automatically or
by hand, and can always undo. **Scraps do not have to belong anywhere either.** One can sit among the general ideas, be
glued into a song, and be moved to another. And **no idea is ever forgotten**, however small or badly it fits.

Notation, tab, chords, beats and the mix serve that. They are not the point of it.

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
npm run measure:strum  # key, tempo and chords of synthetic strums, and of a real guitar stem from sam
npm run measure:beat   # hits, drums, tempo and bar lines of synthetic beats, and of a real kit from sam
npm run measure:shift  # shifts a hum in Edge and reads it back; WAVs to listen to in .shift/
npm run measure:trial  # fits hums to strums and reads them back; mixes to listen to in .trial/
npm run measure:tune   # pulls a synthetic hum and a real singer into tune and reads them back; WAVs in .tune/
npm run measure:along  # records along in Edge, with a microphone that hears what is played; says how far off takes land
npm run measure:mp3    # the app's MP3 against LAME, both read back by ffmpeg; files to listen to in .mp3/
```

Run Vitest through these scripts. Called directly from a terminal whose path starts with a lowercase `c:` it
loads itself twice and every file fails with "failed to find the current suite"; `tools/vitest.mjs` prevents that.

`python` on this machine is 2.7; use `python3`. librosa is not installed.

## Layout

| Path | What it does |
|---|---|
| `src/core/` | Pure TypeScript: no DOM, no Svelte, no Web Audio. Everything here is unit-tested |
| `src/core/model.ts` | Song, Scrap, Version, Recording |
| `src/core/legacy.ts` | Songs as 0.4.0 kept them, with parts inside, and how they become scraps |
| `src/core/dsp/` | Pitch track, note segmentation, pulling a voice into tune, resampling, WAV |
| `src/core/music/` | Key, rhythm (beat map), corrections, chords and suggesting them, chord shapes and the capo, tab fingering, notation (alphaTex) |
| `src/core/music/chart.ts` | The chords of a strum: its beat, then a chord for each, under the key that makes most sense of them |
| `src/core/dsp/hits.ts`, `kit.ts` | When something was hit and what colour it has; a drum kit made from nothing |
| `src/core/music/drums.ts` | A beat written out: hits sorted into kinds, what each stands for, the bar line, changes by hand |
| `src/core/music/groove.ts` | Drums made up to go with a tune or a strum: styles written by hand, changed to follow its accents |
| `src/core/music/grid.ts` | Warps: moving the sounds of a recording in time, onto a steady beat or another scrap's |
| `src/core/trial.ts` | Trying scraps together: the fit, where each piece goes, going round |
| `src/core/mixer.ts`, `dsp/effects.ts` | The mix of a trial: solo, level, side, tone, evening out, a room, stereo or not; its meter |
| `src/core/along.ts` | Recording along: clicks, the count, the beat of a take, where it goes in a trial, the delay of a device |
| `src/core/together.ts` | The chords of scraps that play together, and those of a strum written under a tune |
| `src/core/picture.ts` | A take drawn out: its peaks, and where its beats, bars, chords and drums fall |
| `src/core/compare.ts` | What sets two versions of a take apart, in words |
| `src/core/arrangement.ts` | A trial that has been kept, with a name and what each scrap is in it |
| `src/core/export.ts`, `midi.ts` | A trial, or one scrap, as a MIDI file in time with its sound file; MIDI files written |
| `src/core/musicxml.ts` | A scrap's page as MusicXML: notation and tab, chords and their shapes, drums |
| `src/core/dsp/mp3.ts`, `mp3tables.ts` | An MP3 encoder written here, and the fixed tables of the standard (`tools/mp3tables.mjs` made them) |
| `src/core/recall.ts` | Which old idea to bring up, and any other idea to try with one |
| `src/core/sync.ts`, `ledger.ts` | Keeping a shared folder and this device the same; who changed what |
| `src/core/transcribe.ts` | The whole chain: samples → written tune |
| `src/platform/` | Microphone, storage, playback, the analysis worker, song files, saving WAV and MIDI (`export.ts`) |
| `src/ui/` | Svelte components |
| `test/` | Unit tests, and `test/support/` synthetic hums |
| `tools/` | End-to-end run, and the real-vocal measurement |

## Rules that are easy to break

**A recording is never modified.** Timing, tuning and key changes are settings on a Version, applied when
playing or drawing. Two versions, or two scraps, may share one recording, so deleting one must not delete audio
another still uses.

**Key, transpose and beats in a bar are settings on a version** (`Edits`), not on a song or scrap. Two takes of one
idea may be sung in different keys, and undo covers them. Absent means the guess, no transposing, four in a bar.

**Save first, analyse second.** The audio goes to storage the moment recording stops, before any analysis and
before asking where to file it. An idea that is lost cannot be hummed again. An unfiled take is listed on the
home screen until it is filed or deleted.

**Transpose and speed move the recording as it plays, never the audio.** `shiftOf(edits)` says how. `player.ts` sends
a shifted layer through Signalsmith Stretch and an unshifted one straight out, so a take nobody has shifted sounds exactly
as recorded. Everything played with the voice (written tune, chords, both) follows the same key and speed. `octave` moves
only the page. `speed` is how fast it plays; `tempo` is how the take is read, and they are not the same thing.

**The stretch worklet loads from its own file** (`moduleUrl`), not the blob URL the library would make, which a web view
may refuse. A stretch node works on silence for as long as it exists, so nodes are kept and used again, and the audio
context is suspended when nothing plays.

**Give a stretch node its changes only through `schedule` in `player.ts`.** The node's own `schedule` forgets every change still
to come, so scheduling a start and then a stop cancels the start and plays nothing. A warp needs many changes, and gets them by
passing `outputTime: NaN`, which relies on how version 1.3.2 is written. So the version is exact in `package.json`. Do not
raise it without `npm run measure:shift`. Every shifted take was silent because of that, while every test passed: the
cursor follows the clock, not the sound. The end-to-end run now listens to the speakers (`audible`). Use it for anything new
that plays.

**Times in `Traits` are as heard, not as recorded.** `edits.grid` pulls a take to a steady beat, and `traitsOf` gives its start, end
and beats after that, with the `warp` that took them there. `momentAt` goes back to the recording and `heardAt` forward. The
page and how the take is read (`write`) know nothing of it: `beats` there are always as recorded, and chords are saved on those.

**Pulling into tune is done before everything else** (`edits.inTune`, `retune.ts`). It changes the samples and not when anything
happens, so shifts, warps and the cursor know nothing of it. Get a take's sound from `soundOf` or `soundOfVersion` in `listener.ts`,
never straight from `loadRecording`, or it will be heard out of tune in that one place. Only for a tune, as it needs one note at a time.

**The page says which notes to pull to, and the recording when they were sung** (`retuneOf`). The page has them where the rhythm puts
them, which on a real voice is far enough off to pull the start of one note to the one before.

**A scrap that follows another's beat is moved differently each time round,** so each time is rendered by itself, a few at once.
The one the others are fitted to is never moved.

**A trial changes no scrap.** The fit and the nudges are on its pieces (`trial.ts`), never in `Edits`. It is kept in
`localStorage` so that a find is not lost, and is not synced. Nothing is fitted until the user asks, and every change goes
through `change` in `trial.svelte.ts`, which is what makes Undo work. The one exception is the button that says it writes a
strum's chords under a tune (`putChords` in `TryPage.svelte`). That is a setting on the tune's take, so the trial's Undo leaves it
alone, and it has a button of its own to put back what was there.

**Chords go under a tune where they are heard, not where the pages say** (`chordsUnder`). From the strum's recording to the time of
the trial, and from there to the tune's recording and its page. So fits, nudges, warps and going round need no mention there, and
two scraps that do not agree still get what they sound like. Which note it is goes by the tuning of both.

**Two versions of one recording share its moments, not their seconds.** Going from one to the other as they play goes through
`momentAt` and `heardAt`, each with its own warp and speed (`nowAt`, `hearSide` in `ScrapCard.svelte`). The page on show is always
that of the version in use.

**A scrap is saved to a file as a trial of one piece** (`alone` in `platform/export.ts`). So its WAV and its MIDI both come out of
`layOut`, and start at the same moment, as a trial's do. The MIDI file's bars and tempo are those of the lead, following it as it
drifts, with a short first bar if its bar line comes after the start (`midiOf`). Everything else goes where it is heard, on the beat
or not. Notes are named in the lead's tuning, as `chordsUnder` names chords.

**A kept arrangement changes only when the user says so.** The bench (`trial.svelte.ts`) remembers which arrangement it
came from and how that was then. Playing about leaves the arrangement alone until "Keep the changes". Each piece kept names
the take that was heard (`versionId`), so that a new take of a scrap does not change a find. The scrap's own key, speed and
corrections do still come through, as an arrangement holds no copy of them.

**Two changes to one arrangement become two arrangements** (`partArrangement`), never half of each. The one that lost gets
an id worked out from what is in it, the same on every device, and its ledger is remembered before the disagreement is
closed. The other way round would lose it.

**Pieces go by their own id in `layOut` and `mixTrial`**, not by scrap, as two pieces may play different takes of one scrap.

**Going round follows the grid, not a fixed length**, when a piece plays on top of another at the same speed. A hum is not
steady, so a riff repeated at a fixed length drifts off it.

**A trial is mixed before it plays** (`mix.ts`), with shifted pieces rendered offline and kept. Live stretch nodes would cost
a phone one each, all the time, and could not be given their starts in advance.

**The mix is on a trial's pieces** (`pan`, `solo`, `low`, `mid`, `high`, `even`, `room`, `drumLevel`), never on a scrap, and goes
through `change` like the rest. `mixTracks` does all of it in plain TypeScript, so what plays and what is saved are the same arithmetic,
and so is what is tested. A piece in the middle is as loud on each side as it was in mono, so a trial nobody has mixed sounds as it did.
The mix comes back as two sides, and as one array for both when nothing is to the side or in the room: then the WAV is mono. What
plays while recording along is folded to one (`monoOf`). Use `audible` for which pieces are heard, never `volume` alone, or a soloed
trial will be heard whole in that one place.

**The meter reads the mix, not the speakers** (`meterOf`, `levelAt`). The mix is made before it plays, so its own samples say how loud it
is at the cursor's moment, with nothing to fall out of step. When something would have been too loud, the whole is turned down, and
`turnedDown` says by how much, as nothing else would tell the user why turning one piece up made the rest quieter.

**An arrangement plays from a list as it would on the bench** (`laidOut` in `platform/mix.ts`, `hearArrangement`), without being put
there. It is mixed with `keep` false, so the bench's own pieces are not thrown away. While it plays, `heard.id` is the arrangement's, and
the cassette deck names it and stops it.

**What plays while recording plays in the recorder's own audio context.** Only then do a take and what was in the headphones go
by one clock. The capture worklet says at which frame the take began (`began`), and `backingAt` comes from that. `player.ts` has
another context, so never play a backing through it.

**The delay of a device is kept on the device** (`lag.ts`, `localStorage`), never synced. It is taken off once, when the take is
made (`oneIn` in `session.svelte.ts`). After that, every time in a take is as the player heard it, and nothing else may correct for it.

**A take played to a beat is read by that beat** (`edits.pulse`), and so is never guessed at. `tempo` can then only halve or double
it. It is on the recording as well, so that a loose take has it, but only `edits` is used, and only `edits` is synced.

**The count is left out of a take only if nothing was played in it** (`beforeTheOne`), before the take is stored. Any sound between
the clicks may be an upbeat, and then all of it is kept.

**A piece recorded over another remembers where** (`along` in `trial.ts`): a moment of the other's recording, not of the trial. So
it goes where the other goes. Fitting its key or speed means moving it as far as the other has been moved since, with no guess at
what key it is in. Off the other, `along` is kept and does nothing.

**A loose take is shown as a scrap but not stored as one.** `looseScrap` makes one up, marked `loose`, for each
recording no scrap uses. It is never synced. `save` turns it into a real scrap the first time the user changes
anything on it. So `Local.scraps()` and `swapScrap` must leave loose ones out.

**The order of a song's scraps is on the song** (`order`, `inSongOrder`), not on the scraps, so moving one changes one item. Scraps it does
not name come after, in the order they were first recorded, which is how every song was before. An id left over from a scrap that went
to another song means nothing. Older versions carry the field without knowing it, as song fields sync one by one.

**Deleting a song keeps its scraps and arrangements**, among the ideas. Deleting a scrap deletes its audio, unless another scrap uses
it. Removing a version keeps its audio as a loose take. A scrap always keeps its last version.

**Every idea comes up before any comes up twice** (`longestWaiting`). Being brought up counts as a turn, so no random choice or
weighting there: that would let one be forgotten. Call `attend` from anything new that opens or plays a scrap. What has been looked at
is kept in `localStorage`, not on the scrap and not synced, as looking changes nothing and must not move `updatedAt`.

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

**A strum's chart is worked out each time, until the user changes it.** `readStrum` is in `write`'s quick half and works from
`rough.ringing`, as the chords depend on the key, the tempo and the bar line. `edits.chords` is absent until the user changes
one, and then holds the whole chart and wins. An empty chart there means every chord was left out, which is not the same as
absent. For a tune there is no such difference.

**Hits are compared with each other, never with a drum.** Nobody's table sounds like anybody else's. `kindsOf` sorts the hits of one
take into kinds that sound alike, and the darkest is guessed to be the kick. `edits.sounds` is what the user says instead, darkest
first, and its length is how many kinds there are.

**What the user calls a sound does not move the bar lines.** `beatRhythm` goes by its own guess at the drums, or renaming one
could shift the whole page. `edits.drums` is a beat changed by hand, with the beat map it was written on, as `edits.chords` is.
Changing `sounds` then goes through `rename`, so that the changes stay.

**A score is the page, and a MIDI file is the sound** (`musicxml.ts`). The MusicXML file is what the card shows, bar by bar at one
tempo times the speed, with the key, transposing, octave and capo of the version in use. Nothing in it is placed where it is heard,
unlike `midiOf`, so it is for one scrap only. Notes are written as they sound, in a treble clef an octave down, and the tab is counted
from the capo. A strum's chords are written out as the shapes that are shown. Test it by reading it back with alphaTab's importer
(`test/support/musicxml.ts`), never with the writer's own arithmetic.

**MP3 is encoded by code written here** (`mp3.ts`), as every encoder there is to copy (LAME, shine, lamejs) is under the LGPL. The
tables of the standard in `mp3tables.ts` were read out of PDMP3 (Unlicense) and checked against minimp3 (CC0) by `tools/mp3tables.mjs`.
Never take code or tables from LAME, shine or ffmpeg. LAME is used only by `measure:mp3`, through ffmpeg, to measure against. An MP3
starts 1057 samples (`MP3_DELAY`) after its WAV, as nothing in it tells a player to skip them, so the WAV is the one in time with
the MIDI file. It is made from the same mix as the WAV, in a worker of its own.

**A take is drawn as it was recorded** (`picture.ts`, `TakePicture.svelte`): its peaks, what was heard to start, its beats, chords and
drums, all at moments of the recording, whatever its speed or warp. "The one is here" tries the bar line a beat at a time through the
take's own reader (`oneAt`), as each reader puts it in its own way.

**A kit is never stretched.** With `edits.asDrums` a beat is heard as drums from a list and in a trial. Its strokes are moments of the
recording (`strokesOf`), and are put where those are heard (`strokesHeard`), so warps, fits and speed need no mention there. Play
a scrap through `layersOf` or `sourceOf`, or it will be heard as recorded in that one place. The card's own "Play recording" always is.

**The groove is the beat map.** Drums play where the hits were played, and "Pull to the beat" takes them to a steady one. There is no
other setting for it.

**Drums made up for a tune or a strum are on its version, as chords are** (`edits.backing`, `backingOf`). They are written on the take's
own beat map and played at moments of its recording (`strokesUnder`), so they drift as it drifts and go wherever it goes, through
warps, fits, speed and going round, with no mention of any of those. The style is worked out again on each reading, so a new bar
line takes the drums with it, until a box is changed by hand. Then `backing.drums` holds the whole pattern, with its beat map, and
wins. They play beside the recording, never instead of it: in `layersOf`, `sourceOf` (`under`) and `writtenOf`, which is how the
list, a trial, and a saved file hear them. The patterns and how far they follow are opinions, like the odds in `harmony.ts`.

**The odds in `harmony.ts` are opinions.** They are written by hand. Do not replace them with Chordonomicon's, which
are CC BY-NC, while this repository is public. Change them because of how something sounded to a person.

**A capo moves the hands, never the sound.** `edits.capo` changes the tab, the chord shapes and how the strings are strummed,
and not the key, the chords or the recording. Everything outside `shapes.ts` keeps chords as they sound; `shapeOf` and
`handsKey` give what the hands play, for showing only. Never save those. alphaTab is given the notes as they sound and the capo,
and counts the tab from it.

**The shapes in `shapes.ts` are written by hand**, as a search finds ones that are correct and that nobody uses. What is
strummed is the shape shown. The costs decide which shape and which capo are easiest, and are opinions too.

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

**Songs, scraps and arrangements on display are the ones to sync.** `swapSong`, `swapScrap` and `swapArrangement` in `store.svelte.ts` check and
replace the copy on screen in one go, because the next edit saves that copy whole. Writing a synced one only to the
database would lose it.

**Converting a 0.4.0 song ledger keeps every entry's device and number** (`convertLedger`). Devices convert the same
song days apart, and a device still on 0.4.0 goes on writing old ledgers, so the conversion must come out the same
wherever and whenever it is done. A converted ledger is remembered before anything else happens: the song's old
ledger is all there is to make it from, and it is about to be replaced. Forgetting one once made a device reuse its
own numbers. `test/support/v0.4.0/` is the released code, frozen, for testing against. Do not change it.

**The database keeps 0.4.0's songs** in the `songs` store, untouched, beside `songs2` and `scraps`. Leave them for a
release or two in case the conversion went wrong, then remove them in a version 4 upgrade. Version 3 added `arrangements`.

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

* Scraps (0.5.0): unit tests, 4000 random sync histories including devices that start on 0.4.0 or stay
  on it, and the end-to-end run, which also opens a database made by the real 0.4.0 build in Edge. Nobody has used
  them on a phone.

* Shifting (2026-12-13): a synthetic hum shifted by −7 to +3 semitones and 80% to 150% speed, in Edge, comes back from
  `listen` with every pitch moved by exactly the shift, the same rhythm and the same tuning, and starts within 10 ms of
  where it should. Nobody has listened to it, and how natural a shifted voice or guitar sounds is still the open question.

* Fitting (2026-12-16): four synthetic hums fitted to synthetic strums come back from `listen` in the strum's key, at its
  tempo, within 5 cents of its tuning. Their notes were 55 to 110 ms (RMS) off its beats, because the hums speed up by 8%
  and one speed cannot follow that. Following the beat, below, is what was done about it. Nobody has listened to a fit.

* Pulling to the beat (2026-12-16): four synthetic hums, 25 to 43 ms (RMS) from a steady beat, come back from `listen` at 3 to 7
  ms with the same pitches, and a synthetic strum goes from 36 to 14 ms. On 20 s each of a real singer and a real guitar from
  sam, nine in ten of the speeds between one sound and the next are within about 80% and 130% of the original, and the extremes
  are 63% and 131%. That says how hard it pulls, not how it sounds. Nobody has listened to one.

* Following a beat (2026-12-16): the four hums under "Fitting" come within 12 to 16 ms (RMS) of the strum's beats, and 6 cents of
  its tuning. Without following they are 56 to 110 ms off. A synthetic riff going round under a hum that speeds up, mixed by the
  app, has its strokes 5 ms (median) from the hum's beats, against 60. Nobody has listened to one.

* Chords under a tune (2026-12-17): four synthetic hums, each over eight synthetic strums of four bars, both drifting, fitted, and
  going round. All 144 bars get the chord strummed there, on the one, and no others. Steady players who start on the one, then.
  Nobody has tried it with a real strum, whose chords and bar lines are themselves guesses.

* Pulling into tune (2026-12-17): a synthetic hum with notes up to 24 cents out goes from a median of 20 cents off its notes to 15
  gently and 3 hard, where what is left of the 15 is its vibrato. Through the app's own worker and mixer, in Edge, its notes go from
  19 to 6 cents (RMS) from a strum's tuning. 20 s of one real singer, put up to 35 cents out by the same code first, as the recording
  was in tune already, goes from 15 to 4 gently and 1 hard. No octave errors. The pitch is lost in about 5% of the voice, nearly all of
  it the last 10 to 30 ms of a phrase. Nobody has listened to one.

* Going round (2026-12-16): a synthetic two-bar strum goes round twice under a synthetic hum that speeds up, and starts
  9 ms from the hum's notes each time. One tune, one strum, and nobody has listened.

* Small fixes (0.22.0, 2026-12-20): unit tests for what comes after a round of nine beats, for a song's order, and for that order and the
  title changed on two devices apart. The end-to-end run moves a scrap up a song on the phone, sees the order kept after a reload, and
  checks that a slider to the left is filled from the middle. Nobody has used them.

* Playing an arrangement from a list, finding one by searching, and the meter (0.21.0, 2026-12-19): unit tests of the meter on sines,
  and the end-to-end run, which finds an arrangement on the phone by a role and by its song, plays it from the list and stops it from the
  deck, and sees the meter move on a stereo mix. Nobody has used them.

* Arrangements (0.7.0): unit tests, 4000 random sync histories in which no layout is lost, and the end-to-end run. Nobody has
  used them.

* Old ideas (0.8.0): unit tests and the end-to-end run, with the clock put forward a month. Nobody has used them.

* Chord shapes (0.9.0): unit tests check that all 84 chords, with a capo on each fret up to 7, have the right notes and need four
  fingers at most. The list was looked over against the usual charts by Claude, not by a guitarist. Nobody has played from them.

* Recording along (0.12.0, 2026-12-17): in Edge, with a pretend microphone that hears the app exactly 30 or 180 ms late, the delay is
  measured to within 1 ms, and takes to a click and over a riff lie 0.0 ms from what was playing. That is the app's arithmetic, and
  no sound card was in it. With the sound sent between audio contexts as a stream instead, it came up to 31 ms earlier or later from
  one take to the next, in steps of 10. Real devices may do that too. Nobody has tried it on one.

* Reading by a beat (0.12.0): synthetic hums of three tunes, played to a click at 70, 100, 140 and 170 bpm with 18 ms of jitter, get
  every rhythm right, also when all of it is 40 ms late or 30 early. One hum of each.

* Beats (0.15.0, 2026-12-17): synthetic mouths and tables, seven grooves in four and one in three, at 75, 95 and 120 bpm, four bars
  each. The tempo and the bar line are right every time, and the whole page in all of 192 takes, in 188 of 192 with the hats 10 dB
  quieter, and in all of 192 in a noisy room. Nine hits in ten are found within 1.3 ms. The sounds have nothing of the app's kit in them, but
  each kind is far more alike than a person's would be, and no two fall together. On 11 stretches of 15 s of a real kit, separated from a
  song, the tempo comes out within 68 to 74 bpm six times, and at double that five times. Nobody has written down what is played
  there, so nothing is known of the drums. The thresholds were chosen on these same sounds. No person has tapped or beatboxed into it, and
  nobody has listened to the kit.

* Drums made up for a take (0.17.0, 2026-12-18): under three synthetic hums in four that speed up by 8%, the strokes on the beat are 15
  to 19 ms (RMS) from the beats the hum was meant to have, which is about its own 18 ms of jitter, and the bars get shorter as it speeds
  up. Under a synthetic strum that drifts by 6%, the kick is within 20 ms of the one of every bar. Pulled to the beat, they are as steady
  as the take. Whether a kick where the music leans and a fill where it breathes sound like a drummer, nobody has heard.

* The mix (0.18.0, 2026-12-18): unit tests on sines and noise. Bass, middle and treble move their band by what they say, within a dB,
  and leave the others. Evening out all the way takes a loud second and a quiet one from 20 dB apart to under 8, with the peak
  where it was. The room, all the way in, is about 7 dB under the sound sent into it, on noise with most of its strength low down,
  and 46 dB quieter 0.9 s after a short burst than just after it. In Edge, a strum to the left of a tune gives a stereo WAV with more
  on the left, and a soloed tune gives a mono one. Three minutes of four pieces, every effect on, take 4 s to mix on the laptop in the
  tests: the room 1.4 s of that, and four plain pieces 0.7. Not timed on a phone. Nobody has listened to any of it.

* The take drawn out (0.19.0, 2026-12-18): unit tests on sines and synthetic takes, and the end-to-end run on a synthetic strum with drums.
  The user asked for it after trying to line drums up with a strum of their own. Nobody has used it.

* Scores (0.19.0, 2026-12-18): a synthetic hum, strum and beat, and pages written by hand, are saved as MusicXML and read back by
  alphaTab's importer with every note, tie, chord, fret and hit where the page has it, also transposed, with a capo, faster and in three.
  Four such files validate against the MusicXML schema (4.1 draft) with xmllint, and music21 reads the same notes, chords, keys and
  tempos from them. No score program a person uses, such as MuseScore, has opened one.

* Short blocks in MP3 (0.23.0, 2026-12-21): on synthetic strokes of noise that start at once, the noise added in the 15 ms before each
  stroke falls from 4.3 dB of what is there to 1.0, against LAME's 2.4, and the overall distance from the waveform stays the same. On the
  synthetic beat, a hum, and the real singer and band from sam, it changes by a dB at most. The thresholds were chosen on those same
  sounds. Nobody has listened.

* MP3 (0.20.0, 2026-12-18): ffmpeg reads every file the tests make without a warning, and gives the sound back 1057 samples late as the
  encoder says. The encoder's filter bank, through the decoder's own half written apart from it, comes back within 60 dB. At 160 kbit/s
  mono, against LAME at the same rate, both decoded by ffmpeg: a synthetic hum 39 dB from the original against LAME's 26, a strum 26
  against 24, a beat 27 against 24 with 1.3 dB more noise in the 15 ms before each hit against LAME's 0.7; 20 s of a real singer
  separated in sam 32 against 26, and in stereo at 256 kbit/s 29 against 32. That is distance from the waveform, which LAME does not aim
  at: it shapes its noise to be heard less. 40 ms a second of sound to encode in mono and 70 in stereo, on the laptop. Nobody has listened.

* Strums (2026-12-16): tempo within 3% of sam's on all 15 stretches of 12 s of a real guitar, separated from one song. The
  key came out as C, which is right, for 8, as F, its neighbour, for 6, and as A minor, its relative, for 1. One of the thresholds was chosen on that same
  song. Where the bar starts is assumed, not heard: the first stroke is taken to be on the one.

* Chords of a strum (0.11.0, 2026-12-17): on synthetic strums, told the tempo, 95 to 97% of beats get the right chord, and 99%
  leaving out sevenths, near the nut, in the shapes people play and with a capo. On 180 s of one real guitar, separated from
  a song, the chord is the same as sam's 81% of the time, leaving out sevenths and bass notes. An E in C major was read as E
  minor. The key was right for 8 stretches of 20 s in 10, and a fifth away for the other 2. The weights were chosen on that
  same song and on strums like those, so expect less elsewhere. Sam is another program, partly told the chords. No strum by
  the user has been tried.

* Saving (0.16.0, 2026-12-18): unit tests read every MIDI file back with a reader written apart from the writer, and find each
  note of a synthetic hum, alone, transposed and slowed, or pulled to the beat, within 2 ms of where the sound file has it, on the
  bars the page has. A strum's chords and a beatboxed groove come back right. In Edge, a scrap and a trial are saved both ways and
  read back, and mido reads the files too. No other program has been tried with them, and nobody has listened to one.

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
