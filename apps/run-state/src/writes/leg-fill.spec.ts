import type { EndedLegReport } from '@hyperfrontend/forge/runs'
import type { Running, Session } from '../__test-utils__/run'
import type { StoredAttempt } from '../state/documents'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ended, RUN_PAGES, running } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'
import { fillsLegMeasures } from './reports'

/** The address of the page of the job that ran the leg. */
const JOB = `${RUN_PAGES}8127/job/5512`

/** The Linux leg's end with the address of its job's page. */
const LINKED: EndedLegReport = { ...ended('linux'), url: JOB }

describe('fillsLegMeasures', () => {
  it("fills an end in with the address of its job's page", () => {
    expect(fillsLegMeasures(ended('linux'), LINKED)).toBe(true)
  })

  it('takes an end that differs in anything but the address for no fill', () => {
    expect(fillsLegMeasures(ended('linux'), { ...LINKED, complete: false })).toBe(false)
  })

  it('never replaces an address that is held, null included', () => {
    expect(fillsLegMeasures({ ...ended('linux'), url: null }, LINKED)).toBe(false)
  })

  it('takes an end that brings no address for no fill', () => {
    expect(fillsLegMeasures(ended('linux'), { ...ended('linux'), url: null })).toBe(false)
  })

  it('takes a start for no fill', () => {
    expect(fillsLegMeasures(ended('linux'), { ...running('linux'), url: JOB })).toBe(false)
  })

  it('fills in no leg that has not ended', () => {
    expect(fillsLegMeasures(running('linux'), LINKED)).toBe(false)
  })
})

describe("a leg's end sent again with the address the service stored it without", () => {
  let service: Running
  let runs = 800

  /**
   * Opens and plans a main run, and ends its Linux leg without the address of its job's page, as a service of an older contract stored it.
   *
   * @returns The session.
   */
  async function endedWithoutUrl(): Promise<Session> {
    const session = service.session({ kind: 'main', run: `${(runs += 1)}` })
    await session.open()
    await session.plan()
    await session.leg(running('linux'))
    await session.leg(ended('linux'))
    return session
  }

  /**
   * Reads the attempt as the service stores it.
   *
   * @param session - The run.
   * @returns The stored attempt.
   */
  async function stored(session: Session): Promise<StoredAttempt> {
    return (await service.stores.metadata.get(TENANT, 'attempts', `ci/${session.ref.run}/1`))?.value as unknown as StoredAttempt
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('stores the address beside the end, marks no conflict, and answers that it applied', async () => {
    const session = await endedWithoutUrl()
    const answer = await session.leg(LINKED)
    expect({ answer: answer.body, leg: (await stored(session)).legs['linux'] }).toEqual({
      answer: { schema: 1, applied: true, conflicts: [] },
      leg: expect.objectContaining({ report: LINKED, conflict: false }),
    })
  })

  it('fills the end in after the attempt has ended, and marks the attempt with no conflict', async () => {
    const session = await endedWithoutUrl()
    await session.end()
    await session.leg(LINKED)
    const attempt = await stored(session)
    expect({ report: attempt.legs['linux']?.report, conflict: attempt.conflict }).toEqual({ report: LINKED, conflict: false })
  })

  it('keeps the report of another leg that arrived between the end and its fill', async () => {
    const session = await endedWithoutUrl()
    await session.leg(running('windows'))
    await session.leg(LINKED)
    expect((await stored(session)).legs['windows']?.report).toEqual(running('windows'))
  })

  it('still contradicts an address that differs from the one held', async () => {
    const session = await endedWithoutUrl()
    await session.leg(LINKED)
    expect((await session.leg({ ...LINKED, url: `${RUN_PAGES}8127/job/1` })).body).toEqual({
      schema: 1,
      applied: false,
      conflicts: ['leg:linux'],
    })
  })
})
