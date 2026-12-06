import type { AttemptEnd, AttemptState, LegState } from '@hyperfrontend/forge/runs'
import type { Running, Session } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import { END, ended, endedPhase, endedTask, running } from '../__test-utils__/documents'
import { runRunState } from '../__test-utils__/run'
import { own } from './derive'

/** Three hours and a millisecond: past the silence an attempt is allowed before it reads as abandoned. */
const SILENCE = 10800001

describe('own', () => {
  it.each([
    ['a member the record has', 'linux', 1],
    ['a member every object inherits', 'constructor', undefined],
  ])('reads %s', (_name, member, expected) => {
    expect(own({ linux: 1 }, member)).toBe(expected)
  })
})

describe('what a reader is told of an attempt', () => {
  let service: Running
  let runs = 1000

  /**
   * Opens an attempt of a new change run.
   *
   * @param plan - Whether its plan is written too.
   * @returns The session.
   */
  async function opened(plan = true): Promise<Session> {
    runs += 1
    const session = service.session({ kind: 'change', run: `${runs}` })
    await session.open()
    if (plan) {
      await session.plan()
    }
    return session
  }

  /**
   * Reads an attempt.
   *
   * @param session - The writes of the attempt, whose path it reads.
   * @returns The attempt as a reader sees it.
   */
  async function attempt(session: Session): Promise<AttemptState> {
    return (await service.send('GET', service.paths.attempt(session.ref))).body as AttemptState
  }

  /**
   * Reads the outcome of each leg of an attempt.
   *
   * @param session - The session of the attempt.
   * @returns Each leg's outcome, by name.
   */
  async function legOutcomes(session: Session): Promise<Record<string, LegState['outcome']>> {
    const { legs } = (await service.send('GET', `${service.paths.attempt(session.ref)}/legs`)).body as { legs: LegState[] }
    return fromEntries(legs.map(({ leg, outcome }) => [leg, outcome]))
  }

  /**
   * Runs both legs of an attempt to a complete end with every task a success.
   *
   * @param session - The writes of the attempt.
   * @returns A promise that resolves once both legs ended.
   */
  async function runBoth(session: Session): Promise<void> {
    await session.leg(running('linux'))
    await session.tasks('linux', [endedTask('forge:test'), endedTask('forge:lint'), endedTask('server:test')])
    await session.leg(ended('linux'))
    await session.leg(running('windows'))
    await session.tasks('windows', [endedTask('forge:test')])
    await session.leg(ended('windows'))
  }

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  describe('its status', () => {
    it.each([
      ['opened once the attempt is opened', false, 0, 'opened'],
      ['planned once its plan is written', true, 0, 'planned'],
      ['running once a leg reported', true, 1, 'running'],
    ] as const)('reads %s', async (_name, plan, legs, status) => {
      const session = await opened(plan)
      if (legs > 0) {
        await session.leg(running('linux'))
      }
      expect((await attempt(session)).status).toBe(status)
    })

    it('reads ended once the attempt ended', async () => {
      const session = await opened()
      await session.end()
      expect((await attempt(session)).status).toBe('ended')
    })

    it('reads abandoned after three hours of silence, with an outcome that is no success', async () => {
      const session = await opened()
      service.clock.now += SILENCE
      const read = await attempt(session)
      expect({ status: read.status, outcome: read.outcome }).toEqual({ status: 'abandoned', outcome: 'incomplete' })
    })

    it('reads running again once a write arrives after it was abandoned', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      service.clock.now += SILENCE
      await service.session({ kind: 'change', run: session.ref.run }).tasks('linux', [endedTask('forge:test')])
      expect((await attempt(session)).status).toBe('running')
    })
  })

  describe('its outcome', () => {
    it('is null while the attempt goes on', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      expect((await attempt(session)).outcome).toBeNull()
    })

    it('is a success once every leg of the plan succeeded and the end says so', async () => {
      const session = await opened()
      await runBoth(session)
      await session.end()
      expect((await attempt(session)).outcome).toBe('success')
    })

    it.each([
      ['the end says failure', { ...END, outcome: 'failure' }, 'failure'],
      ['the end says cancelled', { ...END, outcome: 'cancelled' }, 'cancelled'],
    ] as const)('follows the end where %s', async (_name, end, outcome) => {
      const session = await opened()
      await runBoth(session)
      await session.end(end as AttemptEnd)
      expect((await attempt(session)).outcome).toBe(outcome)
    })

    it('is incomplete where a leg of the plan never reported', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      await session.tasks('linux', [endedTask('forge:test'), endedTask('forge:lint'), endedTask('server:test')])
      await session.leg(ended('linux'))
      await session.end()
      expect((await attempt(session)).outcome).toBe('incomplete')
    })

    it('is a failure where the end says so, though a leg of the plan never reported', async () => {
      const session = await opened()
      await session.end({ ...END, outcome: 'failure' })
      expect((await attempt(session)).outcome).toBe('failure')
    })

    it('is a failure where a phase ended as one', async () => {
      const session = await opened()
      await runBoth(session)
      await session.phase(endedPhase('plan', 'failure'))
      await session.end()
      expect((await attempt(session)).outcome).toBe('failure')
    })

    it('is a failure where a phase was contradicted', async () => {
      const session = await opened()
      await runBoth(session)
      await session.phase(endedPhase('plan'))
      await session.phase(endedPhase('plan', 'cancelled'))
      await session.end()
      expect((await attempt(session)).outcome).toBe('failure')
    })

    it("is a failure, marked as the attempt's own conflict, where the end was contradicted", async () => {
      const session = await opened()
      await runBoth(session)
      await session.end()
      await session.end({ ...END, outcome: 'failure' })
      const read = await attempt(session)
      expect({ outcome: read.outcome, conflict: read.conflict }).toEqual({ outcome: 'failure', conflict: true })
    })

    it('is cancelled where a task of an abandoned attempt was cancelled', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      await session.tasks('linux', [endedTask('forge:test', 'cancelled')])
      service.clock.now += SILENCE
      expect((await attempt(session)).outcome).toBe('cancelled')
    })

    it('is a failure where a task of an abandoned attempt failed', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      await session.tasks('linux', [endedTask('forge:test', 'failure')])
      service.clock.now += SILENCE
      expect((await attempt(session)).outcome).toBe('failure')
    })
  })

  describe('the outcome of a leg', () => {
    it('is null while the leg runs in an attempt that goes on', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      expect(await legOutcomes(session)).toEqual({ linux: null })
    })

    it.each([
      ["the host's word where the leg never ended", { linux: 'cancelled' }, 'cancelled'],
      ['a failure where the host says so', { linux: 'failure' }, 'failure'],
      ['incomplete where the host says success', { linux: 'success' }, 'incomplete'],
      ['incomplete where the host says nothing', null, 'incomplete'],
    ] as const)('is %s', async (_name, legs, outcome) => {
      const session = await opened()
      await session.leg(running('linux'))
      await session.end({ schema: 1, outcome: 'failure', legs })
      expect(await legOutcomes(session)).toEqual({ linux: outcome })
    })

    it('is incomplete where a task of the leg in the plan has no end', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      await session.tasks('linux', [endedTask('forge:test'), endedTask('forge:lint')])
      await session.leg(ended('linux'))
      expect(await legOutcomes(session)).toEqual({ linux: 'incomplete' })
    })

    it('is a failure where a task of the leg was contradicted, and the task reads as a failure with no origin', async () => {
      const session = await opened()
      await session.leg(running('linux'))
      await session.tasks('linux', [endedTask('forge:test')])
      await session.tasks('linux', [endedTask('forge:test', 'cancelled')])
      const read = await attempt(session)
      expect({ leg: read.legs[0]?.outcome, task: read.tasks['linux']?.[0] }).toEqual({
        leg: null,
        task: { ...endedTask('forge:test'), outcome: 'failure', inherited: null, conflict: true },
      })
    })

    it('is a failure where the leg was contradicted', async () => {
      const session = await opened()
      await session.leg(ended('linux'))
      await session.leg({ ...ended('linux'), complete: false })
      expect(await legOutcomes(session)).toEqual({ linux: 'failure' })
    })

    it("reads the host's word of the attempt that ran a carried leg", async () => {
      const first = await opened()
      await first.leg(running('windows'))
      await first.end({ schema: 1, outcome: 'cancelled', legs: { windows: 'cancelled' } })
      const second = service.session({ kind: 'change', run: first.ref.run, attempt: 2 })
      await second.open()
      await second.plan()
      expect(await legOutcomes(second)).toEqual({ windows: 'cancelled' })
    })

    it('stays null for a carried leg while both attempts go on', async () => {
      const first = await opened()
      await first.leg(running('windows'))
      const second = service.session({ kind: 'change', run: first.ref.run, attempt: 2 })
      await second.open()
      await second.plan()
      expect(await legOutcomes(second)).toEqual({ windows: null })
    })
  })

  describe('a phase', () => {
    it('reads as a failure once it was contradicted', async () => {
      const session = await opened()
      await session.phase(endedPhase('plan'))
      await session.phase(endedPhase('plan', 'cancelled'))
      expect((await attempt(session)).phases).toEqual([{ ...endedPhase('plan'), outcome: 'failure' }])
    })
  })
})
