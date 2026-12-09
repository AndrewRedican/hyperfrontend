import { describe, expect, it } from '@hyperfrontend/testing'
import { SYSTEM_CLOCK } from '../clock'
import { createTransferCounts, createWriteLocks } from './lock'

const OPEN = new AbortController().signal

describe('createWriteLocks', () => {
  it('lets one holder at a time take a lock without waiting', () => {
    const locks = createWriteLocks(SYSTEM_CLOCK)
    const first = locks.tryAcquire('r')
    expect([first !== null, locks.tryAcquire('r'), locks.tryAcquire('s') !== null]).toEqual([true, null, true])
  })

  it('hands a released lock to the next waiter', async () => {
    const locks = createWriteLocks(SYSTEM_CLOCK)
    const first = (await locks.acquire('r', 1000, OPEN)) as () => void
    const second = locks.acquire('r', 1000, OPEN)
    first()
    first()
    const next = (await second) as () => void
    const held = locks.tryAcquire('r')
    next()
    expect({ held, free: locks.tryAcquire('r') !== null }).toEqual({ held: null, free: true })
  })

  it('gives up a wait at its bound', async () => {
    const locks = createWriteLocks(SYSTEM_CLOCK)
    locks.tryAcquire('r')
    expect(await locks.acquire('r', 10, OPEN)).toBeNull()
  })

  it('gives up a wait when its signal aborts, before or during it', async () => {
    const locks = createWriteLocks(SYSTEM_CLOCK)
    locks.tryAcquire('r')
    const during = new AbortController()
    const waiting = locks.acquire('r', 1000, during.signal)
    during.abort()
    const before = new AbortController()
    before.abort()
    expect([await waiting, await locks.acquire('r', 1000, before.signal)]).toEqual([null, null])
  })
})

describe('createTransferCounts', () => {
  it('counts the transfers of a repository until each ends, once', () => {
    const transfers = createTransferCounts()
    const first = transfers.begin('r')
    const second = transfers.begin('r')
    const during = transfers.count('r')
    first()
    first()
    const one = transfers.count('r')
    second()
    expect([during, one, transfers.count('r')]).toEqual([2, 1, 0])
  })
})
