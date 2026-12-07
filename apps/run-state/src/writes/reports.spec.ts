import type { Answer, Running, Session } from '../__test-utils__/run'
import type { StoredAttempt } from '../state/documents'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { END, ended, endedPhase, NOW, running, runningPhase } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

/**
 * Keeps what a spec compares of an answer.
 *
 * @param answer - What the service answered.
 * @returns Its status and its body.
 */
function seen(answer: Answer): Pick<Answer, 'status' | 'body'> {
  return { status: answer.status, body: answer.body }
}

/**
 * Keeps what a spec compares of a write that was taken.
 *
 * @param answer - What the service answered.
 * @returns Whether it changed anything, and what it contradicted.
 */
function taken(answer: Answer): unknown {
  const { applied, conflicts } = answer.body as { applied: boolean; conflicts: string[] }
  return { status: answer.status, applied, conflicts }
}

/**
 * Builds a refusal as the service answers it.
 *
 * @param status - The HTTP status of the answer.
 * @param code - Why the write was refused.
 * @param member - The member that failed, or null.
 * @returns The status and the body.
 */
function refusal(status: number, code: string, member: string | null = null): unknown {
  return { status, body: { schema: 1, code, member } }
}

describe('the reports of an attempt', () => {
  let service: Running
  let runs = 400

  /**
   * Opens an attempt of a main run that has its plan.
   *
   * @returns The session that wrote it.
   */
  async function planned(): Promise<Session> {
    runs += 1
    const session = service.session({ kind: 'main', run: `${runs}` })
    await session.open()
    await session.plan()
    return session
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  describe('of a leg (W3)', () => {
    it('answers 409 attempt-unknown before the attempt is opened', async () => {
      expect(seen(await service.session({ kind: 'main', run: '399' }).leg(running('linux')))).toEqual(refusal(409, 'attempt-unknown'))
    })

    it('answers 409 plan-unknown before the plan is written', async () => {
      const session = service.session({ kind: 'main', run: '398' })
      await session.open()
      expect(seen(await session.leg(running('linux')))).toEqual(refusal(409, 'plan-unknown'))
    })

    it('refuses a leg the plan does not have', async () => {
      expect(seen(await (await planned()).leg(running('macos')))).toEqual(refusal(422, 'invalid', 'leg'))
    })

    it('refuses a report that names another leg than its path', async () => {
      const session = await planned()
      const answer = await service.send('PUT', service.paths.leg(session.ref, 'windows'), session.token, running('linux'))
      expect(seen(answer)).toEqual(refusal(422, 'invalid', 'leg'))
    })

    it('refuses a report that fails its check', async () => {
      expect(seen(await (await planned()).leg({ ...running('linux'), node: 'node 24' }))).toEqual(refusal(422, 'invalid', 'node'))
    })

    it('creates the leg from its start', async () => {
      expect(taken(await (await planned()).leg(running('linux')))).toEqual({ status: 200, applied: true, conflicts: [] })
    })

    it('changes nothing when the start is sent again', async () => {
      const session = await planned()
      await session.leg(running('linux'))
      expect(taken(await session.leg(running('linux')))).toEqual({ status: 200, applied: false, conflicts: [] })
    })

    it('ends a leg that started', async () => {
      const session = await planned()
      await session.leg(running('linux'))
      expect(taken(await session.leg(ended('linux')))).toEqual({ status: 200, applied: true, conflicts: [] })
    })

    it('ends a leg whose start never arrived', async () => {
      expect(taken(await (await planned()).leg(ended('linux')))).toEqual({ status: 200, applied: true, conflicts: [] })
    })

    it('changes nothing when the same end is sent again', async () => {
      const session = await planned()
      await session.leg(ended('linux'))
      expect(taken(await session.leg(ended('linux')))).toEqual({ status: 200, applied: false, conflicts: [] })
    })

    it('changes nothing when a start arrives after the end', async () => {
      const session = await planned()
      await session.leg(ended('linux'))
      expect(taken(await session.leg(running('linux')))).toEqual({ status: 200, applied: false, conflicts: [] })
    })

    it('names the leg an end that differs contradicts', async () => {
      const session = await planned()
      await session.leg(ended('linux'))
      expect(taken(await session.leg({ ...ended('linux'), complete: false }))).toEqual({
        status: 200,
        applied: false,
        conflicts: ['leg:linux'],
      })
    })

    it('keeps the first end and the first contradiction of it', async () => {
      const session = await planned()
      await session.leg(ended('linux'))
      await session.leg({ ...ended('linux'), complete: false })
      await session.leg({ ...ended('linux'), endedAt: NOW + 5 })
      const stored = (await service.stores.metadata.get(TENANT, 'attempts', `ci/${session.ref.run}/1`))?.value as unknown as StoredAttempt
      expect(stored.legs['linux']).toEqual({
        report: ended('linux'),
        tally: { ended: 0, failure: false, cancelled: false, conflict: false },
        conflict: true,
        contradiction: { write: 'leg', report: { ...ended('linux'), complete: false } },
      })
    })

    it('marks the attempt when a leg starts after the attempt ended', async () => {
      const session = await planned()
      await session.end()
      expect(taken(await session.leg(running('linux')))).toEqual({ status: 200, applied: false, conflicts: ['attempt'] })
    })
  })

  describe('of a phase (W5)', () => {
    it('answers 409 attempt-unknown before the attempt is opened', async () => {
      expect(seen(await service.session({ kind: 'main', run: '397' }).phase(runningPhase('plan')))).toEqual(refusal(409, 'attempt-unknown'))
    })

    it('takes a phase before the plan is written', async () => {
      const session = service.session({ kind: 'main', run: '396' })
      await session.open()
      expect(taken(await session.phase(runningPhase('plan')))).toEqual({ status: 200, applied: true, conflicts: [] })
    })

    it('refuses a phase the repository does not list', async () => {
      expect(seen(await (await planned()).phase(runningPhase('deploy')))).toEqual(refusal(422, 'invalid', 'phase'))
    })

    it('refuses a report that names another phase than its path', async () => {
      const session = await planned()
      const answer = await service.send('PUT', service.paths.phase(session.ref, 'release'), session.token, runningPhase('plan'))
      expect(seen(answer)).toEqual(refusal(422, 'invalid', 'phase'))
    })

    it('changes nothing when the start is sent again', async () => {
      const session = await planned()
      await session.phase(runningPhase('plan'))
      expect(taken(await session.phase(runningPhase('plan')))).toEqual({ status: 200, applied: false, conflicts: [] })
    })

    it('ends a phase', async () => {
      const session = await planned()
      await session.phase(runningPhase('plan'))
      expect(taken(await session.phase(endedPhase('plan')))).toEqual({ status: 200, applied: true, conflicts: [] })
    })

    it('changes nothing when the same end is sent again', async () => {
      const session = await planned()
      await session.phase(endedPhase('plan'))
      expect(taken(await session.phase(endedPhase('plan')))).toEqual({ status: 200, applied: false, conflicts: [] })
    })

    it('names the phase an end that differs contradicts', async () => {
      const session = await planned()
      await session.phase(endedPhase('plan'))
      expect(taken(await session.phase(endedPhase('plan', 'failure')))).toEqual({ status: 200, applied: false, conflicts: ['phase:plan'] })
    })

    it('marks the attempt when a phase arrives after the attempt ended', async () => {
      const session = await planned()
      await session.end()
      expect(taken(await session.phase(endedPhase('release')))).toEqual({ status: 200, applied: false, conflicts: ['attempt'] })
    })
  })

  describe('of the end (W6)', () => {
    it('answers 409 attempt-unknown before the attempt is opened', async () => {
      expect(seen(await service.session({ kind: 'main', run: '395' }).end())).toEqual(refusal(409, 'attempt-unknown'))
    })

    it('ends the attempt', async () => {
      expect(taken(await (await planned()).end())).toEqual({ status: 200, applied: true, conflicts: [] })
    })

    it('changes nothing when the same end is sent again', async () => {
      const session = await planned()
      await session.end()
      expect(taken(await session.end())).toEqual({ status: 200, applied: false, conflicts: [] })
    })

    it('marks the attempt when another end arrives', async () => {
      const session = await planned()
      await session.end()
      expect(taken(await session.end({ ...END, outcome: 'failure' }))).toEqual({ status: 200, applied: false, conflicts: ['attempt'] })
    })

    it("takes an end without the host's word for each leg", async () => {
      const session = await planned()
      await session.end({ schema: 1, outcome: 'cancelled', legs: null })
      expect(((await service.send('GET', service.paths.attempt(session.ref))).body as { end: unknown }).end).toEqual({
        schema: 1,
        outcome: 'cancelled',
        legs: null,
      })
    })

    it('refuses an end that fails its check', async () => {
      expect(seen(await (await planned()).end({ ...END, outcome: 'passed' as 'success' }))).toEqual(refusal(422, 'invalid', 'outcome'))
    })
  })
})
