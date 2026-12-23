import type { MetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { ORIGIN, startOwned } from '../__test-utils__/owner'
import { memoryStores } from '../__test-utils__/stores'
import { profileIdOf } from '../registry/profiles'

const ALICE = profileIdOf('https://one.test', 'alice')

/**
 * Reads the code of a refusal of the API.
 *
 * @param answer - What the API answered.
 * @param answer.status - Its status.
 * @param answer.body - Its body.
 * @returns The status and the code.
 */
function refused(answer: { readonly status: number; readonly body: string }): { status: number; code: unknown } {
  return { status: answer.status, code: (JSON.parse(answer.body) as Record<string, unknown>)['code'] }
}

describe("the owner API's deletion of a profile", () => {
  const temp = useTempDir()

  it('answers 204 with no-store for a deleted profile', async () => {
    const { forge, owner, api, person } = await startOwned({ dataDir: temp.path })
    await person('alice')
    const answer = await api('DELETE', `/profiles/${ALICE}`, owner)
    await forge.stop()
    expect({ status: answer.status, cache: answer.headers.get('cache-control') }).toEqual({ status: 204, cache: 'no-store' })
  })

  it('refuses an id that is not 32 hexadecimal characters as invalid id', async () => {
    const { forge, owner, api } = await startOwned({ dataDir: temp.path })
    const answer = await api('DELETE', '/profiles/ALICE', owner)
    await forge.stop()
    expect({ status: answer.status, body: JSON.parse(answer.body) }).toEqual({
      status: 400,
      body: { schema: 1, code: 'invalid', member: 'id' },
    })
  })

  it('answers 404 for an unknown profile', async () => {
    const { forge, owner, api } = await startOwned({ dataDir: temp.path })
    const answer = await api('DELETE', `/profiles/${ALICE}`, owner)
    await forge.stop()
    expect(refused(answer)).toEqual({ status: 404, code: 'not-found' })
  })

  it('answers 409 profile-owner for a listed owner', async () => {
    const { forge, owner, api } = await startOwned({ dataDir: temp.path })
    const answer = await api('DELETE', `/profiles/${profileIdOf('https://one.test', 'owner-1')}`, owner)
    await forge.stop()
    expect(refused(answer)).toEqual({ status: 409, code: 'profile-owner' })
  })

  it('answers 409 profile-changed when a sign-in wrote the profile beside it', async () => {
    const stores = memoryStores(() => 1765238400000)
    const real = stores.metadata
    let armed = false
    const metadata: MetadataStore = {
      ...real,
      delete: async (tenant, collection, id, version) => {
        const found = armed && collection === 'profiles' ? await real.get(tenant, collection, id) : null
        if (found !== null) await real.put(tenant, collection, id, found.value, found.version)
        return real.delete(tenant, collection, id, version)
      },
    }
    const { forge, owner, api, person } = await startOwned({ dataDir: temp.path, stores: { ...stores, metadata } })
    await person('alice')
    armed = true
    const answer = await api('DELETE', `/profiles/${ALICE}`, owner)
    await forge.stop()
    expect(refused(answer)).toEqual({ status: 409, code: 'profile-changed' })
  })

  it('refuses a caller who is no owner', async () => {
    const { forge, api, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await api('DELETE', `/profiles/${ALICE}`, alice)
    await forge.stop()
    expect(answer.status).toBe(403)
  })

  it('leaves a signed-out cookie of the deleted person no access', async () => {
    const { forge, owner, api, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    await api('DELETE', `/profiles/${ALICE}`, owner)
    const answer = await forge.send(
      'POST',
      '/-/tokens',
      { Origin: ORIGIN, Cookie: alice, 'Content-Type': 'application/x-www-form-urlencoded' },
      'name=ci&scope=read&days=7'
    )
    await forge.stop()
    expect(answer.status).toBe(401)
  })
})
