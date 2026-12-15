import type { LineSink } from '../lines/ship'
import type { HandClock } from './__test-utils__/hand-clock'
import type { ServiceEvent } from './events'
import type { LinesContext, RunContext, ServiceDefinition, ServiceProcess } from './run-contract'
import { EventEmitter } from 'node:events'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from './__test-utils__/hand-clock'
import { runService } from './run'

const REQUEST: ServiceEvent = {
  type: 'request',
  method: 'GET',
  route: 'hello',
  path: null,
  status: 200,
  outcome: 'sent',
  durationMs: 3,
  annotations: {},
}
const REQUEST_LINE = 'request method=GET route=hello status=200 outcome=sent ms=3'

const REFUSED: ServiceEvent = {
  type: 'failure',
  code: 'lines-refused',
  name: 'Error',
  method: null,
  route: null,
  path: null,
  cause: 'status-401',
}
const REFUSED_LINE = 'failure code=lines-refused name=Error cause=status-401\n'

/** One run over a fake process, with what its sink was given. */
interface Run {
  /** The process's events. */
  readonly proc: EventEmitter
  /** The clock the runner keeps its timers on. */
  readonly clock: HandClock
  /** Everything written to either stream, in order. */
  readonly written: string[]
  /** Every line the sink was given, and `(flush)` for each flush. */
  readonly shipped: string[]
  /** Every code the process was ended with. */
  readonly exits: number[]
  /** What the start function was given. */
  readonly context: () => RunContext
}

/**
 * Runs a service whose lines go to a sink that keeps them, and lets its start settle.
 *
 * @param members - What the case replaces in the definition.
 * @param sink - The members the case replaces in what keeps the lines.
 * @param broken - Whether the streams throw on every write.
 * @returns The fakes the service runs on, and what reached them.
 */
const run = async (members: Record<string, unknown> = {}, sink: Partial<LineSink> = {}, broken = false): Promise<Run> => {
  const [written, shipped, exits, clock] = [[] as string[], [] as string[], [] as number[], handClock()]
  let given: RunContext | null = null
  const output = {
    write: (text: string, done?: () => void) => {
      if (broken) {
        throw new Error('write EPIPE')
      }
      written.push(...(text === '' ? [] : [text]))
      done?.()
    },
  }
  const proc = Object.assign(new EventEmitter(), {
    env: {},
    platform: 'linux',
    stdout: output,
    stderr: output,
    exit: (code: number) => void exits.push(code),
  })
  const keeping: LineSink = {
    write: (line) => void shipped.push(line),
    flush: async () => void shipped.push('(flush)'),
    ...sink,
  }
  const definition = {
    environment: { check: () => [], load: () => ({ key: 'value' }) },
    lines: () => keeping,
    start: (_values: unknown, context: RunContext) => {
      given = context
      return { port: 8080, close: async () => undefined }
    },
    ...members,
  }
  void runService(definition as unknown as ServiceDefinition<Record<string, never>>, {
    process: proc as unknown as ServiceProcess,
    clock,
    build: null,
  })
  await flushPromises()
  return { proc, clock, written, shipped, exits, context: () => given as unknown as RunContext }
}

describe('runService, the lines of a service', () => {
  it('hands the sink every line of a run as it writes it, then flushes it', async () => {
    const { proc, written, shipped, context } = await run()
    context().report(REQUEST)
    proc.emit('SIGTERM')
    await flushPromises()
    const lines = ['started port=8080', REQUEST_LINE, 'stopping cause=signal signal=SIGTERM', 'stopped']
    expect({ written, shipped }).toEqual({ written: lines.map((line) => `${line}\n`), shipped: [...lines, '(flush)'] })
  })

  it('hands the sink a fatal block line by line, ahead of the flush', async () => {
    const { shipped, exits } = await run({
      start: () => {
        throw Object.assign(new Error('one\ntwo'), { stack: 'Error: one\ntwo\n    at a (b:1:1)' })
      },
    })
    expect({ shipped, exits }).toEqual({
      shipped: ['fatal cause=start-failed name=Error', 'one', 'two', '    at a (b:1:1)', '(flush)'],
      exits: [1],
    })
  })

  it('opens the sink once, with the values, before the start', async () => {
    const order: unknown[] = []
    await run({
      lines: (values: unknown) => {
        order.push(values)
        return null
      },
      start: () => {
        order.push('start')
        return { close: async () => undefined }
      },
    })
    expect(order).toEqual([{ key: 'value' }, 'start'])
  })

  it.each([
    ['as it opens', async () => undefined],
    ['long after a call', flushPromises],
  ] as [string, () => Promise<void>][])('writes what the sink reports of itself %s to standard output alone', async (_name, wait) => {
    const shipped: string[] = []
    const { written } = await run({
      lines: (_values: unknown, { report }: LinesContext): LineSink => {
        void wait().then(() => report(REFUSED))
        return { write: (line) => void shipped.push(line), flush: async () => undefined }
      },
    })
    await flushPromises()
    expect({ refused: written.filter((text) => text === REFUSED_LINE).length, shipped }).toEqual({
      refused: 1,
      shipped: ['started port=8080'],
    })
  })

  it('writes what the sink reports of its last flush while the process exits', async () => {
    const { proc, written, exits } = await run({
      lines: (_values: unknown, { report }: LinesContext): LineSink => ({
        write: () => undefined,
        flush: async () => report(REFUSED),
      }),
    })
    proc.emit('SIGTERM')
    await flushPromises()
    expect({ last: written.at(-1), exits }).toEqual({ last: REFUSED_LINE, exits: [0] })
  })

  it('never fails a sink for what it reports', async () => {
    const threw: unknown[] = []
    await run({
      lines: (_values: unknown, { report }: LinesContext) => {
        try {
          report({ type: 'request' } as unknown as ServiceEvent)
        } catch (error) {
          threw.push(error)
        }
        return null
      },
    })
    expect(threw).toEqual([])
  })

  it('opens no sink for an environment that is refused', async () => {
    const issue = { name: 'PORT', group: 'http', problem: 'missing', expected: 'a port' }
    const { shipped, exits } = await run({ environment: { check: () => [issue], load: () => ({}) } })
    expect({ shipped, exits }).toEqual({ shipped: [], exits: [78] })
  })

  it('hands the sink what a closed stream does not take', async () => {
    const { shipped, context } = await run({}, {}, true)
    context().report(REQUEST)
    expect(shipped).toEqual(['started port=8080', REQUEST_LINE])
  })

  it('writes no line for an event that cannot be read', async () => {
    const { written, shipped, context } = await run()
    context().report({ type: 'request' } as unknown as ServiceEvent)
    expect({ written, shipped }).toEqual({ written: ['started port=8080\n'], shipped: ['started port=8080'] })
  })
})

describe('runService, a sink that fails', () => {
  it('starts without a sink whose opening throws, and says so first', async () => {
    const { written } = await run({
      lines: () => {
        throw new RangeError('no')
      },
    })
    expect(written).toEqual(['failure code=lines-failed name=RangeError\n', 'started port=8080\n'])
  })

  it('writes what it writes without a sink when lines returns null', async () => {
    const { proc, written, exits } = await run({ lines: () => null })
    proc.emit('SIGTERM')
    await flushPromises()
    expect({ written, exits }).toEqual({
      written: ['started port=8080\n', 'stopping cause=signal signal=SIGTERM\n', 'stopped\n'],
      exits: [0],
    })
  })

  it.each([
    ['rejects', () => Promise.reject(new Error('no'))],
    [
      'throws',
      () => {
        throw new Error('no')
      },
    ],
  ] as [string, () => Promise<void>][])('exits with the same code when the flush %s', async (_name, flush) => {
    const { proc, exits } = await run({}, { flush })
    proc.emit('SIGTERM')
    await flushPromises()
    expect(exits).toEqual([0])
  })

  it('writes and exits as ever when every write of the sink throws', async () => {
    const { proc, written, exits } = await run(
      {},
      {
        write: () => {
          throw new Error('no')
        },
      }
    )
    proc.emit('SIGTERM')
    await flushPromises()
    expect({ lines: written.length, exits }).toEqual({ lines: 3, exits: [0] })
  })

  it('waits for a flush, and for the bound of the streams at most', async () => {
    const { proc, clock, exits } = await run({}, { flush: () => createDeferred<void>().promise })
    proc.emit('SIGTERM')
    await flushPromises()
    clock.advance(1999)
    const early = [...exits]
    clock.advance(1)
    expect({ early, exits }).toEqual({ early: [], exits: [0] })
  })

  it('exits as soon as a slow flush has ended', async () => {
    const sent = createDeferred<void>()
    const { proc, exits } = await run({}, { flush: () => sent.promise })
    proc.emit('SIGTERM')
    await flushPromises()
    const early = [...exits]
    sent.resolve()
    await flushPromises()
    expect({ early, exits }).toEqual({ early: [], exits: [0] })
  })
})
