# My Song Book: plan

Hum a tune or strum some chords, and that recording becomes the start of a song. The song then grows:
notation and tab, chords, beats, alternative versions of each part, tuning and timing fixes, a mix.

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

## The model

```
Song      title, metre, tempo, key, transpose
 └ Part       "Tune", "Strumming", "Beat"; knows which version is active
    └ Version     a recording + edits (tempo hint, bar shift, grid, tuning, transpose …)
       └ Recording    the raw audio. Immutable. Several versions may share one.
```

Analysis (pitch track, notes, beat map) is derived from a version. It can always be recomputed, so it is a
cache and never the truth.

## Milestones

### M1: a hum becomes a page of music (built 2026-12-12, not yet tried by a person)

- [x] Record from the microphone with the platform's voice processing off; say what is wrong when it is silent
- [x] Save the audio before analysing it, so a crash cannot lose a take
- [x] File it: new song, new part of a song, or another version of an existing part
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

Strums and beats can be recorded, filed, versioned and played in M1. They are not analysed yet.

### M2: chords, correcting notes, and phone to laptop without thinking

- [ ] Strummed recording → chord chart, on the song's beat map. Start from play-back's
      `chordMatchScore` and sam's beat-synchronous Viterbi; add a bass-note term, as sam's `chords.py` does
- [x] Chord suggestions under a melody: several harmonisations, plain to adventurous, each playable to hear, and each
      chord changeable. The odds are written by hand, because sam's Chordonomicon data is CC BY-NC (built 2026-12-12,
      not yet heard by a person)
- [x] Chord names above the stave
- [ ] Chord shapes, with a capo option
- [ ] Add a chord where there is none, and move a change by a beat
- [x] Correct notes on the page: pitch, start, length, split, join, add, delete, undo. Saved with the version, so
      re-analysis keeps them (built 2026-12-12, not yet tried by a person)
- [ ] Record along: count-in, click or an existing part in headphones, with latency calibration
- [ ] Sync between phone and laptop. Needs a choice from the user (see below)

### M3: timing and tuning of the audio itself

- [ ] Gridding: warp the recording so its notes land on the beat, strength 0–100%. The beat map from M1 is
      already the list of warp markers
- [ ] Autotune: pull sung notes to the written ones, with strength and speed, keeping the voice's character
- [ ] Change a recording's key or tempo without changing the other. Candidate: signalsmith-stretch (MIT, WASM)
- [ ] "Make these fit": find the key where voice and guitar agree, and move whichever suffers least
- [ ] Two versions of one take side by side with different settings

### M4: beats and the mix

- [ ] Hits from a recording (table, beatbox, muted strums) → kick, snare, hat. Cluster the hits within one take
      rather than train on other people's beatboxing; the user can swap the labels
- [ ] Drum kit, step grid, groove from the original performance or straight
- [ ] Generated patterns that follow the song's tempo and accents
- [ ] Mixer: level, pan, mute, solo, EQ, compression, reverb. Export WAV, MP3, MIDI, MusicXML
- [ ] Sections (verse, chorus) and arrangement

## Open questions for the user

1. **Sync.** It should cost nothing and not need a paid account. Recommended: the user's own Google Drive, whose free
   15 GB is about 40 hours of recordings as stored now, and more once they are compressed. An Android phone already
   has the account. It needs a Google Cloud project (free) for the sign-in. Song files cover it until then.

## Risks

* **Real humming.** The tests use synthetic hums plus, on this laptop only, isolated vocals from `sam`. Neither
  is this user humming into this phone. The first real takes matter more than any further tuning.
* **Rhythm is harder than pitch.** A free hum has no beat except the one in the singer's head. Expect the
  tempo fix-ups to be used often, and M2's record-along click to give better rhythm.
* **Phone speed.** The known phone is a Redmi Note 8. Analysis runs in a worker and is measured.
