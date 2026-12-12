import { describe, expect, test } from 'vitest'
import { combine, commit, emptyLedger, songFrom } from '../src/core/ledger'
import { addPart, addTake, copyVersion, newSong, recordingsUsed, removeVersion, type Id, type Recording, type Song } from '../src/core/model'
import { sync } from '../src/core/sync'
import { Carrier, Device, SyncStopped } from './support/folders'

const recording = (id: Id): Recording => ({ id, createdAt: 1_700_000_000_000, sampleRate: 48000, length: 2, peak: 1, pcm: new Int16Array([1, 32767]) })
let clock = 2_000_000_000_000
const touch = (s: Song) => (s.updatedAt = ++clock)
const go = (d: Device) => sync(d, d, d.memory())

function addSong(d: Device, ...takes: Id[]): Song {
  const song = newSong('Song')
  for (const id of takes) {
    d.audio.set(id, recording(id))
    if (song.parts[0]) addTake(song, song.parts[0], id, ++clock)
    else addPart(song, 'tune', id, ++clock)
  }
  touch(song)
  d.songList.push(song)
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
  return { phone, laptop, carrier, settle, p: () => phone.songList[0], l: () => laptop.songList[0] }
}

/** A song on both devices, all agreeing. */
async function shared(...takes: Id[]) {
  const s = setup()
  addSong(s.phone, ...takes)
  await s.settle()
  return s
}

describe('sync', () => {
  test('a song and a loose take reach the other device with their audio', async () => {
    const { phone, laptop, settle } = setup()
    addSong(phone, 'r1')
    phone.audio.set('loose', recording('loose'))
    await settle()
    expect(laptop.songList).toEqual(phone.songList)
    expect(new Map(laptop.audio)).toEqual(new Map(phone.audio))
  })

  test('with nothing new, nothing is written', async () => {
    const { phone, laptop, settle } = await shared('r1', 'r2')
    const before = phone.writes + laptop.writes
    await settle()
    expect(phone.writes + laptop.writes).toBe(before)
  })

  test('different changes made while apart are both kept', async () => {
    const { settle, p, l } = await shared('r1')
    p().title = 'New name'
    touch(p())
    l().parts[0].versions[0].edits = { octave: 1 }
    l().transpose = 3
    touch(l())
    await settle()
    for (const s of [p(), l()]) {
      expect(s).toMatchObject({ title: 'New name', transpose: 3 })
      expect(s.parts[0].versions.map((v) => v.edits)).toEqual([{ octave: 1 }])
    }
  })

  test('two different corrections of one take are both kept', async () => {
    const { settle, p, l } = await shared('r1')
    p().parts[0].versions[0].edits = { octave: 1 }
    touch(p())
    l().parts[0].versions[0].edits = { octave: -1 }
    touch(l())
    await settle()
    expect(p()).toEqual(l())
    expect(p().parts[0].versions.map((v) => [v.name, v.edits])).toEqual([
      ['Take 1', { octave: -1 }],
      ['Take 1 (other device)', { octave: 1 }],
    ])
  })

  test('a removed version stays removed, and its recording becomes loose on both', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1', 'r2')
    removeVersion(p(), p().parts[0], p().parts[0].versions[0].id, ++clock)
    await settle()
    expect(l().parts[0].versions.map((v) => v.recordingId)).toEqual(['r2'])
    expect(p()).toEqual(l())
    for (const d of [phone, laptop]) expect([...d.audio.keys()].sort()).toEqual(['r1', 'r2'])
  })

  test('a deleted song goes from the other device, audio and all, and stays gone', async () => {
    const { phone, laptop, settle, p } = await shared('r1')
    phone.forgetSong(p().id)
    await settle()
    expect([phone, laptop].map((d) => [d.songList.length, d.audio.size])).toEqual([[0, 0], [0, 0]])
    expect([...phone.disk.keys()].filter((n) => n.endsWith('.wav'))).toEqual([])
  })

  test('a song deleted on one device and worked on elsewhere comes back, with its audio', async () => {
    const { phone, settle, p, l } = await shared('r1')
    phone.forgetSong(p().id)
    l().title = 'Still working on this'
    touch(l())
    await settle()
    expect(p()).toEqual(l())
    expect(p().title).toBe('Still working on this')
    expect(phone.audio.has('r1')).toBe(true)
  })

  test('a take taken out of a song survives the song being deleted', async () => {
    const { phone, laptop, settle, p } = await shared('r1', 'r2')
    removeVersion(p(), p().parts[0], p().parts[0].versions[0].id, ++clock)
    phone.forgetSong(p().id)
    await settle()
    for (const d of [phone, laptop]) expect([d.songList.length, [...d.audio.keys()]]).toEqual([0, ['r1']])
  })

  test('after a song has come back from being deleted, removing a version still leaves its take', async () => {
    const { phone, laptop, settle, p, l } = await shared('r1', 'r2')
    phone.forgetSong(p().id)
    l().title = 'Still working on this'
    touch(l())
    await settle()
    removeVersion(l(), l().parts[0], l().parts[0].versions[0].id, ++clock)
    await settle()
    for (const d of [phone, laptop]) expect([...d.audio.keys()].sort()).toEqual(['r1', 'r2'])
  })

  test('an emptied folder deletes nothing, and fills up again', async () => {
    const { phone, laptop, settle } = await shared('r1')
    phone.disk.clear()
    await settle()
    for (const d of [phone, laptop]) expect([d.songList.length, d.audio.size, [...d.disk.keys()].filter((n) => n.endsWith('.wav')).length]).toEqual([1, 1, 1])
  })

  test('a deleted loose take goes everywhere, unless the other device has put it in a song', async () => {
    const { phone, laptop, settle } = setup()
    for (const id of ['a', 'b']) phone.audio.set(id, recording(id))
    await settle()
    phone.audio.clear()
    addSong(laptop, 'b')
    await settle()
    for (const d of [phone, laptop]) expect([...d.audio.keys()]).toEqual(['b'])
  })

  test('a change made while syncing is not overwritten, and goes the next time', async () => {
    const { phone, laptop, carrier, settle, p, l } = await shared('r1')
    p().title = 'From the phone'
    touch(p())
    await go(phone)
    carrier.finish()
    laptop.interrupt = () => {
      l().transpose = 5
      touch(l())
    }
    expect((await go(laptop)).again).toBe(true)
    expect(l()).toMatchObject({ title: 'Song', transpose: 5 })
    await settle()
    for (const s of [p(), l()]) expect(s).toMatchObject({ title: 'From the phone', transpose: 5 })
  })

  test('a song that arrives before its audio says so, and is whole once the audio comes', async () => {
    const { phone, laptop, carrier } = setup()
    addSong(phone, 'r1')
    await go(phone)
    const [name, audio] = [...phone.disk].find(([n]) => n.endsWith('.wav'))!
    carrier.finish()
    laptop.disk.set(name, { ...audio, bytes: audio.bytes.slice(0, 46) })
    expect(await go(laptop)).toMatchObject({ missing: 1, problems: [] })
    expect(laptop.songList.length).toBe(1)
    laptop.disk.set(name, audio)
    expect(await go(laptop)).toMatchObject({ missing: 0, news: true })
    expect(laptop.audio.get('r1')).toEqual(recording('r1'))
  })

  test('the same song already on both devices is not doubled', async () => {
    const { phone, laptop, settle } = setup()
    addSong(phone, 'r1')
    laptop.songList = phone.songs()
    laptop.audio.set('r1', recording('r1'))
    await settle()
    expect(laptop.songList).toEqual(phone.songList)
    expect(phone.songList[0].parts[0].versions.length).toBe(1)
  })

  test('a file from a newer app is left alone, and no audio is deleted meanwhile', async () => {
    const { phone, laptop, carrier } = setup()
    phone.audio.set('r1', recording('r1'))
    await go(phone)
    carrier.finish()
    await go(laptop)
    const name = 'Song (x) (tablet).json'
    laptop.disk.set(name, { bytes: new TextEncoder().encode('{"format":2,"id":"x","entries":{}}'), modified: 1 })
    phone.audio.clear()
    await go(phone)
    carrier.finish()
    const { problems } = await go(laptop)
    expect(problems[0]).toContain('newer version')
    expect(laptop.audio.has('r1')).toBe(true)
    expect(laptop.disk.has(name)).toBe(true)
  })
})

test('fields from a newer app survive', () => {
  const song = { ...newSong('x'), mood: 'blue' } as Song
  addPart(song, 'tune', 'r1')
  Object.assign(song.parts[0].versions[0], { colour: 'red' })
  expect(songFrom(commit(emptyLedger(song.id), song, 'a'))).toEqual(song)
})

test('ledgers combine to the same thing in any order and any number of times', () => {
  const song = newSong('x')
  addPart(song, 'tune', 'r1', ++clock)
  const base = commit(emptyLedger(song.id), song, 'a')
  const edit = (device: string, work: (s: Song) => void) => {
    const s = structuredClone(songFrom(base)!)
    work(s)
    touch(s)
    return commit(base, s, device)
  }
  const a = edit('a', (s) => (s.title = 'a'))
  const b = edit('b', (s) => (s.parts[0].versions[0].edits = { octave: 1 }))
  const c = commit(base, null, 'c')
  const all = [[a, b, c], [c, b, a], [b, a, c, b, a]].map((list) => list.reduce(combine))
  expect(all[1]).toEqual(all[0])
  expect(all[2]).toEqual(all[0])
  expect(songFrom(all[0])).toMatchObject({ title: 'a', parts: [{ versions: [{ edits: { octave: 1 } }] }] })
  expect(songFrom(combine(base, c))).toBeNull()
})

const SEEDS = Number(process.env.SEEDS ?? 100)

test('random work on three devices with everything going wrong always settles, and no take is lost', async () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    let n = seed * 7919
    const random = () => ((n = (n * 1103515245 + 12345) & 0x7fffffff) >>> 8) / 0x800000
    const pick = <T>(x: T[]): T => x[Math.floor(random() * x.length)]
    const devices = ['phone', 'laptop', 'tablet'].map((name) => new Device(name))
    const carrier = new Carrier(devices)
    const made = new Set<Id>()
    const deletedByUser = new Set<Id>()
    const trouble = () => {
      if (random() < 0.03) throw new SyncStopped('the folder has gone')
      if (random() < 0.03) throw new Error('one file failed')
    }
    for (const d of devices) d.trouble = trouble
    for (let step = 0; step < 90; step++) {
      const d = pick(devices)
      const song = d.songList.length ? pick(d.songList) : null
      const part = song?.parts.length ? pick(song.parts) : null
      const what = random()
      if (what < 0.3) await go(d).catch(() => {})
      else if (what < 0.5) carrier.pass(random)
      else if (what < 0.62 || !song || !part) {
        const id = `r${made.size}`
        made.add(id)
        d.audio.set(id, recording(id))
        if (random() < 0.3) continue
        const into = song && random() < 0.6 ? song : newSong(`s${step}`)
        if (into !== song) d.songList.push(into)
        if (part && into === song) addTake(song, part, id, ++clock)
        else addPart(into, 'tune', id, ++clock)
        touch(into)
      } else if (what < 0.7) (song.transpose = step), touch(song)
      else if (what < 0.82) (pick(part.versions).edits = { octave: step }), touch(song)
      else if (what < 0.87) copyVersion(song, part, pick(part.versions), ++clock)
      else if (what < 0.95) removeVersion(song, part, pick(part.versions).id, ++clock)
      else {
        for (const id of recordingsUsed([song])) deletedByUser.add(id)
        d.forgetSong(song.id)
      }
    }
    for (const d of devices) d.trouble = () => {}
    for (let round = 0; round < 8; round++) {
      for (const d of devices) await go(d)
      carrier.finish()
    }
    const before = devices.map((d) => d.writes)
    for (const d of devices) expect(await go(d), `seed ${seed}`).toMatchObject({ again: false, news: false, problems: [] })
    expect(devices.map((d) => d.writes), `seed ${seed} never settles`).toEqual(before)

    const view = (d: Device) => ({ songs: d.songs().sort((a, b) => (a.id < b.id ? -1 : 1)), audio: [...d.audio.keys()].sort() })
    for (const d of devices) {
      expect(view(d), `seed ${seed}`).toEqual(view(devices[0]))
      // Not quite never: somebody may delete a song where its audio is, while another device that only has the song so
      // far goes on with it.
      for (const id of recordingsUsed(d.songList)) expect(d.audio.has(id) || deletedByUser.has(id), `seed ${seed}: ${id} is used but missing`).toBe(true)
      for (const id of made) if (!deletedByUser.has(id)) expect(d.audio.has(id), `seed ${seed}: ${id} was lost`).toBe(true)
    }
  }
}, 300_000)
