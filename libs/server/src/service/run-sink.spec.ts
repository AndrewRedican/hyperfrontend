import type { LineSink } from '../lines/ship'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { NO_SINK, openSink } from './run-sink'

/**
 * Builds a sink that keeps its lines.
 *
 * @param lines - Where the lines go.
 * @param members - What replaces a member of it.
 * @returns The sink.
 */
const keeping = (lines: string[], members: Partial<Record<keyof LineSink, unknown>> = {}): LineSink =>
  ({ write: (line: string) => void lines.push(line), flush: async () => undefined, ...members }) as LineSink

/** Throws, as a sink must not. */
const throws = (): never => {
  throw new RangeError('no')
}

describe('openSink', () => {
  it('hands the sink each line of a block', () => {
    const lines: string[] = []
    const { sink, fault } = openSink(() => keeping(lines))
    sink.take('fatal cause=start-failed\n    at a\r\n\n  - b\n')
    expect({ lines, fault }).toEqual({ lines: ['fatal cause=start-failed', '    at a', '  - b'], fault: null })
  })

  it('is no sink and no fault for null', () => {
    expect(openSink(() => null)).toEqual({ sink: NO_SINK, fault: null })
  })

  it.each([
    ['throws', throws, 'RangeError'],
    ['returns nothing', () => undefined, 'TypeError'],
    ['returns a function', () => throws, 'TypeError'],
    ['returns a sink that cannot flush', () => ({ write: () => undefined }), 'TypeError'],
    ['returns a promise that rejects', async () => throws(), 'TypeError'],
  ] as [string, unknown, string][])('is no sink, and one line that says so, for a function that %s', async (_name, open, name) => {
    const opened = openSink(open as () => LineSink | null)
    // why: a rejection nobody handled would fail the test from here on
    await flushPromises()
    expect(opened).toEqual({ sink: NO_SINK, fault: `failure code=lines-failed name=${name}\n` })
  })

  it.each([
    ['throws', throws],
    ['returns a promise that rejects', async () => throws()],
  ] as [string, unknown][])('contains a write that %s', async (_name, write) => {
    const { sink } = openSink(() => keeping([], { write }))
    const take = (): void => sink.take('started\n')
    await flushPromises()
    expect(take).not.toThrow()
  })

  it.each([
    ['resolves', async () => undefined],
    ['returns nothing', () => undefined],
    ['throws', throws],
    ['rejects', async () => throws()],
  ] as [string, unknown][])('calls back after a flush that %s', async (_name, flush) => {
    const { sink } = openSink(() => keeping([], { flush }))
    sink.flush()
    const done = createDeferred<string>()
    sink.flushed(() => done.resolve('done'))
    expect(await done.promise).toBe('done')
  })

  it('does not call back while the flush goes on', async () => {
    const { sink } = openSink(() => keeping([], { flush: () => createDeferred<void>().promise }))
    const called: string[] = []
    sink.flush()
    sink.flushed(() => called.push('done'))
    await flushPromises()
    expect(called).toEqual([])
  })
})

describe('NO_SINK', () => {
  it('calls back within the call', () => {
    const called: string[] = []
    NO_SINK.take('started\n')
    NO_SINK.flush()
    NO_SINK.flushed(() => called.push('done'))
    expect(called).toEqual(['done'])
  })
})
