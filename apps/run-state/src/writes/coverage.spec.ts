import type { CoverageTotals, EndedTaskReport, ProjectStatus } from '@hyperfrontend/forge/runs'
import type { Running, Session, Workload } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, NOW, RUN_PAGES, TREE, endedTask, running } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/**
 * Totals whose lines are as given.
 *
 * @param covered - The lines covered.
 * @returns The totals, of 100 lines.
 */
function totals(covered: number): CoverageTotals {
  return { lines: { covered, total: 100 }, branches: { covered: 3, total: 4 }, functions: { covered: 5, total: 5 } }
}

/**
 * The report of a test task with coverage.
 *
 * @param covered - The lines covered.
 * @param outcome - What it ended as.
 * @returns The report.
 */
function tested(covered: number, outcome: EndedTaskReport['outcome'] = 'success'): EndedTaskReport {
  return { ...endedTask('server:test', outcome), coverage: totals(covered) }
}

describe('the coverage of a project', () => {
  let service: Running
  let runs = 500

  /**
   * Reads the coverage the service holds of lib-server on its coverage leg.
   *
   * @returns The coverage, or null.
   */
  async function coverage(): Promise<ProjectStatus['coverage']> {
    return ((await service.send('GET', `/v1/${TENANT}/status?project=lib-server`)).body as ProjectStatus).coverage
  }

  /**
   * Opens and plans a run, its Linux leg started.
   *
   * @param workload - The workload, which names the run.
   * @param leg - The leg to start.
   * @returns The session.
   */
  async function started(workload: Workload, leg = 'linux'): Promise<Session> {
    const session = service.session(workload)
    await session.open()
    await session.plan()
    await session.leg(running(leg))
    return session
  }

  /**
   * A main run heard of a second after the one before.
   *
   * @returns Its workload.
   */
  function nextMain(): Workload {
    service.clock.now += 1000
    return { kind: 'main', run: `${(runs += 1)}` }
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it("answers a main run's test coverage on the coverage leg with the attempt it is from", async () => {
    const workload = nextMain()
    const session = await started(workload)
    await session.tasks('linux', [tested(80)])
    expect(await coverage()).toEqual({ leg: 'linux', totals: totals(80), ref: session.ref, commit: COMMIT, endedAt: NOW + 1000 })
  })

  it('keeps a newer run over a run heard of earlier that reports later', async () => {
    const late = await started(nextMain())
    await (await started(nextMain())).tasks('linux', [tested(81)])
    await late.tasks('linux', [tested(70)])
    expect((await coverage())?.totals).toEqual(totals(81))
  })

  it('keeps a higher attempt over a lower one of the same run', async () => {
    const workload = nextMain()
    const first = await started(workload)
    await (await started({ ...workload, attempt: 2 })).tasks('linux', [tested(82)])
    await first.tasks('linux', [tested(60)])
    expect((await coverage())?.totals).toEqual(totals(82))
  })

  it('takes nothing from a test task that failed', async () => {
    await (await started(nextMain())).tasks('linux', [tested(10, 'failure')])
    expect((await coverage())?.totals).toEqual(totals(82))
  })

  it('takes nothing from a task inherited from an earlier run', async () => {
    const origin = { ref: null, commit: COMMIT, url: `${RUN_PAGES}7`, tree: TREE, node: 'v24.11.0', endedAt: NOW }
    await (await started(nextMain())).tasks('linux', [{ ...tested(11), inherited: origin }])
    expect((await coverage())?.totals).toEqual(totals(82))
  })

  it('takes nothing from a change run', async () => {
    service.clock.now += 1000
    await (await started({ kind: 'change', run: `${(runs += 1)}` })).tasks('linux', [tested(12)])
    expect((await coverage())?.totals).toEqual(totals(82))
  })

  it('answers only the coverage leg, though every leg is kept', async () => {
    await (await started(nextMain(), 'windows')).tasks('windows', [{ ...endedTask('forge:test'), coverage: totals(13) }])
    expect((await service.send('GET', `/v1/${TENANT}/status?project=%40acme%2Fforge`)).body).toEqual(
      expect.objectContaining({ coverage: null })
    )
  })

  it('takes nothing from a try above the first on a host whose credentials do not say which try a job is', async () => {
    const workload: Workload = { ...nextMain(), host: 'loose' }
    await service.session(workload).open()
    const second = await started({ ...workload, attempt: 2 })
    await second.tasks('linux', [tested(14)])
    expect((await coverage())?.totals).toEqual(totals(82))
  })

  it('reads a resend of the same coverage as the same report, and one with none instead as a contradiction', async () => {
    const session = await started(nextMain())
    await session.tasks('linux', [tested(83)])
    const again = await session.tasks('linux', [tested(83)])
    const without = await session.tasks('linux', [{ ...tested(83), coverage: null }])
    expect([again.body, without.body]).toEqual([
      { schema: 1, applied: false, conflicts: [] },
      { schema: 1, applied: false, conflicts: ['task:server:test'] },
    ])
  })
})
