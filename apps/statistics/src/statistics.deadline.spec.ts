import { describe, expect, it, jest, waitUntil } from '@hyperfrontend/testing'
import { createFakeNpm } from './__test-utils__/fake-npm'
import { whileRunning } from './__test-utils__/run-statistics'

jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  // note: every timer is the real one but the thirty minutes a collection is given, which pass here in 40 milliseconds
  setTimeout: (callback: (...args: unknown[]) => void, delay: number, ...args: unknown[]) =>
    setTimeout(callback, delay === 1_800_000 ? 40 : delay, ...args),
}))

describe('service-statistics, with a collection that outlasts the time it is given', () => {
  it('writes the collection as a timed-out turn, with the requests it had made by then', async () => {
    const npm = createFakeNpm('2026-09-11')
    npm.mode = 'silent'
    const line = await whileRunning(npm, {}, (running) =>
      waitUntil(() => running.lines.find((entry) => entry.startsWith('turn schedule=collect outcome=timed-out')), {
        timeout: 10000,
        interval: 5,
      })
    )
    expect(line.replace(/ ms=\d+/, ' ms=N')).toBe('turn schedule=collect outcome=timed-out ms=N failures=1 requests=1\n')
  })
})
