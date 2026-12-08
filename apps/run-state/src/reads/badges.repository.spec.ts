import type { CoverageTotals, EndedTaskReport, RunPlan } from '@hyperfrontend/forge/runs'
import type { Answer, Running, Session } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, ended, endedPhase, endedTask, MAIN_PLAN, NOW, running } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/** A main plan with no work: no leg and no chain. */
const NO_WORK: RunPlan = { ...MAIN_PLAN, legs: [], chains: [] }

/**
 * The report of a test task that succeeded, its lines as given.
 *
 * @param id - The task.
 * @param covered - The lines covered.
 * @param total - The lines found.
 * @returns The report.
 */
function tested(id: string, covered: number, total: number): EndedTaskReport {
  const coverage: CoverageTotals = { lines: { covered, total }, branches: { covered: 0, total: 0 }, functions: { covered: 0, total: 0 } }
  return { ...endedTask(id), coverage }
}

/**
 * The title an image carries.
 *
 * @param answer - The service's answer.
 * @returns The text of its title.
 */
function titleOf(answer: Answer): string {
  return /<title>(.*)<\/title>/.exec(answer.body as string)?.[1] ?? ''
}

describe("the repository's badges", () => {
  let service: Running
  let runs = 300

  /**
   * Opens and plans a main run heard of a second after the one before.
   *
   * @param plan - What the run plans: some legs, or no work.
   * @returns The session.
   */
  async function planned(plan: RunPlan): Promise<Session> {
    service.clock.now += 1000
    const session = service.session({ kind: 'main', run: `${(runs += 1)}` })
    await session.open()
    await session.plan(plan)
    return session
  }

  /**
   * Runs both legs of the sample plan with every task a success, Linux's with the coverage given.
   *
   * @param session - The writes of the attempt.
   * @param linux - The test tasks of the Linux leg.
   * @returns A promise that resolves once both legs ended.
   */
  async function passLegs(session: Session, linux: readonly EndedTaskReport[]): Promise<void> {
    await session.leg(running('linux'))
    await session.tasks('linux', [...linux, endedTask('forge:lint')])
    await session.leg(ended('linux'))
    await session.leg(running('windows'))
    await session.tasks('windows', [endedTask('forge:test')])
    await session.leg(ended('windows'))
  }

  /**
   * Reads the repository's build badge, after its cached image is due to be drawn again.
   *
   * @param theme - The look's query, empty for the plain one.
   * @returns The title of the image.
   */
  async function build(theme = ''): Promise<string> {
    service.clock.now += 30_000
    return titleOf(await service.send('GET', `/v1/${TENANT}/badge.svg${theme}`))
  }

  /**
   * Reads the repository's coverage badge, after its cached image is due to be drawn again.
   *
   * @returns The title of the image.
   */
  async function coverage(): Promise<string> {
    service.clock.now += 30_000
    return titleOf(await service.send('GET', `/v1/${TENANT}/coverage.svg?theme=dark`))
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('says no status and no data before any main run', async () => {
    expect([await build(), await coverage()]).toEqual(['build: no status', 'coverage: no data'])
  })

  it('reads passing for a run with no work, ended a success', async () => {
    const session = await planned(NO_WORK)
    await session.end({ schema: 1, outcome: 'success', legs: null })
    expect(await build('?theme=dark')).toBe('build: passing')
  })

  it('reads failing for a run whose release phase failed after every leg passed', async () => {
    const session = await planned(MAIN_PLAN)
    await passLegs(session, [tested('forge:test', 50, 100), tested('server:test', 30, 100)])
    await session.phase(endedPhase('release', 'failure'))
    await session.end()
    expect(await build()).toBe('build: failing')
  })

  it('reads passing for a run whose skipped phases were never reported', async () => {
    const session = await planned(MAIN_PLAN)
    await passLegs(session, [tested('forge:test', 90, 100), tested('server:test', 20, 100)])
    await session.end()
    expect(await build()).toBe('build: passing')
  })

  it('walks past a cancelled and an incomplete attempt to the newest that passed or failed', async () => {
    await (await planned(NO_WORK)).end({ schema: 1, outcome: 'cancelled', legs: null })
    await (await planned(MAIN_PLAN)).end()
    expect(await build()).toBe('build: passing')
  })

  it('walks past no more than 20 attempts', async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) await (await planned(NO_WORK)).end({ schema: 1, outcome: 'cancelled', legs: null })
    expect(await build()).toBe('build: no status')
  })

  it("sums every project's lines on the coverage leg while no graph is held", async () => {
    expect(await coverage()).toBe('coverage: 55.0%')
  })

  it('sums only the projects of the newest graph a main run wrote', async () => {
    const session = await planned(NO_WORK)
    await session.graph({ schema: 1, commit: COMMIT, generatedAt: NOW, body: { schema: 1, projects: [{ name: '@acme/forge' }] } })
    expect(await coverage()).toBe('coverage: 90.0%')
  })

  it('names no project of a graph whose projects are no objects, and so sums nothing', async () => {
    const session = await planned(NO_WORK)
    await session.graph({ schema: 1, commit: COMMIT, generatedAt: NOW, body: { schema: 1, projects: ['@acme/forge', null] } })
    expect(await coverage()).toBe('coverage: no data')
  })
})
