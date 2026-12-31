import { beforeEach, describe, expect, it, vi } from 'vitest'
import { awaitTitleChange } from './await-title-change'

/**
 * Lets pending microtasks and mutation records run, then waits a little.
 *
 * @param ms - How long to wait.
 * @returns A promise settled after the wait.
 */
const settle = (ms = 10) => new Promise((resolve) => globalThis.setTimeout(resolve, ms))

beforeEach(() => {
  document.title = 'Guides'
})

describe('awaitTitleChange', () => {
  it('calls back once the title changes', async () => {
    const done = vi.fn<() => void>()
    awaitTitleChange(document, 'Guides', done, 1000)
    document.title = 'Privacy'
    await settle()
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('calls back after the wait when the title never changes', async () => {
    const done = vi.fn<() => void>()
    awaitTitleChange(document, 'Guides', done, 20)
    await settle(60)
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('waits past a cleared title for the new one', async () => {
    const done = vi.fn<() => void>()
    awaitTitleChange(document, 'Guides', done, 1000)
    document.title = ''
    await settle()
    const whileCleared = done.mock.calls.length
    document.title = 'Privacy'
    await settle()
    expect([whileCleared, done.mock.calls.length]).toEqual([0, 1])
  })

  it('ignores head changes that leave the title as it was', async () => {
    const done = vi.fn<() => void>()
    awaitTitleChange(document, 'Guides', done, 1000)
    document.head.appendChild(document.createElement('meta'))
    await settle()
    expect(done).not.toHaveBeenCalled()
  })

  it('calls back only once', async () => {
    const done = vi.fn<() => void>()
    awaitTitleChange(document, 'Guides', done, 30)
    document.title = 'Privacy'
    await settle(80)
    expect(done).toHaveBeenCalledTimes(1)
  })

  it('a cancelled wait never calls back', async () => {
    const done = vi.fn<() => void>()
    const cancel = awaitTitleChange(document, 'Guides', done, 20)
    cancel()
    document.title = 'Privacy'
    await settle(60)
    expect(done).not.toHaveBeenCalled()
  })
})
