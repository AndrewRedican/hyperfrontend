import type { Item } from './batch'
import type { RunStateWrite } from './types'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { REF } from './__test-utils__/harness'
import { takeBatch } from './batch'

/**
 * Builds an item of a lane.
 *
 * @param write - Which write it belongs to.
 * @param document - What it carries.
 * @returns An item of attempt 1 on the linux leg, with nothing to wait for.
 */
function item(write: RunStateWrite, document: unknown): Item {
  return { write, ref: REF, name: 'linux', document, ends: false, after: [], done: promiseResolve(), finish: () => undefined }
}

/**
 * Builds the items of as many task reports, each with a detail of the length given.
 *
 * @param count - How many.
 * @param detail - How long each report's detail is.
 * @returns The items.
 */
function reports(count: number, detail = 0): Item[] {
  return from({ length: count }, (_, index) =>
    item('tasks', { id: `lib-${index}:test`, state: 'running', startedAt: 1, detail: 'x'.repeat(detail) })
  )
}

describe('takeBatch', () => {
  it('takes a write that is no task report alone', () => {
    const lane = [item('leg', { leg: 'linux' }), ...reports(2)]
    expect(takeBatch(lane).length).toBe(1)
  })

  it('takes the task reports in front of the next leg report together', () => {
    const lane = [...reports(3), item('leg', { leg: 'linux' }), ...reports(2)]
    expect(takeBatch(lane).length).toBe(3)
  })

  it('leaves what it did not take in the lane', () => {
    const lane = [...reports(3), item('leg', { leg: 'linux' })]
    takeBatch(lane)
    expect(lane.map((left) => left.write)).toEqual(['leg'])
  })

  it('takes at most 500 task reports', () => {
    expect(takeBatch(reports(501)).length).toBe(500)
  })

  it('takes no more task reports than one write may weigh', () => {
    // why: each report weighs a little over 5,000 bytes, so 104 of them pass 512 KiB with the envelope and the commas
    expect(takeBatch(reports(200, 5000)).length).toBe(103)
  })
})
