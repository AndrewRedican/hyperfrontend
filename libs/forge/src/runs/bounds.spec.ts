import { describe, expect, it } from '@hyperfrontend/testing'
import { RUN_BOUNDS } from './bounds'

describe('RUN_BOUNDS', () => {
  it('holds the sizes a document may weigh, in bytes', () => {
    expect(RUN_BOUNDS).toEqual(
      expect.objectContaining({
        headerBytes: 8 * 1024,
        legReportBytes: 8 * 1024,
        phaseReportBytes: 8 * 1024,
        endBytes: 8 * 1024,
        planBytes: 4 * 1024 * 1024,
        taskReportsBytes: 512 * 1024,
        graphBytes: 8 * 1024 * 1024,
      })
    )
  })

  it('holds the counts a plan and a write are held to', () => {
    expect(RUN_BOUNDS).toEqual(
      expect.objectContaining({
        planLegs: 8,
        legTasks: 2000,
        planTasks: 6000,
        skippedTasks: 5000,
        taskReasons: 5,
        taskNeeds: 64,
        taskReports: 500,
        phases: 16,
        nearLimitEntries: 20,
      })
    )
  })

  it('holds a list of queued runs to a hundred', () => {
    expect(RUN_BOUNDS.queuedRuns).toBe(100)
  })

  it('holds the window of a time: five minutes ahead, a day behind, and seven days and an hour for an inherited task', () => {
    expect(RUN_BOUNDS).toEqual(
      expect.objectContaining({ aheadMs: 5 * 60 * 1000, behindMs: 24 * 60 * 60 * 1000, originBehindMs: (7 * 24 + 1) * 60 * 60 * 1000 })
    )
  })

  it('is frozen', () => {
    expect(Object.isFrozen(RUN_BOUNDS)).toBe(true)
  })
})
