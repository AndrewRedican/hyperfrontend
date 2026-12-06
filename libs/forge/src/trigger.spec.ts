import type { CiRun } from './ci-host'
import type { RunHeader, RunTrigger } from './runs/model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { HEADER } from './runs/__test-utils__/documents'
import { checkWire } from './runs/check'

/** `true` only where two types are each assignable to the other. */
type Same<Left, Right> = [Left] extends [Right] ? ([Right] extends [Left] ? true : false) : false

// note: Each line stops compiling the day the two unions differ: the entries may not import each other, so this spec holds them equal.
const HOST_AND_RUNS: Same<CiRun['trigger'], RunTrigger> = true

const HOST_AND_HEADER: Same<CiRun['trigger'], RunHeader['trigger']> = true

// note: Every trigger a CI host names, keyed so that a missing or an extra one does not compile.
const TRIGGERS: Readonly<Record<CiRun['trigger'], true>> = { push: true, change: true, manual: true, schedule: true, other: true }

describe('the trigger of a run', () => {
  it('is the same union in the root entry and in the runs entry', () => {
    expect({ HOST_AND_RUNS, HOST_AND_HEADER }).toEqual({ HOST_AND_RUNS: true, HOST_AND_HEADER: true })
  })

  it.each(Object.keys(TRIGGERS))('is accepted in a header when a CI host names it %s', (trigger) => {
    expect(checkWire('header', { ...HEADER, trigger })).toBeNull()
  })
})
