/** Recording along: getting ready what is in the headphones, and knowing what to do with the take. */

import { beforeTheOne, clickBacking, clickPulse, countIn, joinIn, pulseUnder, roundsToJam, soundIn, trialBacking, type Backing } from '../core/along'
import { activeVersion, newId, type Id, type Pulse, type Scrap, type Version } from '../core/model'
import { retuneOf } from '../core/transcribe'
import { layOut, newPiece, traitsOf, type Piece, type Traits, type Trial } from '../core/trial'
import { knownLag } from '../platform/lag'
import { listenTo } from '../platform/listener'
import { mixTrial, type Source } from '../platform/mix'
import type { Take } from '../platform/recorder'
import { attend } from './recall.svelte'
import { book } from './store.svelte'
import { bench, change } from './trial.svelte'

/** A take as it is to be stored. */
export interface Made {
  samples: Float32Array<ArrayBuffer>
  pulse?: Pulse
  /** Puts it on the bench, where it was played. Missing when there was only a click. */
  join?: (scrapId: Id, versionId: Id | null) => void
}

export interface Session {
  backing: Backing
  /** What it was played over, to say where it may belong. */
  over: Scrap | null
  finish: (take: Take) => Made
}

/** When the music began, in seconds of the take, as the player heard it. */
const oneIn = (take: Take, { one }: Backing) => (take.backingAt ?? 0) + one + (knownLag() ?? take.lateness)

/** Leaves out the count, if there is nothing in it. `one` is where the music begins in what is left. */
function cut(take: Take, backing: Backing): { samples: Float32Array<ArrayBuffer>; one: number } {
  const one = oneIn(take, backing)
  const skip = beforeTheOne(take.samples, take.sampleRate, backing.clicks.map((c) => ({ ...c, at: c.at + one - backing.one })), one)
  return { samples: take.samples.slice(skip), one: one - skip / take.sampleRate }
}

export function overClick(tempo: number, beatsPerBar: number, through: boolean): Session {
  const backing = clickBacking(tempo, beatsPerBar, through, 48000)
  return {
    backing, over: null,
    finish(take) {
      const { samples, one } = cut(take, backing)
      return { samples, pulse: clickPulse(tempo, beatsPerBar, -one) }
    },
  }
}

const scrapOf = (id: Id) => book.scraps.find((s) => s.id === id)
const takeOf = (p: Piece, scrap: Scrap): Version => scrap.versions.find((v) => v.id === p.versionId) ?? activeVersion(scrap)

/** One scrap by itself, as a trial to record over. */
export const justThis = (scrap: Scrap): Trial => ({ pieces: [newPiece(newId(), scrap.id)], leadId: null })

/** What is on the bench, those that are not here included, so that they are not lost from it. */
export const onBench = (): Trial => {
  const { pieces, leadId } = $state.snapshot(bench.now) as Trial
  return { leadId, pieces }
}

/** Only one thing, once through, can go round until the player stops. */
export const canJam = ({ pieces }: Trial) => pieces.length === 1 && pieces[0].times === 1

/**
 * `trial` is played as it is laid out now. With `jam` the one scrap in it goes round until the player stops. With `onto`
 * it is what is on the bench, and the take is added there. Without, the bench is cleared for the two of them.
 */
export async function overTrial(trial: Trial, { jam, onto }: { jam: boolean; onto: boolean }): Promise<Session> {
  const sources = new Map<Id, Source>()
  for (const p of trial.pieces) {
    const scrap = $state.snapshot(scrapOf(p.scrapId)) as Scrap | undefined
    if (!scrap) continue
    const { recordingId, edits } = takeOf(p, scrap)
    const info = book.recordings[recordingId]
    if (!info) continue
    const listening = await listenTo(recordingId)
    sources.set(p.id, { recordingId, peak: info.peak, voice: scrap.kind === 'tune', traits: traitsOf(scrap.kind, edits, listening), retune: retuneOf(scrap.kind, edits, listening) })
  }
  const traits: Map<Id, Traits> = new Map([...sources].map(([id, s]) => [id, s.traits]))
  let placed = layOut(trial, traits)
  if (!placed.length) throw new Error('Its recording is not on this device. If it was made on another one, it may still be on its way.')
  if (jam) placed = layOut({ ...trial, pieces: [{ ...trial.pieces[0], times: roundsToJam(placed) }] }, traits)
  const { sampleRate } = book.recordings[sources.get(placed[0].piece.id)!.recordingId]
  const backing = trialBacking(await mixTrial(placed, sources, sampleRate), sampleRate, countIn(placed, traits))
  attend(...placed.filter((p) => p.piece.volume).map((p) => p.piece.scrapId))

  return {
    backing, over: scrapOf(placed[0].piece.scrapId) ?? null,
    finish(take) {
      const { samples, one } = cut(take, backing)
      const sound = soundIn(samples, take.sampleRate)
      return {
        samples,
        pulse: pulseUnder(placed, traits, -one, sound) ?? undefined,
        join(scrapId, versionId) {
          const joined = joinIn(trial, placed, { ...newPiece(newId(), scrapId), versionId }, -one, sound, jam)
          // If the take went into a scrap that was playing, that one goes on playing the take that was heard.
          const scrap = scrapOf(scrapId)
          const pieces = joined.pieces.map((p) => {
            const was = [...sources].find(([id]) => id === p.id)?.[1].recordingId
            return versionId && p.scrapId === scrapId && !p.versionId && was ? { ...p, versionId: scrap?.versions.find((v) => v.recordingId === was)?.id ?? null } : p
          })
          change((b) => Object.assign(b, { pieces, leadId: joined.leadId }, onto ? {} : { fitted: false, keptId: null, kept: null }))
        },
      }
    },
  }
}
