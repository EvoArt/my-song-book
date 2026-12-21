# My Song Book: plan

A scrapbook for musical ideas, in the user's words "the sonic equivalent to a scrapbook of little scraps of notes that
may have been written on a hanky and then glued to a relevant page". A song holds many little ideas. The user plays
around with them, to see if one works as the chorus and another as a bridge. They may be in different keys, tempos and
beats, and then one is shifted to suit the other, automatically or by hand. "It's about playing with ideas and stumbling
on something great. It's about never forgetting those little ideas as well."

Anything below is worth building as far as it helps with that.

`CLAUDE.md` holds the rules and lessons. This file holds what gets built, in what order, and why.

## What was asked for

| Ask | Where it lands |
|---|---|
| Hum a tune into the phone; start a new song or add to an existing one | M1 |
| Melody as music notation and guitar tab | M1 |
| Transposable key | M1 |
| Alternative versions of a part: separate recordings, or separate edits of one | M1 (recordings), M2 (notes), M3 (audio) |
| Phone stays simple (capture and playback); the laptop does the heavy work | M1, M2 |
| Strum chords and get the chords written down | M2 |
| Chord and key suggestions from a melody | Key in M1, chords in M2 |
| Gridding (pull the timing onto the beat) | M3 |
| Autotune | M3 |
| Shift the voice or the guitar so they work together | M3 |
| Drum beat from strums, table-drumming or beatboxing; generated beats | M4 |
| Mix the tracks | M4 |

## Decisions

**One web app, not Flutter.** The laptop runs it in the browser. The phone runs the same code inside a normal Android
app, made with Capacitor. Three things decided it:

* Windows Flutter needs the Visual C++ build tools, several GB on a small disk.
* The web has alphaTab, which draws notation and tab together. Flutter has no equivalent.
* Web Audio is already a sample-accurate multitrack mixer with offline rendering.

What is lost is play-back's proven Android microphone path. If the microphone turns out not to be good enough through
Android's web view, the way out is a small native recorder with play-back's settings. Only `recorder.ts` would change.

**Two faces, one app.** On a phone: record, name, play, pick a version. On a laptop: the same plus the
sheet, the editor and the mixer. Both run the same analysis, so a hum can be read on the phone too.

**Edits never touch the audio.** A recording is written once and never changed. A *version* is a
recording plus a list of settings. That one choice gives alternative edits of the same strum, undo, and
conflict-free syncing.

**Everything runs on the device.** No server and no account needed to use it. Recordings leave the device only
when the user exports or syncs them.

**Sync is a folder, not a service.** Google Drive was the other choice. It needs a Google Cloud project, and in a browser
a click every hour or so. A folder needs neither, and works with whatever carries it.

**Tags, not folders.** The user left the choice open. A scrap can be a riff and sad and half finished at once, and a tag
can be shown and clicked like a folder. A song is the one place that works like a folder: a scrap is in one or in none.

## The model

```
Song      title
Arrangement   name; the song it is with, or none; pieces, each a scrap, a take of it, what it is here, and its fit
Scrap     name, words, tags, kind; the song it is in, or none; knows which version is active
 └ Version     a recording + edits (key, transpose, metre, tempo hint, bar shift, corrected tune, chords …)
    └ Recording    the raw audio. Immutable. Several versions, and several scraps, may share one.
```

Until 0.4.0 a song held parts, and had one key, transpose and metre for all of them. `legacy.ts` converts those.

Analysis (pitch track, notes, beat map) is derived from a version. It can always be recomputed, so it is a
cache and never the truth.

## Milestones

### M1: a hum becomes a page of music (built 2026-12-12, not yet tried by a person)

- [x] Record from the microphone with the platform's voice processing off; say what is wrong when it is silent
- [x] Save the audio before analysing it, so a crash cannot lose a take
- [x] File it: new song, new part of a song, or another version of an existing part (since A: among the ideas, in a
      song, or another take of an idea)
- [x] Hum → notes: pitch track, segmentation, tuning offset
- [x] Notes → rhythm: tempo and bar lines worked out from free humming, following drift
- [x] Key guess, with the runners-up offered
- [x] Notation and tab; transpose
- [x] Play the recording, the written tune, or both
- [x] Fix-ups for what will go wrong most: half/double tempo, shift the bar line, 3/4 or 4/4, octave
- [x] Export and import a song as one file (backup, and phone → laptop until M2)

Still to do before calling it finished:

- [ ] Real hums from the user, on the laptop and on the phone. Save any that go wrong as song files: they become
      test cases
- [x] A permanent way onto the phone: an APK, on the GitHub releases page
- [ ] Check on the phone: clean sound, *Send song*, installing an update over the top

Strums and beats can be recorded, filed, versioned and played in M1. Strums are written out since 0.11.0, and beats since 0.15.0.

### M2: chords, correcting notes, and phone to laptop without thinking

- [x] Strummed recording → chord chart, on its own beat map (0.11.0, not yet tried by a person). Bass notes that are not the
      root, and sus chords, have no names yet
- [x] Chord suggestions under a melody: several harmonisations, plain to adventurous, each playable to hear, and each
      chord changeable. The odds are written by hand, because sam's Chordonomicon data is CC BY-NC (built 2026-12-12,
      not yet heard by a person)
- [x] Chord names above the stave
- [x] Chord shapes, with a capo option. The capo moves the tab and the shapes, and never the sound of the tune
      (0.9.0, not yet tried by a person)
- [x] Add a chord where there is none, and move a change by a beat (0.9.0, not yet tried by a person)
- [x] Correct notes on the page: pitch, start, length, split, join, add, delete, undo. Saved with the version, so
      re-analysis keeps them (built 2026-12-12, not yet tried by a person)
- [x] Record along: count-in, click or existing scraps in headphones, with the delay of the device measured. The take goes where
      it was played, and is read by the beat it was played to (0.12.0, not yet tried by a person or on a real sound card)
- [x] Sync between phone and laptop, through a folder that Syncthing carries (built 2026-12-12, not yet tried on a real
      phone or with Syncthing itself). See `docs/sync.md`

### Next: scraps

M1 and M2 were built as if a song were one piece of music with parts that line up. It is a page of scraps that may not
agree about anything. These three come before what is left of M2, and in this order, as each needs the one before.

**A. Scraps stand on their own** (released as 0.5.0 on 2026-12-13, not yet tried on a phone by a person)

- [x] A scrap has its own key, transpose and metre: each version of it does, and undo covers them
- [x] A scrap exists by itself. It is in a song, or among the general ideas, and can be moved between them or copied
- [x] Name, a few words, and tags on a scrap. Find by tag, by song or by typing
- [x] All scraps from everywhere in one list, each playable from the list. Loose takes are in it too
- [x] Deleting a song puts its scraps back among the ideas. Deleting a scrap is a separate, deliberate act
- [x] Songs from before this open as they were, and sync copes while one device has not been updated

**B. Playing with them**

- [x] Shift a recording's key and speed, each without the other, with signalsmith-stretch (MIT). Transpose moves the
      recording too, and speed is a setting on the version; both can be changed while it plays (released in 0.6.0, not
      yet heard by a person)
- [x] Try scraps together: one after another, or one on top of another, in any order, quickly, without committing to
      anything. The scraps themselves are not changed (released as 0.6.0 on 2026-12-16, not yet tried by a person)
- [x] The app offers a fit: key, speed, and where one starts against the other. Every bit of it can be nudged by hand or
      switched off
- [x] Key and tempo of a strum, as far as a fit needs them. The full chord chart can come later
- [x] Repeat a short one, so that a two-bar riff can go round under a whole tune (0.7.0, not yet tried by a person)

**C. Keeping what works**

- [x] The chords of everything in a trial, as they sound there, and a strum's chords written out under a tune it is tried with
      (0.14.0, not yet tried by a person)
- [x] Keep an arrangement beside others, and say what a scrap is in it: verse, chorus, bridge. The same scrap may be
      the chorus in one and the bridge in another. Synced, and in song files (0.7.0, not yet tried by a person)
- [x] Old ideas brought up again now and then: one a day at most, or when asked for, with any other idea to try it with
      (0.8.0, not yet tried by a person)

### M3: timing and tuning of the audio itself

- [x] Gridding: warp the recording so its notes land on the beat, strength 0–100%. The beat map from M1 is
      the list of warp markers (0.10.0, not yet heard by a person)
- [x] The same for a trial: a scrap fitted to another keeps to its beat all the way, even if both drift (0.10.0, not yet
      heard by a person)
- [x] Autotune: pull sung notes to the written ones, with strength and speed, keeping the voice's character
- [x] Two versions of one take side by side with different settings: what differs, and going from one to the other as they
      play (0.14.0, not yet tried by a person)

### M4: beats and the mix

- [x] Hits from a recording (table, beatbox, muted strums) → kick, snare, hat. Cluster the hits within one take
      rather than train on other people's beatboxing; the user can swap the labels (0.15.0, not yet tried by a person)
- [x] Drum kit, step grid, groove from the original performance or straight. A beat can play as drums in a trial and from a
      list (0.15.0, not yet tried or heard by a person)
- [x] Generated patterns that follow the song's tempo and accents: drums made up for a tune or a strum, on its own beat, in one of a few
      styles, with a kick where it leans and a fill where it breathes. A bar of a beat can be repeated over the rest (0.17.0, not yet
      heard by a person)
- [x] Save a scrap or a trial as WAV and as MIDI, the two in time with each other, everything where it is heard (0.16.0, not yet
      opened in another program by a person)
- [x] Mixer: level, pan, mute, solo, EQ, compression, reverb, and a level for made-up drums. On a trial's pieces, kept with an
      arrangement, heard in the saved WAV, which is stereo when anything is to the side or in the room (0.18.0, not yet heard by a
      person)
- [x] Export MusicXML: a scrap's page, in notation and tab with its chords and their shapes, and drums on a staff of their own
      (0.19.0, read back by alphaTab and music21, not yet opened in a score program)
- [x] Export MP3: a scrap or a trial, the same mix as the WAV, from an encoder written here, as the ones there are to copy are LGPL
      (0.20.0, read back by ffmpeg and Edge, not yet heard by a person)
- [x] Short blocks in the MP3, so that the noise of a sharp attack is not smeared in front of it
      (0.23.0, measured on synthetic strokes, not yet heard by a person)
- [x] Smaller things: an arrangement plays from a list, the search box finds arrangements, and a meter on the Try page shows how loud
      the mix is and whether it was turned down (0.21.0, not yet used by a person)
- [x] Small fixes: what comes after a round that is not whole bars is on a bar of its last time round, the scraps of a song can be put
      in another order, and sliders that start in the middle fill from it (0.22.0, not yet used by a person)

## Risks

* **Real humming.** The tests use synthetic hums plus, on this laptop only, isolated vocals from `sam`. Neither
  is this user humming into this phone. The first real takes matter more than any further tuning.
* **Rhythm is harder than pitch.** A free hum has no beat except the one in the singer's head. Expect the
  tempo fix-ups to be used often, and M2's record-along click to give better rhythm.
* **Phone speed.** The known phone is a Redmi Note 8. Analysis runs in a worker and is measured.
