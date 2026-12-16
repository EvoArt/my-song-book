import { describe, expect, test } from 'vitest'
import { addTake, newScrap, type Scrap } from '../src/core/model'
import { ago, anyOther, DAY, longestWaiting, REST, sameDay, type Attention } from '../src/core/recall'

const START = new Date(2026, 0, 10, 12).getTime()
const idea = (id: string, time: number): Scrap => ({ ...newScrap('tune', `rec-${id}`, null, id, time), id })
const nothing = (): Attention => ({ seen: {}, shown: {} })

describe('bringing up an old idea', () => {
  test('only one left alone for a while, and the longest waiting first', () => {
    const scraps = [idea('new', START), idea('old', START - 20 * DAY), idea('older', START - 30 * DAY)]
    expect(longestWaiting(scraps, nothing(), START)?.id).toBe('older')
    expect(longestWaiting(scraps, { seen: { older: START - DAY }, shown: {} }, START)?.id).toBe('old')
    expect(longestWaiting(scraps, { seen: { older: START - DAY }, shown: { old: START - DAY } }, START)).toBeNull()
    expect(longestWaiting([], nothing(), START)).toBeNull()
  })

  test('changing one counts as looking at it, as that may have been done on another device', () => {
    const scrap = idea('a', START - 40 * DAY)
    scrap.updatedAt = START - 3 * DAY
    expect(longestWaiting([scrap], nothing(), START)).toBeNull()
  })

  test('day by day every idea comes up, and none comes twice before all have come once', () => {
    const scraps = Array.from({ length: 40 }, (_, i) => idea(`i${i}`, START - ((i * 17) % 40) * 60_000))
    const attention = nothing()
    const order: string[] = []
    for (let now = START + REST; order.length < 100; now += DAY) {
      const s = longestWaiting(scraps, attention, now)!
      attention.shown[s.id] = now
      order.push(s.id)
    }
    expect(new Set(order.slice(0, 40)).size).toBe(40)
    expect(new Set(order.slice(40, 80)).size).toBe(40)
  })

  test('with only a few it falls quiet until they have rested', () => {
    const scraps = [idea('a', START), idea('b', START + 1)]
    const attention = nothing()
    const days: number[] = []
    for (let day = 0; day < 40; day++) {
      const s = longestWaiting(scraps, attention, START + day * DAY + 5)
      if (s) days.push(day), (attention.shown[s.id] = START + day * DAY + 5)
    }
    expect(days).toEqual([14, 15, 28, 29])
  })

  test('asked for, it need not be old, and is never the one on show', () => {
    const scraps = [idea('a', START), idea('b', START + 1)]
    expect(longestWaiting(scraps, nothing(), START + 2, 0, 'a')?.id).toBe('b')
    expect(longestWaiting([scraps[0]], nothing(), START + 2, 0, 'a')).toBeNull()
  })
})

test('any other idea is one that sounds different', () => {
  const [a, b, c] = [idea('a', START), idea('b', START), idea('c', START)]
  const edited = { ...idea('a2', START), versions: a.versions, activeVersionId: a.activeVersionId }
  expect(anyOther([a, edited], [a])).toBeNull()
  expect(new Set([0, 0.5, 0.99].map((r) => anyOther([a, b, edited, c], [a], () => r)?.id))).toEqual(new Set(['b', 'c']))
  expect(anyOther([a, b, c], [a, b], () => 0.99)?.id).toBe('c')
  // Another take is another sound.
  addTake(edited, 'rec-more')
  expect(anyOther([a, edited], [a], () => 0)?.id).toBe('a2')
})

test('how long ago, by the calendar', () => {
  const back = (days: number) => ago(START - days * DAY, START)
  expect([0, 1, 2, 13, 14, 20, 60, 61, 200, 730, 731, 1100].map(back)).toEqual([
    'today', 'yesterday', '2 days ago', '13 days ago', '2 weeks ago', '2 weeks ago', '8 weeks ago', '2 months ago', '6 months ago', '23 months ago', '2 years ago', '3 years ago',
  ])
  const [late, early] = [new Date(2026, 0, 9, 23, 50).getTime(), new Date(2026, 0, 10, 0, 10).getTime()]
  expect(ago(late, early)).toBe('yesterday')
  expect(sameDay(late, early)).toBe(false)
})
