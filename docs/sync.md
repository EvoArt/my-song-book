# The same songs on your phone and laptop

My Song Book can keep its songs in a folder. [Syncthing](https://syncthing.net), which is free and needs no account,
keeps that folder the same on both devices by sending files straight from one to the other.

## 1. Install Syncthing

* **Windows:** [SyncTrayzor v2](https://github.com/GermanCoding/SyncTrayzor/releases). The older SyncTrayzor is no
  longer looked after.
* **Android:** [Syncthing-Fork](https://f-droid.org/packages/com.github.catfriend1.syncthingfork/). Allow it to use
  files, and to run in the background without battery limits. On a Xiaomi phone also turn on *Autostart* for it in the
  phone's settings, or the phone will keep closing it.

## 2. Share a folder

1. On the laptop, make an empty folder, for example `Documents\My Song Book`.
2. In SyncTrayzor, add the phone as a device. Scanning the code it shows is easiest, and can be done from either end.
3. Add the folder in SyncTrayzor and share it with the phone.
4. On the phone, accept the folder, and put it in `Documents/My Song Book`. Not in *Download*, and not at the top of the
   storage: Android does not let apps use those.

Leave it as *Send & Receive* on both.

## 3. Choose it in My Song Book

At the bottom of the first screen, on each device, press **Choose sync folder** and pick the folder.

On the laptop, use Chrome or Edge. It may ask again another day whether the page may use the folder. *Allow on every
visit* stops that.

## Day to day

Both devices have to be on and connected at the same time for anything to travel. Songs appear by themselves while the
app is open, soon after Syncthing has brought them. If they do not, open Syncthing on the phone and look there first. If
it is slow to notice new songs, shorten the folder's *Rescan interval* there.

* Changes made on both while they were apart are put together. If you set up the same take differently on each, you get
  both, the second named “other device”.
* An arrangement changed on both while apart becomes two, the second named “other device”. Keep the one you like.
* Deleting a song deletes it everywhere, unless it was changed on the other device in the meantime. Its ideas and
  arrangements stay, among the others.
* Deleting an idea deletes it and its recordings everywhere, unless it was changed on the other device meanwhile.
* A device still on version 0.4.0 goes on sending what it changes, but says it needs updating and gets nothing new
  back. Update both.
* A device on a version before 0.7.0 does not show arrangements, but syncs everything else.
* Deletions travel too, so this is not a backup. *Send song* or *Save as a file* makes one.
* The recordings in the folder are ordinary WAV files you can play or copy. Do not edit or rename the files there.
