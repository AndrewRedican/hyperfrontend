import type { AuditMemoryOptions } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { auditConformance } from './__test-utils__/conformance-audit'
import { codeOf, memoryAuditHarness } from './__test-utils__/harness'
import { memoryAuditLog } from './audit-memory'

auditConformance({ describe, it, expect }, memoryAuditHarness())
auditConformance({ describe, it, expect }, memoryAuditHarness(true))

/**
 * Lists the lines of the error a factory throws for its options.
 *
 * @param build - Calls the factory.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (build: () => unknown): string[] => {
  try {
    build()
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('memoryAuditLog', () => {
  it('ME-2 forgets the oldest record of a tenant past maxRecords while its ids keep growing', async () => {
    const log = memoryAuditLog({ maxRecords: 3 }, { now: handClock().now })
    for (const target of ['a', 'b', 'c', 'd', 'e']) {
      await log.append('acme', { action: 'push', actor: null, target })
    }
    expect((await log.read('acme')).data.map((record) => `${record.id}:${record.target}`)).toEqual(['5:e', '4:d', '3:c'])
  })

  it('reads no older record past the ones it forgot', async () => {
    const log = memoryAuditLog({ maxRecords: 2 }, { now: handClock().now })
    for (const target of ['a', 'b', 'c']) {
      await log.append('acme', { action: 'push', actor: null, target })
    }
    const page = await log.read('acme', { after: '3' })
    expect({ ids: page.data.map((record) => record.id), after: page.after }).toEqual({ ids: ['2'], after: undefined })
  })

  it('reads upwards from a cursor below the records it still holds', async () => {
    const log = memoryAuditLog({ maxRecords: 2 }, { now: handClock().now })
    for (const target of ['a', 'b', 'c', 'd']) {
      await log.append('acme', { action: 'push', actor: null, target })
    }
    expect((await log.read('acme', { before: '1' })).data.map((record) => record.id)).toEqual(['4', '3'])
  })

  it('ME-3 names each bad option on one line of one TypeError', () => {
    expect(refusedLines(() => memoryAuditLog({ maxRecords: 0, maxTenants: 1000001 }))).toEqual([
      'Invalid memoryAuditLog options:',
      '  - "maxRecords" must be an integer between 1 and 1000000.',
      '  - "maxTenants" must be an integer between 1 and 1000000.',
    ])
  })

  it('refuses an option it does not know by its name', () => {
    expect(refusedLines(() => memoryAuditLog({ maxRecords: 3, maxRecord: 3 } as AuditMemoryOptions))).toEqual([
      'Invalid memoryAuditLog options:',
      '  - "maxRecord" is not an option.',
    ])
  })

  it('accepts each option at the edges of its range', () => {
    expect(
      refusedLines(() => [memoryAuditLog({ maxRecords: 1, maxTenants: 1 }), memoryAuditLog({ maxRecords: 1000000, maxTenants: 1000000 })])
    ).toEqual([])
  })

  it('ME-5 at maxTenants, an append for a tenant without a log is store-full', async () => {
    const log = memoryAuditLog({ maxTenants: 1 }, { now: handClock().now })
    await log.append('acme', { action: 'push', actor: null })
    expect(await codeOf(log.append('globex', { action: 'push', actor: null }))).toBe('store-full')
  })

  it('ME-5 reads as before after an append that was refused for the bound', async () => {
    const log = memoryAuditLog({ maxTenants: 1 }, { now: handClock().now })
    await log.append('acme', { action: 'push', actor: null })
    await codeOf(log.append('globex', { action: 'push', actor: null }))
    expect([(await log.read('acme')).data.length, (await log.read('globex')).data.length]).toEqual([1, 0])
  })

  it('at maxTenants, still appends for a tenant that has a log', async () => {
    const log = memoryAuditLog({ maxTenants: 1 }, { now: handClock().now })
    await log.append('acme', { action: 'push', actor: null })
    expect((await log.append('acme', { action: 'push', actor: null })).id).toBe('2')
  })

  it('takes no place among the tenants for a read', async () => {
    const log = memoryAuditLog({ maxTenants: 1 }, { now: handClock().now })
    await log.read('globex')
    expect(await codeOf(log.append('acme', { action: 'push', actor: null }))).toBe('resolved')
  })

  it('ME-7 with no dependencies, stamps a record between two readings of Date.now', async () => {
    const before = Date.now()
    const { createdAt } = await memoryAuditLog().append('acme', { action: 'push', actor: null })
    expect(createdAt >= before && createdAt <= Date.now()).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(memoryAuditLog())).toBe(true)
  })
})
