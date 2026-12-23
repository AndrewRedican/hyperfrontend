import type { MaintenanceBench, MaintenanceBenchSetup } from './__test-utils__/maintenance'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { maintenanceBench } from './__test-utils__/maintenance'

const DAY_MS = 86400000
const IDLE = 'd'.repeat(32)
const KEPT = 'e'.repeat(32)
const FIRST = '1'.repeat(32)
const SECOND = '2'.repeat(32)

/**
 * Writes a token's record and its index entry as `writeToken` writes them, with the expiry a spec names.
 *
 * @param built - The bench.
 * @param profile - Whose token it is.
 * @param id - The token's id, 32 hexadecimal characters; its digest is the id twice.
 * @param expiresAt - When it stops working.
 * @param entry - Whether its index entry is written too.
 * @returns The token's digest.
 */
async function token(built: MaintenanceBench, profile: string, id: string, expiresAt: number, entry = true): Promise<string> {
  const { collections } = built.registry
  const digest = `${id}${id}`
  await collections.tokens.put(
    'forge',
    digest,
    {
      schema: 1,
      id,
      profile,
      issuer: 'https://one.test',
      subject: profile,
      name: `name of ${id.slice(0, 4)}`,
      scopes: ['git:read'],
      createdAt: 0,
      expiresAt,
    },
    null
  )
  if (entry) await collections.tokenOwners.put('forge', `${profile}/${id}`, { schema: 1, digest }, null)
  return digest
}

/**
 * Lists what the stores hold of the tokens.
 *
 * @param built - The bench.
 * @returns The ids of the records and of the index entries.
 */
async function left(built: MaintenanceBench): Promise<{ tokens: string[]; entries: string[] }> {
  const { collections } = built.registry
  return {
    tokens: (await collections.tokens.list('forge', { limit: 200 })).data.map((document) => document.value.id),
    entries: (await collections.tokenOwners.list('forge', { limit: 200 })).data.map((document) => document.id),
  }
}

/**
 * Lists the targets of the audit's `token.prune` records.
 *
 * @param built - The bench.
 * @returns The pruned tokens' ids.
 */
async function pruned(built: MaintenanceBench): Promise<string[]> {
  const page = await built.runtime.stores.audit.read('forge', { limit: 200 })
  return page.data.filter((record) => record.action === 'token.prune').map((record) => record.target)
}

describe("maintenance's pruning of tokens", () => {
  const temp = useTempDir()
  const bench = (setup: Omit<MaintenanceBenchSetup, 'root'> = {}): Promise<MaintenanceBench> =>
    maintenanceBench({ root: temp.path, ...setup })

  it('deletes the expired tokens of a profile it deletes', async () => {
    const built = await bench()
    await built.profile(IDLE, {})
    await token(built, IDLE, FIRST, built.bench.clock.now - DAY_MS)
    await built.turn()
    expect((await left(built)).tokens).toEqual([])
  })

  it('deletes the index entries of the tokens of a profile it deletes', async () => {
    const built = await bench()
    await built.profile(IDLE, {})
    await token(built, IDLE, FIRST, built.bench.clock.now - DAY_MS)
    await built.turn()
    expect((await left(built)).entries).toEqual([])
  })

  it('deletes an index entry of a profile it deletes whose token is already gone', async () => {
    const built = await bench()
    await built.profile(IDLE, {})
    await built.registry.collections.tokenOwners.put('forge', `${IDLE}/${FIRST}`, { schema: 1, digest: 'f'.repeat(64) }, null)
    await built.turn()
    expect((await left(built)).entries).toEqual([])
  })

  it('deletes every expired token of a profile it deletes, past a page of the index', async () => {
    const built = await bench()
    await built.profile(IDLE, {})
    for (let index = 0; index < 201; index++) await token(built, IDLE, `${index}`.padStart(32, '0'), built.bench.clock.now - DAY_MS)
    await built.turn()
    expect(await left(built)).toEqual({ tokens: [], entries: [] })
  })

  it('keeps a token made beside the turn for a profile it deleted, with its index entry', async () => {
    const built: MaintenanceBench = await maintenanceBench({
      root: temp.path,
      liveOf: async (id, real) => {
        const live = await real(id)
        await token(built, id, FIRST, built.bench.clock.now + DAY_MS)
        return live
      },
    })
    await built.profile(IDLE, {})
    await built.turn()
    expect(await left(built)).toEqual({ tokens: [FIRST], entries: [`${IDLE}/${FIRST}`] })
  })

  it('keeps the tokens of a profile it keeps', async () => {
    const built = await bench()
    await built.profile(KEPT, { lastSignInAt: built.bench.clock.now })
    await token(built, KEPT, FIRST, built.bench.clock.now - DAY_MS)
    await built.turn()
    expect(await left(built)).toEqual({ tokens: [FIRST], entries: [`${KEPT}/${FIRST}`] })
  })

  it('deletes a token that expired more than 30 days ago', async () => {
    const built = await bench()
    await token(built, KEPT, FIRST, built.bench.clock.now - 30 * DAY_MS - 1)
    await built.turn()
    expect(await left(built)).toEqual({ tokens: [], entries: [] })
  })

  it('keeps a token that expired exactly 30 days ago', async () => {
    const built = await bench()
    await token(built, KEPT, FIRST, built.bench.clock.now - 30 * DAY_MS)
    await built.turn()
    expect((await left(built)).tokens).toEqual([FIRST])
  })

  it('keeps a live token', async () => {
    const built = await bench()
    await token(built, KEPT, FIRST, built.bench.clock.now + DAY_MS)
    await built.turn()
    expect((await left(built)).tokens).toEqual([FIRST])
  })

  it('deletes the index entry of a token before its record', async () => {
    const built = await bench({ deleting: async (collection, _id, real) => (collection === 'tokens' ? false : real()) })
    await token(built, KEPT, FIRST, built.bench.clock.now - 31 * DAY_MS)
    await built.turn()
    expect(await left(built)).toEqual({ tokens: [FIRST], entries: [] })
  })

  it('deletes at the next turn a record whose entry a cut turn deleted', async () => {
    let cut = true
    const built = await bench({
      deleting: async (collection, _id, real) => {
        if (collection !== 'tokens' || !cut) return real()
        cut = false
        return false
      },
    })
    await token(built, KEPT, FIRST, built.bench.clock.now - 31 * DAY_MS)
    await built.turn()
    await built.turn()
    expect(await left(built)).toEqual({ tokens: [], entries: [] })
  })

  it('deletes a token that has no index entry', async () => {
    const built = await bench()
    await token(built, KEPT, FIRST, built.bench.clock.now - 31 * DAY_MS, false)
    await built.turn()
    expect((await left(built)).tokens).toEqual([])
  })

  it("deletes an owner's token 30 days after it expired", async () => {
    const built = await bench({ owners: [{ issuer: 'https://one.test', subject: KEPT }] })
    await built.profile(KEPT, {})
    await token(built, KEPT, FIRST, built.bench.clock.now - 31 * DAY_MS)
    await built.turn()
    expect((await left(built)).tokens).toEqual([])
  })

  it('walks every page of the tokens', async () => {
    const built = await bench()
    for (let index = 0; index < 201; index++) await token(built, KEPT, `${index}`.padStart(32, '0'), built.bench.clock.now - 31 * DAY_MS)
    await built.turn()
    expect(await left(built)).toEqual({ tokens: [], entries: [] })
  })

  it('goes on after a token another deletion removed beside the turn, and audits it not', async () => {
    const built: MaintenanceBench = await maintenanceBench({
      root: temp.path,
      deleting: async (collection, id, real) => {
        if (collection !== 'tokens' || id !== `${FIRST}${FIRST}`) return real()
        await real()
        return false
      },
    })
    await token(built, KEPT, FIRST, built.bench.clock.now - 31 * DAY_MS)
    await token(built, KEPT, SECOND, built.bench.clock.now - 31 * DAY_MS)
    await built.turn()
    expect({ tokens: (await left(built)).tokens, pruned: await pruned(built) }).toEqual({ tokens: [], pruned: [SECOND] })
  })

  it('deletes no token after it was told to stop', async () => {
    const stop = new AbortController()
    const built = await bench({
      deleting: (collection, _id, real) => {
        if (collection === 'tokens') stop.abort()
        return real()
      },
    })
    await token(built, KEPT, FIRST, built.bench.clock.now - 31 * DAY_MS)
    await token(built, KEPT, SECOND, built.bench.clock.now - 31 * DAY_MS)
    await built.turn(stop.signal)
    expect((await left(built)).tokens).toHaveLength(1)
  })

  it('deletes no token of a profile it deletes after it was told to stop', async () => {
    const stop = new AbortController()
    const built = await bench({
      deleting: (collection, _id, real) => {
        if (collection === 'tokens') stop.abort()
        return real()
      },
    })
    await built.profile(IDLE, {})
    await token(built, IDLE, FIRST, built.bench.clock.now - DAY_MS)
    await token(built, IDLE, SECOND, built.bench.clock.now - DAY_MS)
    await built.turn(stop.signal)
    expect((await left(built)).tokens).toHaveLength(1)
  })

  it('audits a pruned token as token.prune with its id, profile, name, scopes and expiry', async () => {
    const built = await bench()
    const expiresAt = built.bench.clock.now - 31 * DAY_MS
    await token(built, KEPT, FIRST, expiresAt)
    await built.turn()
    const page = await built.runtime.stores.audit.read('forge', { limit: 200 })
    expect(page.data.filter((record) => record.action === 'token.prune')).toEqual([
      expect.objectContaining({
        action: 'token.prune',
        actor: null,
        target: FIRST,
        detail: { profile: KEPT, name: `name of ${FIRST.slice(0, 4)}`, scopes: 'git:read', 'expires-at': expiresAt, via: 'maintenance' },
      }),
    ])
  })

  it("reads the instance's time once per walk", async () => {
    const built = await bench()
    const timed = built.runtime as unknown as { now: () => number }
    const real = timed.now
    let reads = 0
    timed.now = () => {
      reads += 1
      return real()
    }
    await built.turn()
    const none = reads
    for (const id of [FIRST, SECOND, 'c'.repeat(32)]) await token(built, KEPT, id, built.bench.clock.now - 31 * DAY_MS)
    reads = 0
    await built.turn()
    expect(reads).toBe(none)
  })
})

describe("maintenance and a profile's deletion under way", () => {
  const temp = useTempDir()
  const marker = {
    schema: 1,
    issuer: 'https://one.test',
    subject: IDLE,
    firstSignInAt: 0,
    actor: { issuer: 'https://one.test', subject: 'owner-1', tenant: 'forge', kind: 'session', id: 's1', via: null },
    via: 'api',
    counted: false,
    startedAt: 0,
  } as const

  it('keeps an idle profile whose deletion is under way', async () => {
    const built = await maintenanceBench({ root: temp.path })
    await built.profile(IDLE, {})
    await built.registry.collections.profileDeletions.put('forge', IDLE, { ...marker, startedAt: built.bench.clock.now }, null)
    await built.turn()
    expect(await built.registry.collections.profiles.get('forge', IDLE)).not.toBeNull()
  })

  it('finishes in its turn a deletion whose profile went', async () => {
    const built = await maintenanceBench({ root: temp.path })
    await built.registry.collections.profileDeletions.put('forge', IDLE, marker, null)
    await built.turn()
    expect((await built.registry.collections.profileDeletions.list('forge')).data).toEqual([])
  })
})
