# My Song Book

A songwriting notebook. Hum a tune and it becomes the start of a song: music notation, guitar tab and a suggested
key, which you can transpose and play back. Record more parts, or more versions of a part, and keep the best.

Ideas do not have to match. Put two of them together, one after the other or one on top of the other, and the app can
shift one to the other's key, speed and beat. A short riff can go round under a whole tune. When something works, keep it as
an arrangement and say what each idea is in it. The recordings themselves never change.

Everything runs on your own device. There is no account, and nothing is uploaded. If you want the same songs on your
phone and laptop, [they can share a folder](docs/sync.md).

Record to a click, or over an idea you have already, and the new one is put just where you played it.

Strum a guitar and you get a chart of the chords, beat by beat, with the shapes to play them.

Beatbox, or tap on a table, and you get a drum beat: kick, snare and hat on a grid you can change, played with your own timing.

**Early days.** Most of this has been tested with made-up sounds only. [plan.md](plan.md) says what is coming.

## On an Android phone

1. On the phone, open the [latest release](https://github.com/EvoArt/my-song-book/releases/latest) and download the
   file ending in `.apk`.
2. Open it. Android asks once whether to allow installing apps from your browser; say yes.
3. Press the red button and hum. Android asks for the microphone the first time.

To update, install the newer file over the top. **Do not uninstall first: that deletes your songs.** Use *Edit* and
*Music* on a song to see and correct the notation.

To move a song to another device, open it, choose *Send song*, and use *Open a song file* at the other end. Do the
same now and then as a backup.

Needs Android 8 or later.

## On a computer

With [Node](https://nodejs.org) 22 or later:

```
npm install
npm run dev
```

Then open http://localhost:5173 in Chrome or Edge.

## Getting a good result

* Hum or sing "da da da", one note at a time, close to the phone and somewhere quiet.
* If the rhythm comes out at half or double speed, use *Half* or *Double* under *Edit*.
* If a note is wrong, tap it in the music. You can change its pitch or timing, split it, join it or delete it. On a
  computer, the arrow keys, Delete and Ctrl+Z work too.
* If the bars start in the wrong place, move the bar line, also under *Edit*.
* To try ideas together, choose *Try some together* on the first page. *Fit them together* matches key, speed and beat,
  and *Adjust* changes or switches off any part of that. Say what each idea is (tune, strumming or beat) when you file it,
  as that decides how it is listened to.
* *Go round* repeats an idea for as long as the ones it plays with. If it starts again too early or too late, change the
  length of each time under *Adjust*.
* *Play along*, on the first page, counts you in and records you to a click. *Record over it*, on an idea or where you try them
  together, plays that in your headphones instead, round and round if you like. Wear headphones, or the microphone hears it too.
  Without any, choose a click that only counts you in.
* The first time, open *Sound delay* there and measure it, with an earpiece held against the microphone. Sound takes a moment to
  go out and come back, more so with wireless headphones, and this is how the app knows where you played. If a take still sits a
  little early or late, move its start under *Adjust*.
* Once a day, the first page brings up an idea you have not looked at for two weeks or more. *Dig one out* does it whenever you
  like. *Try it with something* puts it beside any other idea, which is sometimes how songs start.
* For chords to go with a tune, choose *Edit*, then *Chords*. Hear each idea, use one, then change any chord you do not
  like. *Play with chords* plays your own recording over them.
* If you strummed chords for a tune separately, try the two together with the strum *On top*, and press *Write its chords under*
  the tune. They go where you hear them, and the ones that were there can be put back until you leave the page.
* To put chords in yourself, tap a beat in the same place. Tap a chord to change it, move it or leave it out.
* For a strum, choose *Strumming* when you file it, and start on the first beat of a bar. The chart is a guess: tap a chord to
  change it, with the likeliest others first in the list. *Play both* plays the written chords over your recording, to check
  them. If the wrong key is shown under *Edit*, put that right first, as the chords are judged by it.
* For a beat, choose *Beat* when you file it, and start on the first beat of a bar. Make each sound clearly different, one at a time.
  Under *Drums*, press ▶ to hear one of each sound and say which drum it is. Tap a box to put a stroke in or take it out.
* If two sounds have been taken for one, press + beside *Sounds told apart*. If one has been split in two, press −.
* *As drums* makes a beat play as drums when you try it with other ideas. *Pull to the beat* makes them steadier.
* *Pull into tune*, under *Edit*, moves a voice towards the notes on the page, as far as you like. *Gently* leaves slides and
  vibrato alone, and *Hard* sounds like a machine. If it sings a wrong note, correct that note in the music.
* *Pull to the beat*, under *Edit*, moves each note or stroke of a recording towards a steady beat, as far as you like. Your
  recording itself stays as it is, and 0% plays it just as you made it.
* To compare settings, press *Duplicate* under *Edit*, change the copy, then press *Side by side*. Go from one to the other while
  it plays, and it carries on from the same place.
* Under the music is a box for each chord, showing where the fingers go. Tap one to hear it. *Capo*, under *Edit*, shows what
  you would be playing with a capo on each fret, and which is easiest. The song stays in its key.

## Built with

[alphaTab](https://alphatab.net) (MPL-2.0) and the [Bravura](https://github.com/steinbergmedia/bravura) font (OFL-1.1)
draw the music. [Svelte](https://svelte.dev) and [Capacitor](https://capacitorjs.com) (MIT) make the app.
