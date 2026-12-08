import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS, TENANT } from '../__test-utils__/run'
import { createTrust } from '../identity/trust'
import { heldNames } from './held'

describe('heldNames', () => {
  it('lists every status and every coverage of the coverage leg at boot, page after page', async () => {
    const metadata = memoryMetadataStore()
    for (let project = 0; project < 450; project += 1) await metadata.put(TENANT, 'status', `lib-${project}`, {}, null)
    await metadata.put(TENANT, 'coverage', 'linux/lib-7', {}, null)
    await metadata.put(TENANT, 'coverage', 'windows/lib-8', {}, null)
    const held = heldNames(createTrust(SETTINGS))
    await held.load(metadata, [TENANT])
    expect({
      first: held.hasStatus(TENANT, 'lib-0'),
      last: held.hasStatus(TENANT, 'lib-449'),
      covered: held.hasCoverage(TENANT, 'lib-7'),
      otherLeg: held.hasCoverage(TENANT, 'lib-8'),
      absent: held.hasStatus(TENANT, 'lib-450'),
    }).toEqual({ first: true, last: true, covered: true, otherLeg: false, absent: false })
  })

  it('adds the name of every document a watched store writes', async () => {
    const held = heldNames(createTrust(SETTINGS))
    const watched = held.watch(memoryMetadataStore())
    await watched.put(TENANT, 'status', 'lib-a', {}, null)
    await watched.put(TENANT, 'coverage', 'linux/lib-a', {}, null)
    await watched.put(TENANT, 'runs', 'ci/1', {}, null)
    expect([held.hasStatus(TENANT, 'lib-a'), held.hasCoverage(TENANT, 'lib-a'), held.hasStatus(TENANT, 'ci/1')]).toEqual([
      true,
      true,
      false,
    ])
  })

  it('adds no name for a write that lost to another', async () => {
    const held = heldNames(createTrust(SETTINGS))
    const watched = held.watch(memoryMetadataStore())
    await watched.put(TENANT, 'status', 'lib-a', {}, 7)
    expect(held.hasStatus(TENANT, 'lib-a')).toBe(false)
  })

  it('holds no name of a tenant nobody may read', async () => {
    const held = heldNames(createTrust(SETTINGS))
    const watched = held.watch(memoryMetadataStore())
    await watched.put('acme-private', 'status', 'lib-a', {}, null)
    expect(held.hasStatus('acme-private', 'lib-a')).toBe(false)
  })

  it('reads, removes and lists through the store it watches', async () => {
    const watched = heldNames(createTrust(SETTINGS)).watch(memoryMetadataStore())
    const written = await watched.put(TENANT, 'runs', 'ci/1', { a: 1 }, null)
    const read = await watched.get(TENANT, 'runs', 'ci/1')
    const listed = await watched.list(TENANT, 'runs', { prefix: 'ci/' })
    const removed = await watched.delete(TENANT, 'runs', 'ci/1', written?.version ?? 0)
    expect({ read: read?.value, listed: listed.data.length, removed }).toEqual({ read: { a: 1 }, listed: 1, removed: true })
  })
})
