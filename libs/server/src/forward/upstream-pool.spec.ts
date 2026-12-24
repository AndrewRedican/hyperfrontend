import { Agent } from 'node:https'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { createPool, hintMs } from './upstream-pool'

describe('upstream pool', () => {
  it('pools an https upstream on an https agent', () => {
    expect(createPool(true, 3000, handClock()).agent).toBeInstanceOf(Agent)
  })

  it.each([
    ['timeout=5, max=100', 4000],
    ['max=100, timeout=2', 1000],
    ['Timeout = 1', 0],
    ['max=100', null],
    [undefined, null],
  ])('reads the keep-alive hint %s as %s ms', (keepAlive, expected) => {
    expect(hintMs(keepAlive)).toBe(expected)
  })
})
