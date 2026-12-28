import type { Execution, ExecutionLane } from './execution'
import { describe, expect, it } from 'vitest'
import { T0, fromRecord, sampleRecord } from './__test-utils__/fixtures'
import { awaitedLanes } from './execution'

const ended = fromRecord(sampleRecord())

/** A job that has not reported. */
const SILENT: Partial<ExecutionLane> = { status: 'queued', conclusion: null, startedAt: null, endedAt: null, complete: false }

/** A job that reported its start a second into the run. */
const REPORTING: Partial<ExecutionLane> = { status: 'running', conclusion: null, startedAt: T0 + 1000, endedAt: null, complete: false }

/**
 * The sample run while it is under way.
 *
 * @param linux - How the Linux job stands
 * @param windows - How the Windows job stands
 * @param rest - What else differs from the ended run
 * @returns The execution
 */
function underWay(linux: Partial<ExecutionLane>, windows: Partial<ExecutionLane>, rest: Partial<Execution> = {}): Execution {
  return {
    ...ended,
    status: 'in_progress',
    outcome: null,
    conclusion: null,
    lanes: ended.lanes.map((lane) => ({ ...lane, ...(lane.environment === 'linux' ? linux : windows) })),
    ...rest,
  }
}

describe('awaitedLanes', () => {
  it('names a planned job that has not reported, awaited since the first job did', () => {
    expect(awaitedLanes(underWay(SILENT, REPORTING))).toEqual([{ environment: 'linux', since: T0 + 1000 }])
  })

  it('dates the wait from the last report of the run while no job has reported', () => {
    expect(awaitedLanes(underWay(SILENT, SILENT, { updatedAt: T0 + 5 }))).toEqual([
      { environment: 'linux', since: T0 + 5 },
      { environment: 'windows', since: T0 + 5 },
    ])
  })

  it('takes no date from a job carried over from an earlier attempt', () => {
    expect(awaitedLanes(underWay(SILENT, { carried: true, ranIn: 1 }, { updatedAt: T0 + 5 }))).toEqual([
      { environment: 'linux', since: T0 + 5 },
    ])
  })

  it('names none while every job reports', () => {
    expect(awaitedLanes(underWay(REPORTING, REPORTING))).toEqual([])
  })

  it('names none once the run is over', () => {
    expect(awaitedLanes({ ...underWay(SILENT, REPORTING), status: 'completed' })).toEqual([])
  })

  it('names none for an attempt that went silent without an end', () => {
    expect(awaitedLanes(underWay(SILENT, REPORTING, { abandoned: true }))).toEqual([])
  })
})
