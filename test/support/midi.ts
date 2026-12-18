/** Reads a standard MIDI file back, written separately from the writer so that a mistake in one is not repeated in the other. */

export interface ReadNote { tick: number; length: number; pitch: number; velocity: number; channel: number }
export interface ReadTrack { name: string; program: number | null; pan: number | null; notes: ReadNote[] }
export interface ReadSong {
  format: number
  division: number
  tempos: { tick: number; bpm: number }[]
  metres: { tick: number; beats: number; unit: number }[]
  key: { sharps: number; minor: boolean } | null
  name: string
  tracks: ReadTrack[]
}

export function readMidi(bytes: Uint8Array): ReadSong {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (tag(0) !== 'MThd' || v.getUint32(4) !== 6) throw new Error('no header')
  const format = v.getUint16(8)
  const count = v.getUint16(10)
  const division = v.getUint16(12)
  const song: ReadSong = { format, division, tempos: [], metres: [], key: null, name: '', tracks: [] }
  let at = 14
  for (let t = 0; t < count; t++) {
    if (tag(at) !== 'MTrk') throw new Error(`track ${t} has no MTrk`)
    const end = at + 8 + v.getUint32(at + 4)
    at += 8
    const track: ReadTrack = { name: '', program: null, pan: null, notes: [] }
    const open = new Map<number, { tick: number; velocity: number }>()
    let tick = 0
    let status = 0
    let ended = false
    const varLength = () => {
      let n = 0
      for (;;) {
        const b = bytes[at++]
        n = (n << 7) | (b & 0x7f)
        if (!(b & 0x80)) return n
      }
    }
    while (at < end) {
      tick += varLength()
      if (bytes[at] & 0x80) status = bytes[at++]
      if (status === 0xff) {
        const type = bytes[at++]
        const n = varLength()
        const data = bytes.subarray(at, at + n)
        at += n
        if (type === 0x03) track.name = new TextDecoder().decode(data)
        if (type === 0x51) song.tempos.push({ tick, bpm: 60e6 / ((data[0] << 16) | (data[1] << 8) | data[2]) })
        if (type === 0x58) song.metres.push({ tick, beats: data[0], unit: 2 ** data[1] })
        if (type === 0x59) song.key = { sharps: (data[0] << 24) >> 24, minor: data[1] === 1 }
        if (type === 0x2f) ended = true
        continue
      }
      const kind = status & 0xf0
      const channel = status & 0x0f
      if (kind === 0xc0 || kind === 0xd0) {
        if (kind === 0xc0) track.program = bytes[at]
        at += 1
        continue
      }
      const [a, b] = [bytes[at], bytes[at + 1]]
      at += 2
      if (kind === 0xb0 && a === 10) track.pan = b
      const key = channel * 128 + a
      if (kind === 0x90 && b > 0) {
        if (open.has(key)) throw new Error(`note ${a} started twice at ${tick}`)
        open.set(key, { tick, velocity: b })
      } else if (kind === 0x80 || kind === 0x90) {
        const on = open.get(key)
        if (!on) throw new Error(`note ${a} let go at ${tick} without starting`)
        open.delete(key)
        track.notes.push({ tick: on.tick, length: tick - on.tick, pitch: a, velocity: on.velocity, channel })
      }
    }
    if (!ended) throw new Error(`track ${t} has no end`)
    if (open.size) throw new Error(`track ${t} has notes still held at its end`)
    if (t === 0) song.name = track.name
    else song.tracks.push({ ...track, notes: track.notes.sort((x, y) => x.tick - y.tick || x.pitch - y.pitch) })
    at = end
  }
  return song
}

/** Seconds from the start at a tick, by the tempos. */
export function secondsAt(song: Pick<ReadSong, 'tempos' | 'division'>, tick: number): number {
  let seconds = 0
  let [from, bpm] = [0, 120]
  for (const t of song.tempos) {
    if (t.tick >= tick) break
    seconds += ((t.tick - from) / song.division) * (60 / bpm)
    ;[from, bpm] = [t.tick, t.bpm]
  }
  return seconds + ((tick - from) / song.division) * (60 / bpm)
}
