import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ended, running } from '../__test-utils__/documents'
import { runRunState, TENANT } from '../__test-utils__/run'

describe('a write, as the service records and answers it', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  /**
   * Reads what the audit log holds of one path, oldest first.
   *
   * @param target - The path written.
   * @returns The action, the result and the detail of each record.
   */
  async function recordsOf(target: string): Promise<unknown[]> {
    const { data } = await service.stores.audit.read(TENANT, { limit: 100 })
    return data
      .filter((record) => record.target === target)
      .reverse()
      .map(({ action, detail, actor }) => ({ action, detail, subject: actor?.subject }))
  }

  it('records a write that changed something and one that contradicted, and nothing for one that changed nothing', async () => {
    const session = service.session({ kind: 'main', run: '1' })
    await session.open()
    await session.plan()
    await session.leg(ended('linux'))
    await session.leg(ended('linux'))
    await session.leg(running('linux'))
    await session.leg({ ...ended('linux'), complete: false })
    expect(await recordsOf(service.paths.leg(session.ref, 'linux'))).toEqual([
      { action: 'leg.report', detail: { result: 'applied', conflicts: 0 }, subject: 'ci:42:main' },
      { action: 'leg.report', detail: { result: 'conflict', conflicts: 1 }, subject: 'ci:42:main' },
    ])
  })

  it("records no refusal but a writer's own", async () => {
    await service.session({ kind: 'main', run: '2' }).plan()
    expect(await recordsOf(service.paths.plan({ host: 'ci', run: '2', attempt: 1 }))).toEqual([])
  })

  it('answers a write so that no cache keeps it', async () => {
    expect((await service.session({ kind: 'main', run: '3' }).open()).headers.get('cache-control')).toBe('no-store')
  })

  it('answers a refusal so that no cache keeps it', async () => {
    expect((await service.session({ kind: 'main', run: '4' }).plan()).headers.get('cache-control')).toBe('no-store')
  })

  it("writes the code of a refusal on the request's line", async () => {
    await service.session({ kind: 'main', run: '5' }).plan()
    expect(service.written.some((line) => line.includes('route=writePlan status=409') && line.includes('failure=attempt-unknown'))).toBe(
      true
    )
  })
})
