import { describe, expect, test } from 'vitest'
import { newArrangement, type Arrangement } from '../src/core/arrangement'
import { arrangementFrom, combine, commit, convertLedger, emptyLedger, partArrangement, scrapFrom, songFrom, type Ledger } from '../src/core/ledger'
import { addTake, copyScrap, copyVersion, newScrap, newSong, recordingsUsed, removeVersion, type Id, type Recording, type Scrap, type Song } from '../src/core/model'
import { sync, type Outcome } from '../src/core/sync'
import { newPiece } from '../src/core/trial'
import { Carrier, Device, OldDevice, SyncStopped } from './support/folders'
import { combine as oldCombine, commit as oldCommit, emptyLedger as oldEmpty, songFrom as oldSongFrom } from './support/v0.4.0/ledger'
import * as old from './support/v0.4.0/model'
import { sync as oldSync } from './support/v0.4.0/sync'

const recording = (id: Id): Recording => ({ id, createdAt: 1_700_000_000_000, sampleRate: 48000, length: 2, peak: 1, pcm: new Int16Array([1, 32767]) })
let clock = 2_000_000_000_000
const touch = (s: { updatedAt: number }) => (s.updatedAt = ++clock)
const go = (d: Device | OldDevice): Promise<Outcome> => (d instanceof Device ? sync(d, d, d.memory()) : oldSync(d, d, d.memory()))

/** A scrap with these takes, in `songId` or among the ideas. */
function addScrap(d: Device, songId: Id | null, ...takes: Id[]): Scrap {
  const [first, ...rest] = takes
  d.audio.set(first, recording(first))
  const scrap = newScrap('tune', first, songId, '', ++clock)
  for (const id of rest) {
    d.audio.set(id, recording(id))
    addTake(scrap, id, ++clock)
  }
  touch(scrap)
  d.scrapList.push(scrap)
  return scrap
}

function addSong(d: Device, ...takes: Id[]): Song {
  const song = newSong('Song', ++clock)
  d.songList.push(song)
  if (takes.length) addScrap(d, song.id, ...takes)
  return song
}

function setup() {
  const [phone, laptop] = [new Device('phone'), new Device('laptop')]
  const carrier = new Carrier([phone, laptop])
  /** Long enough for everything to get everywhere. */
  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      for (const d of [phone, laptop]) await go(d)
      carrier.finish()
    }
  }
  return { phone, laptop, carrier, settle, p: () => phone.scrapList[0], l: () => laptop.scrapList[0] }
}

/** A song with one scrap on both devices, all agreeing. */
async function shared(...takes: Id[]) {
  const s = setup()
  addSong(s.phone, ...takes)
  await s.settle()
  return s
}

const view = (d: Device) => ({
  songs: d.songs().sort((a, b) => (a.id < b.id ? -1 : 1)),
  scraps: d.scraps().sort((a, b) => (a.id < b.id ? -1 : 1)),
  arrangements: d.arrangements().sort((a, b) => (a.id < b.id ? -1 : 1)),
  audio: [...d.audio.keys()].sort(),
})

/** An arrangement of these scraps, kept on a device. */
function arrange(d: Device, songId: Id | null, ...scrapIds: Id[]): Arrangement {
  const made = newArrangement({ pieces: scrapIds.map((id, i) => newPiece(`p${i}`, id)), leadId: null }, 'Find', songId, ++clock)
  d.arrangementList.push(made)
  return made
}

describe('sync', () => {
  test('a song, its scrap, an idea and a loose take reach the other device with their audio', async () => {
    const { phone, laptop, settle } = setup()
    addSong(phone, 'r1')
    addScrap(phone, null, 'r2')
    phone.audio.set('loose', recording('loose'))
    await settle()
    expect(view(laptop)).toEqual(view(phone))
    expect(laptop.scrapList.length).toBe(2)
    expect(new Map(laptop.audio)).toEqual(new Map(phone.audio))
  })

  test('with nothing new, nothing is written', async () => {
    const { phone, laptop, settle } = await shared('r1', 'r2')
    const before = phone.writes + laptop.writes
    await settle()
    expect(phone.writes + laptop.writes).toBe(before)
  })

  test('different changes made while apart are both kept', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1')
    phone.songList[0].title = 'New name'
    touch(phone.songList[0])
    p().name = 'Chorus?'
    p().tags = ['riff']
    touch(p())
    l().versions[0].edits = { octave: 1, transpose: 3 }
    l().tags = ['sad']
    touch(l())
    await settle()
    for (const d of [phone, laptop]) {
      expect(d.songList[0].title).toBe('New name')
      expect(d.scrapList[0]).toMatchObject({ name: 'Chorus?', tags: ['riff', 'sad'] })
      expect(d.scrapList[0].versions.map((v) => v.edits)).toEqual([{ octave: 1, transpose: 3 }])
    }
  })

  test('two different corrections of one take are both kept', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1')
    p().versions[0].edits = { octave: 1 }
    touch(p())
    l().versions[0].edits = { octave: -1 }
    touch(l())
    await settle()
    expect(view(phone)).toEqual(view(laptop))
    expect(p().versions.map((v) => [v.name, v.edits])).toEqual([
      ['Take 1', { octave: -1 }],
      ['Take 1 (other device)', { octave: 1 }],
    ])
  })

  test('a scrap moved on one device and tagged on the other is both', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1')
    const other = addSong(phone)
    p().songId = other.id
    touch(p())
    l().tags = ['bridge?']
    touch(l())
    await settle()
    for (const d of [phone, laptop]) expect(d.scrapList[0]).toMatchObject({ songId: other.id, tags: ['bridge?'] })
    expect(laptop.songList.length).toBe(2)
  })

  test('a tag taken off on one device goes, and one put on meanwhile elsewhere stays', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1')
    p().tags = ['a', 'b']
    touch(p())
    await settle()
    p().tags = ['b']
    touch(p())
    l().tags = ['a', 'b', 'c']
    touch(l())
    await settle()
    for (const d of [phone, laptop]) expect(d.scrapList[0].tags).toEqual(['b', 'c'])
  })

  test('a copy of a scrap shares the recording, and goes on its own way', async () => {
    const { phone, laptop, settle, p } = await shared('r1')
    const twin = copyScrap(p(), 'Copy', ++clock)
    twin.songId = null
    twin.versions[0].edits = { transpose: -2 }
    phone.scrapList.push(twin)
    await settle()
    expect(view(laptop)).toEqual(view(phone))
    expect(laptop.scrapList.map((s) => [s.songId === null, s.versions[0].recordingId, s.versions[0].edits]).sort()).toEqual([[false, 'r1', {}], [true, 'r1', { transpose: -2 }]])
  })

  test('a removed version stays removed, and its recording becomes loose on both', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1', 'r2')
    removeVersion(p(), p().versions[0].id, ++clock)
    await settle()
    expect(l().versions.map((v) => v.recordingId)).toEqual(['r2'])
    expect(view(phone)).toEqual(view(laptop))
    for (const d of [phone, laptop]) expect([...d.audio.keys()].sort()).toEqual(['r1', 'r2'])
  })

  test('a deleted song goes from the other device, and its scraps are kept among the ideas', async () => {
    const { phone, laptop, settle } = await shared('r1')
    phone.forgetSong(phone.songList[0].id, ++clock)
    await settle()
    for (const d of [phone, laptop]) expect([d.songList.length, d.scrapList.map((s) => s.songId), [...d.audio.keys()]]).toEqual([0, [null], ['r1']])
  })

  test('a deleted scrap goes from the other device, audio and all, and stays gone', async () => {
    const { phone, laptop, settle, p } = await shared('r1')
    phone.forgetScrap(p().id)
    await settle()
    expect([phone, laptop].map((d) => [d.scrapList.length, d.audio.size])).toEqual([[0, 0], [0, 0]])
    expect([...phone.disk.keys()].filter((n) => n.endsWith('.wav'))).toEqual([])
  })

  test('a scrap deleted on one device and worked on elsewhere comes back, with its audio', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1')
    phone.forgetScrap(p().id)
    l().name = 'Still working on this'
    touch(l())
    await settle()
    expect(view(phone)).toEqual(view(laptop))
    expect(p().name).toBe('Still working on this')
    expect(phone.audio.has('r1')).toBe(true)
  })

  test('a take taken out of a scrap survives the scrap being deleted', async () => {
    const { phone, laptop, settle, p } = await shared('r1', 'r2')
    removeVersion(p(), p().versions[0].id, ++clock)
    phone.forgetScrap(p().id)
    await settle()
    for (const d of [phone, laptop]) expect([d.scrapList.length, [...d.audio.keys()]]).toEqual([0, ['r1']])
  })

  test('after a scrap has come back from being deleted, removing a version still leaves its take', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1', 'r2')
    phone.forgetScrap(p().id)
    l().name = 'Still working on this'
    touch(l())
    await settle()
    removeVersion(l(), l().versions[0].id, ++clock)
    await settle()
    for (const d of [phone, laptop]) expect([...d.audio.keys()].sort()).toEqual(['r1', 'r2'])
  })

  test('an emptied folder deletes nothing, and fills up again', async () => {
    const { phone, laptop, settle } = await shared('r1')
    phone.disk.clear()
    await settle()
    for (const d of [phone, laptop]) expect([d.scrapList.length, d.audio.size, [...d.disk.keys()].filter((n) => n.endsWith('.wav')).length]).toEqual([1, 1, 1])
  })

  test('an arrangement reaches the other device, changes there, and goes when deleted, leaving its scraps', async () => {
    const { phone, laptop, settle, p } = await shared('r1')
    arrange(phone, phone.songList[0].id, p().id)
    await settle()
    expect(laptop.arrangementList).toEqual(phone.arrangementList)
    Object.assign(laptop.arrangementList[0].layout.pieces[0], { role: 'Chorus', times: 0 })
    touch(laptop.arrangementList[0])
    await settle()
    expect(phone.arrangementList[0].layout.pieces[0]).toMatchObject({ role: 'Chorus', times: 0 })
    phone.forgetSong(phone.songList[0].id, ++clock)
    await settle()
    for (const d of [phone, laptop]) expect(d.arrangementList.map((a) => a.songId)).toEqual([null])
    laptop.arrangementList = []
    await settle()
    for (const d of [phone, laptop]) expect([d.arrangementList.length, d.scrapList.length]).toEqual([0, 1])
  })

  test('an arrangement changed on both while apart becomes two, whole, and the second can be deleted for good', async () => {
    const { phone, laptop, settle, p } = await shared('r1')
    arrange(phone, null, p().id)
    await settle()
    phone.arrangementList[0].layout.pieces[0].semitones = 2
    touch(phone.arrangementList[0])
    laptop.arrangementList[0].layout.pieces.push(newPiece('more', p().id))
    laptop.arrangementList[0].name = 'Better'
    touch(laptop.arrangementList[0])
    await settle()
    expect(view(phone)).toEqual(view(laptop))
    const found = phone.arrangements().map((a) => [a.name, a.layout.pieces.map((x) => x.semitones)]).sort((a, b) => a[0].length - b[0].length)
    expect(found).toEqual([['Better', [0, 0]], ['Better (other device)', [2]]])
    phone.arrangementList = phone.arrangementList.filter((a) => a.name === 'Better')
    await settle()
    for (const d of [phone, laptop]) expect(d.arrangementList.map((a) => a.name)).toEqual(['Better'])
  })

  test('a deleted loose take goes everywhere, unless the other device has made an idea of it', async () => {
    const { phone, laptop, settle } = setup()
    for (const id of ['a', 'b']) phone.audio.set(id, recording(id))
    await settle()
    phone.audio.clear()
    addScrap(laptop, null, 'b')
    await settle()
    for (const d of [phone, laptop]) expect([...d.audio.keys()]).toEqual(['b'])
  })

  test('a change made while syncing is not overwritten, and goes the next time', async () => {
    const { phone, laptop, carrier, settle, p, l } = await shared('r1')
    p().name = 'From the phone'
    touch(p())
    await go(phone)
    carrier.finish()
    laptop.interrupt = () => {
      l().tags = ['laptop']
      touch(l())
    }
    expect((await go(laptop)).again).toBe(true)
    expect(l()).toMatchObject({ name: '', tags: ['laptop'] })
    await settle()
    for (const s of [p(), l()]) expect(s).toMatchObject({ name: 'From the phone', tags: ['laptop'] })
  })

  test('a scrap that arrives before its audio says so, and is whole once the audio comes', async () => {
    const { phone, laptop, carrier } = setup()
    addScrap(phone, null, 'r1')
    await go(phone)
    const [name, audio] = [...phone.disk].find(([n]) => n.endsWith('.wav'))!
    carrier.finish()
    laptop.disk.set(name, { ...audio, bytes: audio.bytes.slice(0, 46) })
    expect(await go(laptop)).toMatchObject({ missing: 1, problems: [] })
    expect(laptop.scrapList.length).toBe(1)
    laptop.disk.set(name, audio)
    expect(await go(laptop)).toMatchObject({ missing: 0, news: true })
    expect(laptop.audio.get('r1')).toEqual(recording('r1'))
  })

  test('a file from a newer app is left alone, and no audio is deleted meanwhile', async () => {
    const { phone, laptop, carrier } = setup()
    phone.audio.set('r1', recording('r1'))
    await go(phone)
    carrier.finish()
    await go(laptop)
    const name = 'Scrap (x) (tablet).json'
    laptop.disk.set(name, { bytes: new TextEncoder().encode('{"format":3,"id":"x","entries":{}}'), modified: 1 })
    phone.audio.clear()
    await go(phone)
    carrier.finish()
    const { problems } = await go(laptop)
    expect(problems[0]).toContain('newer version')
    expect(laptop.audio.has('r1')).toBe(true)
    expect(laptop.disk.has(name)).toBe(true)
  })
})

test("a song's order and its title, changed on two devices apart, are both kept, and two orders give one of them whole", () => {
  const song = newSong('Song', 1)
  const base = commit(emptyLedger(song.id, 'song'), song, 'a')
  const onA = commit(base, { ...song, order: ['x', 'y', 'z'], updatedAt: 2 }, 'a')
  const onB = commit(base, { ...song, title: 'Better', updatedAt: 3 }, 'b')
  expect(songFrom(combine(onA, onB))).toMatchObject({ title: 'Better', order: ['x', 'y', 'z'] })
  const otherOrder = commit(onB, { ...songFrom(onB)!, order: ['z', 'x', 'y'], updatedAt: 4 }, 'b')
  expect(songFrom(combine(onA, otherOrder))!.order).toEqual(['z', 'x', 'y'])
  expect(songFrom(combine(otherOrder, onA))!.order).toEqual(['z', 'x', 'y'])
})

test('fields from a newer app survive', () => {
  const song = { ...newSong('x'), mood: 'blue' } as Song
  const scrap = { ...newScrap('tune', 'r1', song.id), colour: 'red' } as Scrap
  Object.assign(scrap.versions[0], { shade: 'dark' })
  expect(songFrom(commit(emptyLedger(song.id, 'song'), song, 'a'))).toEqual(song)
  expect(scrapFrom(commit(emptyLedger(scrap.id, 'scrap'), scrap, 'a'))).toEqual(scrap)
  const arrangement = { ...newArrangement({ pieces: [{ ...newPiece('p', scrap.id), glow: 1 } as never], leadId: null }, 'x', song.id), hue: 3 } as Arrangement
  expect(arrangementFrom(commit(emptyLedger(arrangement.id, 'arrangement'), arrangement, 'a'))).toEqual(arrangement)
})

test('an arrangement three devices changed at once is parted the same way on each', () => {
  const made = newArrangement({ pieces: [newPiece('p', 's')], leadId: null }, '', null, ++clock)
  const base = commit(emptyLedger(made.id, 'arrangement'), made, 'a')
  const edit = (device: string, semitones: number) => {
    const a = structuredClone(made)
    a.layout.pieces[0].semitones = semitones
    touch(a)
    return commit(base, a, device)
  }
  const [a, b, c] = [edit('a', 1), edit('b', 2), edit('c', 3)]
  const parted = [[a, b, c], [c, a, b]].map((list) => partArrangement(list.reduce(combine)))
  expect(parted[1]).toEqual(parted[0])
  expect(arrangementFrom(parted[0].ledger)!.layout.pieces[0].semitones).toBe(3)
  expect(parted[0].others.map((o) => o.layout.pieces[0].semitones).sort()).toEqual([1, 2])
  // The one that has settled it does not have it opened again by one that has not.
  expect(partArrangement(combine(parted[0].ledger, [a, b, c].reduce(combine))).others).toEqual([])
})

test('ledgers combine to the same thing in any order and any number of times', () => {
  const scrap = newScrap('tune', 'r1', null, '', ++clock)
  const base = commit(emptyLedger(scrap.id, 'scrap'), scrap, 'a')
  const edit = (device: string, work: (s: Scrap) => void) => {
    const s = structuredClone(scrapFrom(base)!)
    work(s)
    touch(s)
    return commit(base, s, device)
  }
  const a = edit('a', (s) => (s.name = 'a'))
  const b = edit('b', (s) => (s.versions[0].edits = { octave: 1 }))
  const c = commit(base, null, 'c')
  const all = [[a, b, c], [c, b, a], [b, a, c, b, a]].map((list) => list.reduce(combine))
  expect(all[1]).toEqual(all[0])
  expect(all[2]).toEqual(all[0])
  expect(scrapFrom(all[0])).toMatchObject({ name: 'a', versions: [{ edits: { octave: 1 } }] })
  expect(scrapFrom(combine(base, c))).toBeNull()
})

describe('with devices from before scraps stood on their own', () => {
  /** Two devices on 0.4.0 with the same song, all agreeing. */
  async function before() {
    const [phone, laptop] = [new OldDevice('phone'), new OldDevice('laptop')]
    const carrier = new Carrier([phone, laptop])
    const song = old.newSong('Old song', ++clock)
    phone.audio.set('r1', recording('r1'))
    phone.audio.set('r2', recording('r2'))
    const part = old.addPart(song, 'tune', 'r1', ++clock)
    old.addTake(song, part, 'r2', ++clock)
    old.addPart(song, 'chords', 'r2', ++clock)
    song.transpose = 2
    song.key = { tonic: 7, mode: 'major' }
    touch(song)
    phone.songList.push(song)
    const settle = async (devices: (Device | OldDevice)[]) => {
      for (let i = 0; i < 4; i++) {
        for (const d of devices) await go(d)
        carrier.finish()
      }
    }
    await settle([phone, laptop])
    return { phone, laptop, carrier, settle }
  }

  test('two devices updated days apart agree, with nothing to tell between them', async () => {
    const { phone: oldPhone, laptop: oldLaptop, carrier, settle } = await before()
    const phone = Device.updated(oldPhone)
    carrier.devices[0] = phone
    await settle([phone, oldLaptop])
    const laptop = Device.updated(oldLaptop)
    carrier.devices[1] = laptop
    await settle([phone, laptop])
    expect(view(laptop)).toEqual(view(phone))
    const scraps = phone.scraps().sort((a, b) => a.versions.length - b.versions.length)
    expect(scraps.map((s) => [s.name, s.kind, s.versions.length])).toEqual([['Strumming', 'chords', 1], ['Tune', 'tune', 2]])
    // What the song said about all of its parts is now said by each version.
    for (const v of scraps.flatMap((s) => s.versions)) expect(v.edits).toEqual({ transpose: 2, key: { tonic: 7, mode: 'major' } })
    expect(phone.songs()).toEqual([expect.objectContaining({ title: 'Old song', schema: 2 })])
    expect(Object.keys(phone.songList[0]).sort()).toEqual(['createdAt', 'id', 'schema', 'title', 'updatedAt'])
    // Only the song is entered again, to say it is of the new kind; each scrap only takes on a ledger of its own.
    for (const [id, { ledger }] of await phone.ledgers()) {
      if (ledger.of !== 'scrap') continue
      for (const [key, list] of Object.entries(ledger.entries)) expect(list.every((e) => e.by === 'phone' || e.by === 'laptop'), `${id} ${key}`).toBe(true)
      expect(ledger.seen).toEqual((await laptop.ledgers()).get(id)!.ledger.seen)
    }
    // And then it settles.
    const writes = phone.writes + laptop.writes
    await settle([phone, laptop])
    expect(phone.writes + laptop.writes).toBe(writes)
  })

  test('a device still on 0.4.0 goes on sending its changes, is told to update, and deletes nothing', async () => {
    const { phone: oldPhone, laptop: stillOld, carrier, settle } = await before()
    const phone = Device.updated(oldPhone)
    carrier.devices[0] = phone
    await settle([phone, stillOld])
    // The old one adds a take and a part, and transposes the song.
    const song = stillOld.songList[0]
    stillOld.audio.set('r3', recording('r3'))
    stillOld.audio.set('r4', recording('r4'))
    old.addTake(song, song.parts[0], 'r3', ++clock)
    old.addPart(song, 'beat', 'r4', ++clock)
    song.transpose = 5
    touch(song)
    // The new one moves the strumming among the ideas and corrects the key of the tune.
    const tune = phone.scrapList.find((s) => s.kind === 'tune')!
    tune.versions[0].edits = { ...tune.versions[0].edits, key: { tonic: 9, mode: 'minor' } }
    touch(tune)
    const strum = phone.scrapList.find((s) => s.kind === 'chords')!
    strum.songId = null
    touch(strum)
    phone.audio.set('idea', recording('idea'))
    phone.scrapList.push(newScrap('tune', 'idea', null, 'New idea', ++clock))
    await settle([phone, stillOld])

    const { problems } = await go(stillOld)
    expect(problems.join()).toContain('newer version')
    // To it, the idea's recording is a loose take.
    expect([...stillOld.audio.keys()].sort()).toEqual(['idea', 'r1', 'r2', 'r3', 'r4'])
    const scraps = new Map(phone.scrapList.map((s) => [s.name, s]))
    expect([...scraps.keys()].sort()).toEqual(['Beat', 'New idea', 'Strumming', 'Tune'])
    expect(scraps.get('Beat')).toMatchObject({ songId: song.id, versions: [{ recordingId: 'r4', edits: { transpose: 5 } }] })
    expect(scraps.get('Strumming')!.songId).toBeNull()
    // Versions the user had set themselves keep that; the others follow the old device.
    expect(scraps.get('Tune')!.versions.map((v) => [v.recordingId, v.edits.transpose, v.edits.key?.tonic])).toEqual([['r1', 2, 9], ['r2', 5, 7], ['r3', 5, 7]])
    expect([...phone.audio.keys()].sort()).toEqual(['idea', 'r1', 'r2', 'r3', 'r4'])

    // Updated at last, it agrees.
    const laptop = Device.updated(stillOld)
    carrier.devices[1] = laptop
    await settle([phone, laptop])
    expect(view(laptop)).toEqual(view(phone))
  })

  test('converting gives the same as combining first, in any order', () => {
    const song = old.newSong('x', ++clock)
    old.addPart(song, 'tune', 'r1', ++clock)
    const base = oldCommit(oldEmpty(song.id), song, 'a')
    const edit = (device: string, work: (s: old.Song) => void) => {
      const s = structuredClone(oldSongFrom(base)!)
      work(s)
      touch(s)
      return oldCommit(base, s, device)
    }
    const a = edit('a', (s) => old.addTake(s, s.parts[0], 'r2', ++clock))
    const b = edit('b', (s) => ((s.transpose = 4), old.addPart(s, 'beat', 'r3', ++clock)))
    const c = edit('c', (s) => (s.parts[0].versions[0].edits = { octave: 1 }))
    const byId = (list: Ledger[]) => new Map(list.map((l) => [l.id, l]))
    const first = byId([a, b, c].map(convertLedger).reduce((x, y) => {
      const m = byId(x)
      for (const l of y) m.set(l.id, m.has(l.id) ? combine(m.get(l.id)!, l) : l)
      return [...m.values()]
    }))
    const then = byId(convertLedger([c, a, b].reduce(oldCombine)))
    expect([...first.keys()].sort()).toEqual([...then.keys()].sort())
    // When it was last changed depends on which files said something about it, but nothing else does.
    const content = (l: Ledger) => ({ ...(l.of === 'song' ? songFrom(l) : scrapFrom(l)), updatedAt: 0 })
    for (const [id, l] of first) expect(content(l)).toEqual(content(then.get(id)!))
  })
})

const SEEDS = Number(process.env.SEEDS ?? 100)

test('random work on three devices, some starting on 0.4.0, with everything going wrong, always settles, and no take is lost', async () => {
  for (let seed = Number(process.env.SEED ?? 1); seed <= (process.env.SEED ? Number(process.env.SEED) : SEEDS); seed++) {
    let n = seed * 7919
    const random = () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) >>> 8) / 0x800000
    const pick = <T>(x: T[]): T => x[Math.floor(random() * x.length)]
    const devices: (Device | OldDevice)[] = ['phone', 'laptop', 'tablet'].map((name) => (random() < 0.5 ? new OldDevice(name) : new Device(name)))
    const carrier = new Carrier(devices)
    const made = new Set<Id>()
    const deletedByUser = new Set<Id>()
    /** Layouts nobody has changed into another or deleted, by a number each is given. */
    const layouts = new Set<number>()
    const trouble = () => {
      if (random() < 0.03) throw new SyncStopped('the folder has gone')
      if (random() < 0.03) throw new Error('one file failed')
    }
    for (const d of devices) d.trouble = trouble
    const record = (d: Device | OldDevice) => {
      const id = `r${made.size}`
      made.add(id)
      d.audio.set(id, recording(id))
      return id
    }

    for (let step = 0; step < 100; step++) {
      const i = Math.floor(random() * devices.length)
      const d = devices[i]
      const what = random()
      if (d instanceof Device && random() < 0.12) {
        const kept = d.arrangementList.length ? pick(d.arrangementList) : null
        const to = random()
        if (!kept || to < 0.35) {
          arrange(d, d.songList.length && random() < 0.5 ? pick(d.songList).id : null, 'some scrap').layout.pieces[0].semitones = step
          layouts.add(step)
        } else if (to < 0.8) {
          layouts.delete(kept.layout.pieces[0].semitones)
          kept.layout.pieces[0].semitones = step
          touch(kept)
          layouts.add(step)
        } else if (to < 0.9) (kept.name = `a${step}`), touch(kept)
        else {
          layouts.delete(kept.layout.pieces[0].semitones)
          d.arrangementList = d.arrangementList.filter((a) => a !== kept)
        }
      } else if (what < 0.25) await go(d).catch(() => {})
      else if (what < 0.42) carrier.pass(random)
      else if (d instanceof OldDevice) {
        // Updated sooner or later.
        if (step > 70 || random() < 0.04) {
          devices[i] = carrier.devices[i] = Device.updated(d)
          continue
        }
        const song = d.songList.length ? pick(d.songList) : null
        const part = song?.parts.length ? pick(song.parts) : null
        if (what < 0.6 || !song || !part) {
          const id = record(d)
          if (random() < 0.3) continue
          const into = song && random() < 0.6 ? song : old.newSong(`s${step}`)
          if (into !== song) d.songList.push(into)
          if (part && into === song && random() < 0.5) old.addTake(song, part, id, ++clock)
          else old.addPart(into, pick(['tune', 'chords'] as const), id, ++clock)
          touch(into)
        } else if (what < 0.68) (song.transpose = step), touch(song)
        else if (what < 0.8) (pick(part.versions).edits = { octave: step }), touch(song)
        else if (what < 0.86) old.copyVersion(song, part, pick(part.versions), ++clock)
        else if (what < 0.95) old.removeVersion(song, part, pick(part.versions).id, ++clock)
        else {
          for (const p of song.parts) for (const v of p.versions) deletedByUser.add(v.recordingId)
          d.forgetSong(song.id)
        }
      } else {
        const scrap = d.scrapList.length ? pick(d.scrapList) : null
        const song = d.songList.length ? pick(d.songList) : null
        if (what < 0.55 || !scrap) {
          const id = record(d)
          if (random() < 0.25) continue
          if (scrap && random() < 0.4) addTake(scrap, id, ++clock), touch(scrap)
          else {
            const into = random() < 0.3 ? null : song && random() < 0.6 ? song : newSong(`s${step}`, ++clock)
            if (into && into !== song) d.songList.push(into)
            d.scrapList.push(newScrap(pick(['tune', 'chords'] as const), id, into?.id ?? null, '', ++clock))
          }
        } else if (what < 0.6) (pick(scrap.versions).edits = { transpose: step }), touch(scrap)
        else if (what < 0.65) (pick(scrap.versions).edits = { octave: step, key: { tonic: step % 12, mode: 'minor' } }), touch(scrap)
        else if (what < 0.69) (scrap.songId = random() < 0.5 || !song ? null : song.id), touch(scrap)
        else if (what < 0.73) (scrap.tags = [...new Set([...scrap.tags, `t${step % 3}`])].sort()), touch(scrap)
        else if (what < 0.75) (scrap.tags = scrap.tags.slice(1)), touch(scrap)
        else if (what < 0.78) (scrap.name = `n${step}`), touch(scrap)
        else if (what < 0.82) copyVersion(scrap, pick(scrap.versions), ++clock)
        else if (what < 0.85) d.scrapList.push(copyScrap(scrap, `c${step}`, ++clock))
        else if (what < 0.9) removeVersion(scrap, pick(scrap.versions).id, ++clock)
        else if (what < 0.93 && song) (song.title = `t${step}`), touch(song)
        else if (what < 0.96 && song) d.forgetSong(song.id, ++clock)
        else {
          for (const id of recordingsUsed([scrap])) deletedByUser.add(id)
          d.forgetScrap(scrap.id)
        }
      }
    }
    for (const [i, d] of devices.entries()) if (d instanceof OldDevice) devices[i] = carrier.devices[i] = Device.updated(d)
    const now = devices as Device[]
    for (const d of now) d.trouble = () => {}
    for (let round = 0; round < 8; round++) {
      for (const d of now) await go(d)
      carrier.finish()
    }
    const before = now.map((d) => d.writes)
    for (const d of now) expect(await go(d), `seed ${seed}`).toMatchObject({ again: false, news: false, problems: [] })
    expect(now.map((d) => d.writes), `seed ${seed} never settles`).toEqual(before)

    for (const d of now) {
      expect(view(d), `seed ${seed}`).toEqual(view(now[0]))
      // Not quite never: somebody may delete something where its audio is, while another device that only has the
      // scrap so far goes on with it.
      for (const id of recordingsUsed(d.scrapList)) expect(d.audio.has(id) || deletedByUser.has(id), `seed ${seed}: ${id} is used but missing`).toBe(true)
      const found = d.arrangementList.map((a) => a.layout.pieces[0].semitones)
      for (const n of layouts) expect(found, `seed ${seed}: arrangement ${n} was lost`).toContain(n)
      for (const id of made) if (!deletedByUser.has(id)) expect(d.audio.has(id), `seed ${seed}: ${id} was lost`).toBe(true)
    }
  }
}, Math.max(600_000, SEEDS * 500))
