import type { InterruptHost } from './interrupt'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { PROCESS_INTERRUPTS, untilInterrupted } from './interrupt'

/** An interrupt host that records what was asked of it, and can deliver Ctrl-C. */
interface FakeHost extends InterruptHost {
  /** What was asked, in order. */
  readonly calls: string[]
  /** Delivers Ctrl-C to the listener, as the process would. */
  readonly press: () => void
}

/**
 * An interrupt host that records what was asked of it.
 *
 * @returns A host that records each call and can press Ctrl-C
 */
function fakeHost(): FakeHost {
  const calls: string[] = []
  let registered: (() => void) | null = null
  let listening: (() => void) | null = null
  return {
    calls,
    once: (listener) => {
      calls.push('once')
      registered = listener
      listening = listener
    },
    off: (listener) => {
      calls.push(listener === registered ? 'off' : 'off another')
      listening = null
    },
    raise: () => void calls.push('raise'),
    press: () => {
      const listener = listening
      listening = null
      listener?.()
    },
  }
}

describe('untilInterrupted', () => {
  it('answers what the work answered and stops listening after it', async () => {
    const host = fakeHost()
    expect([await untilInterrupted(() => createPromise<number>((resolve) => resolve(7)), host), host.calls]).toEqual([7, ['once', 'off']])
  })

  it('stops listening after work that failed', async () => {
    const host = fakeHost()
    const failed = await untilInterrupted(() => createPromise<number>((_, reject) => reject(createError('boom'))), host).catch(
      (error: Error) => error.message
    )
    expect([failed, host.calls]).toEqual(['boom', ['once', 'off']])
  })

  it('aborts the work at Ctrl-C, then raises it again', async () => {
    const host = fakeHost()
    const seen = await untilInterrupted(
      (signal) =>
        createPromise<boolean>((resolve) => {
          signal.addEventListener('abort', () => resolve(signal.aborted))
          host.press()
        }),
      host
    )
    expect([seen, host.calls]).toEqual([true, ['once', 'raise', 'off']])
  })

  it('listens to the process for Ctrl-C by default', () => {
    expect(Object.keys(PROCESS_INTERRUPTS)).toEqual(['once', 'off', 'raise'])
  })
})
