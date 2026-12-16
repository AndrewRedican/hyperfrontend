import type { LineStore } from '@hyperfrontend/server/store'
import { memoryLineStore } from '@hyperfrontend/server/store'
import { createDeferred, describe, expect, it } from '@hyperfrontend/testing'
import { NOW, SETTINGS } from '../__test-utils__/run'
import { trimTurn } from './trim'

const WEEK = 604800000

/**
 * Builds lines written one a millisecond, the last of them at the specs' time.
 *
 * @param count - How many.
 * @returns The lines, oldest first.
 */
const written = (count: number) => Array.from({ length: count }, (_, index) => ({ at: NOW - count + 1 + index, line: `line ${index}` }))

/**
 * Builds a turn nobody has told to stop.
 *
 * @returns The turn, as much of it as the trim reads.
 */
const going = () => ({ signal: new AbortController().signal })

describe('trimTurn', () => {
  it('removes what is older than the days the settings keep, whoever wrote it', async () => {
    const lines = memoryLineStore()
    await lines.append('statistics', [
      { at: NOW - WEEK - 1, line: 'too old' },
      { at: NOW - WEEK + 1, line: 'young enough' },
    ])
    await trimTurn({ lines, settings: SETTINGS, now: () => NOW })(going())
    expect((await lines.query({ limit: 10 })).map((line) => line.line)).toEqual(['young enough'])
  })

  it('lets a flood push out its own writer alone, down to an equal share', async () => {
    const lines = memoryLineStore()
    await lines.append('shield', written(10))
    await lines.append('statistics', written(1500))
    await trimTurn({ lines, settings: SETTINGS, now: () => NOW })(going())
    expect((await lines.sources()).map(({ source, lines: held }) => [source, held]).sort()).toEqual([
      ['shield', 10],
      ['statistics', 500],
    ])
  })

  it('keeps a writer past its share while the whole is within its bound', async () => {
    const lines = memoryLineStore()
    await lines.append('statistics', written(900))
    await trimTurn({ lines, settings: SETTINGS, now: () => NOW })(going())
    expect((await lines.sources())[0]?.lines).toBe(900)
  })

  it('ends once it is told to stop, whatever the store is still removing', async () => {
    const stop = new AbortController()
    const endless: LineStore = { ...memoryLineStore(), trim: () => createDeferred<number>().promise }
    const turn = trimTurn({ lines: endless, settings: SETTINGS, now: () => NOW })({ signal: stop.signal })
    stop.abort()
    expect(await turn).toBeUndefined()
  })

  it('ends at once when it was told before it began', async () => {
    const endless: LineStore = { ...memoryLineStore(), trim: () => createDeferred<number>().promise }
    expect(await trimTurn({ lines: endless, settings: SETTINGS, now: () => NOW })({ signal: AbortSignal.abort() })).toBeUndefined()
  })

  it('waits for a removal an earlier turn left under way, instead of starting one beside it', async () => {
    const removal = createDeferred<number>()
    let begun = 0
    const trim = (): Promise<number> => {
      begun += 1
      return removal.promise
    }
    const turn = trimTurn({ lines: { ...memoryLineStore(), trim }, settings: SETTINGS, now: () => NOW })
    await turn({ signal: AbortSignal.abort() })
    const next = turn(going())
    removal.resolve(1)
    await next
    expect(begun).toBe(1)
  })

  it('removes again once the removal before it has ended', async () => {
    let begun = 0
    const trim = async (): Promise<number> => (begun += 1)
    const turn = trimTurn({ lines: { ...memoryLineStore(), trim }, settings: SETTINGS, now: () => NOW })
    await turn(going())
    await turn(going())
    expect(begun).toBe(2)
  })
})
