import type { RunHeader } from '@hyperfrontend/forge/runs'
import type { Running, Session } from '../__test-utils__/run'
import type { StoredAttempt } from '../state/documents'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ended, MAIN_HEADER, running } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'
import { fillsMerges } from './attempt'

/** The header of a main run whose writer did not know the merge yet. */
const UNMERGED: RunHeader = { ...MAIN_HEADER, merges: null }

/** The change request whose merge made the commit, as a later writer names it. */
const MERGES = { id: '217', title: 'Pack the tarball outside the build', branch: 'pack-outside' }

describe('fillsMerges', () => {
  it('fills a header in with the merge it lacked', () => {
    expect(fillsMerges(UNMERGED, { ...UNMERGED, merges: MERGES })).toBe(true)
  })

  it('never replaces a merge that is held', () => {
    expect(fillsMerges(MAIN_HEADER, { ...MAIN_HEADER, merges: { id: '216', title: null } })).toBe(false)
  })

  it('takes a header without a merge for no fill', () => {
    expect(fillsMerges(UNMERGED, UNMERGED)).toBe(false)
  })
})

describe('a later open that names the merge the first did not', () => {
  let service: Running
  let runs = 700

  /**
   * Opens a main run without its merge.
   *
   * @returns The session that opened it.
   */
  async function opened(): Promise<Session> {
    const session = service.session({ kind: 'main', run: `${(runs += 1)}` })
    await session.open(UNMERGED)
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

  it('answers that it applied', async () => {
    const session = await opened()
    expect((await session.open({ ...UNMERGED, merges: MERGES })).body).toEqual({ schema: 1, applied: true, conflicts: [] })
  })

  it('sets the merge and nothing else of the header', async () => {
    const session = await opened()
    await session.open({ ...UNMERGED, merges: MERGES, title: 'another title', actor: 'someone' })
    expect((await stored(session)).header).toEqual({ ...UNMERGED, merges: MERGES })
  })

  it('changes nothing for a later open without a merge', async () => {
    const session = await opened()
    await session.open({ ...UNMERGED, merges: MERGES })
    expect({ answer: (await session.open(UNMERGED)).body, merges: (await stored(session)).header.merges }).toEqual({
      answer: { schema: 1, applied: false, conflicts: [] },
      merges: MERGES,
    })
  })

  it('changes nothing, and marks no conflict, for a later open that names another merge', async () => {
    const session = await opened()
    await session.open({ ...UNMERGED, merges: MERGES })
    const answer = await session.open({ ...UNMERGED, merges: { id: '216', title: null } })
    expect({ answer: answer.body, merges: (await stored(session)).header.merges }).toEqual({
      answer: { schema: 1, applied: false, conflicts: [] },
      merges: MERGES,
    })
  })

  it('fills nothing in for an open that names another run', async () => {
    const session = await opened()
    const answer = await session.open({ ...UNMERGED, ref: 'refs/heads/other', merges: MERGES })
    expect({ status: answer.status, merges: (await stored(session)).header.merges }).toEqual({ status: 409, merges: null })
  })

  it('keeps the legs reported before it', async () => {
    const session = await opened()
    await session.plan()
    await session.leg(running('linux'))
    await session.open({ ...UNMERGED, merges: MERGES })
    expect((await stored(session)).legs['linux']?.report).toEqual(running('linux'))
  })

  it('fills the merge in after the attempt has ended, and marks no conflict', async () => {
    const session = await opened()
    await session.plan()
    await session.leg(running('linux'))
    await session.leg(ended('linux'))
    await session.end()
    await session.open({ ...UNMERGED, merges: MERGES })
    const attempt = await stored(session)
    expect({ merges: attempt.header.merges, conflict: attempt.conflict }).toEqual({ merges: MERGES, conflict: false })
  })
})
