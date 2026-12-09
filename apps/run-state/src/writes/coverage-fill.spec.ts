import type { CoverageTotals, EndedTaskReport, ProjectStatus } from '@hyperfrontend/forge/runs'
import type { Running, Session } from '../__test-utils__/run'
import type { StoredTasks } from '../state/documents'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ended, endedTask, running, runningTask } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'
import { fillsCoverage } from './tasks'

const COVERAGE: CoverageTotals = {
  lines: { covered: 9, total: 10 },
  branches: { covered: 3, total: 4 },
  functions: { covered: 5, total: 5 },
}

/**
 * The end of a test task with coverage.
 *
 * @param outcome - How it ended.
 * @returns The report.
 */
function covered(outcome: EndedTaskReport['outcome'] = 'success'): EndedTaskReport {
  return { ...endedTask('server:test', outcome), coverage: COVERAGE }
}

describe('fillsCoverage', () => {
  it('fills an end in with the coverage it lacked', () => {
    expect(fillsCoverage(endedTask('server:test'), covered())).toBe(true)
  })

  it('takes an end that differs in anything but coverage for no fill', () => {
    expect(fillsCoverage(endedTask('server:test'), covered('failure'))).toBe(false)
  })

  it('never replaces coverage that is held', () => {
    expect(fillsCoverage(covered(), { ...covered(), coverage: { ...COVERAGE, lines: { covered: 10, total: 10 } } })).toBe(false)
  })

  it('takes an end without coverage for no fill', () => {
    expect(fillsCoverage(endedTask('server:test'), { ...endedTask('server:test'), coverage: null })).toBe(false)
  })

  it('takes a start for no fill', () => {
    expect(fillsCoverage(endedTask('server:test'), runningTask('server:test'))).toBe(false)
  })

  it('fills in no task that has not ended', () => {
    expect(fillsCoverage(runningTask('server:test'), covered())).toBe(false)
  })
})

describe('an end sent again with the coverage the service stored it without', () => {
  let service: Running
  let runs = 900

  /**
   * Opens and plans a main run, its Linux leg started, and ends its test task without coverage, as a service of an older contract stored it.
   *
   * @returns The session.
   */
  async function endedWithoutCoverage(): Promise<Session> {
    const session = service.session({ kind: 'main', run: `${(runs += 1)}` })
    await session.open()
    await session.plan()
    await session.leg(running('linux'))
    await session.tasks('linux', [endedTask('server:test')])
    return session
  }

  /**
   * Reads the test task as the service stores it.
   *
   * @param session - The run whose Linux leg holds the test task.
   * @returns The task with its mark and its contradiction, or `undefined` before any report of it.
   */
  async function storedTask(session: Session): Promise<StoredTasks['tasks'][number] | undefined> {
    const stored = (await service.stores.metadata.get(TENANT, 'tasks', `ci/${session.ref.run}/1/linux`))?.value as unknown as StoredTasks
    return stored.tasks.find((task) => task.report.id === 'server:test')
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('stores the coverage beside the end and marks no conflict', async () => {
    const session = await endedWithoutCoverage()
    await session.tasks('linux', [covered()])
    expect(await storedTask(session)).toEqual({ report: covered(), conflict: false, contradiction: null })
  })

  it('fills the end in after the leg has ended, and marks the leg with no conflict', async () => {
    const session = await endedWithoutCoverage()
    await session.leg(ended('linux'))
    await session.tasks('linux', [covered()])
    const attempt = (await service.send('GET', `/v1/${TENANT}/runs/ci/${session.ref.run}/attempts/1`)).body as {
      conflict: boolean
      outcome: string
    }
    expect({ task: await storedTask(session), conflict: attempt.conflict }).toEqual({
      task: { report: covered(), conflict: false, contradiction: null },
      conflict: false,
    })
  })

  it("holds the coverage it filled in as the project's", async () => {
    const session = await endedWithoutCoverage()
    await session.tasks('linux', [covered()])
    const status = (await service.send('GET', `/v1/${TENANT}/status?project=lib-server`)).body as ProjectStatus
    expect(status.coverage).toEqual(
      expect.objectContaining({ leg: 'linux', totals: COVERAGE, ref: expect.objectContaining({ run: session.ref.run }) })
    )
  })

  it('still contradicts an end that changes the outcome as it brings coverage', async () => {
    const session = await endedWithoutCoverage()
    await session.tasks('linux', [covered('failure')])
    expect((await storedTask(session))?.conflict).toBe(true)
  })
})
