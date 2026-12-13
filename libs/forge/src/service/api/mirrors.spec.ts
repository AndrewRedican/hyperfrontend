import type { OwnedForge } from '../__test-utils__/owner'
import type { MirrorStateDocument } from '../mirror/state'
import type { MirrorState, RegistryCollections } from '../registry/documents'
import type { ForgeSettings } from '../settings'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED, startOwned } from '../__test-utils__/owner'
import { EMPTY_MIRROR_STATE } from '../mirror/state'
import { registryCollections } from '../registry/documents'

const SECRET_VALUE = 'a-mirror-secret-of-16+'
const ORIGIN = 'https://git.acme.example'
const MIRRORED: ForgeSettings = {
  ...OWNED,
  outbound: [ORIGIN, 'https://elsewhere.example', 'http://127.0.0.1:8081'],
  credentials: [{ name: 'remote', variable: 'FORGE_CREDENTIAL_REMOTE', origin: ORIGIN, username: 'mirror-user' }],
}
const URL = `${ORIGIN}/acme/widgets.git`
const PULL = { direction: 'pull', url: URL, credential: null }
const PUSH = { direction: 'push', url: URL, credential: 'remote' }
const MIRROR = '/repositories/acme/widgets/mirror'
const QUEUE = 'forge-mirror-push'
const RAN: MirrorStateDocument = {
  ...EMPTY_MIRROR_STATE,
  lastMirrored: { 'refs/heads/main': '1'.repeat(40) },
  lastAttemptAt: 1,
  lastSuccessAt: 1,
}

/**
 * Writes a state as the API answers it: every member but its schema.
 *
 * @param state - A stored state.
 * @returns The members the API answers.
 */
function answered(state: MirrorStateDocument): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state).filter(([member]) => member !== 'schema'))
}

const UNRUN = answered(EMPTY_MIRROR_STATE)

/**
 * Parses an answer's JSON body.
 *
 * @param answer - An answer of the API.
 * @param answer.body - Its body.
 * @returns The body, parsed.
 */
function body(answer: { readonly body: string }): Record<string, unknown> {
  return JSON.parse(answer.body) as Record<string, unknown>
}

describe('the mirror routes of the owner API', () => {
  const temp = useTempDir()

  /**
   * Starts an instance with one credential and one repository, `acme/widgets`, whose outbound work is off: a mirror set here contacts
   * nothing, and the run it asks for stays in its queue.
   *
   * @returns The instance, its owner and the registry's collections.
   */
  const start = async (): Promise<OwnedForge & { readonly collections: RegistryCollections; readonly id: string }> => {
    const owned = await startOwned({
      dataDir: temp.path,
      settings: MIRRORED,
      env: { FORGE_OUTBOUND: 'off', FORGE_CREDENTIAL_REMOTE: SECRET_VALUE },
    })
    await owned.api('PUT', '/repositories/acme/widgets', owned.owner, { visibility: 'private', defaultBranch: 'main' })
    const collections = registryCollections(owned.forge.stores.metadata)
    return { ...owned, collections, id: (await collections.repositories.get('forge', 'acme/widgets'))?.value.id as string }
  }

  it('answers no mirror and no state for a repository that has none', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('GET', MIRROR, owner)
    await forge.stop()
    expect({ status: answer.status, cache: answer.headers.get('cache-control'), body: body(answer) }).toEqual({
      status: 200,
      cache: 'no-store',
      body: { schema: 1, mirror: null, state: null },
    })
  })

  it('sets a mirror and answers it with the state of one that has not run', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('PUT', MIRROR, owner, PULL)
    await forge.stop()
    expect({ status: answer.status, cache: answer.headers.get('cache-control'), body: body(answer) }).toEqual({
      status: 200,
      cache: 'no-store',
      body: { schema: 1, mirror: PULL, state: UNRUN },
    })
  })

  it('answers a mirror as it was set, its credential by name', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    const answer = await api('GET', MIRROR, owner)
    await forge.stop()
    expect(body(answer)).toEqual({ schema: 1, mirror: PUSH, state: UNRUN })
  })

  it('never answers the value of a credential', async () => {
    const { api, owner, forge } = await start()
    const set = await api('PUT', MIRROR, owner, PUSH)
    const read = await api('GET', MIRROR, owner)
    await forge.stop()
    expect(`${set.body}${read.body}`).not.toContain(SECRET_VALUE)
  })

  it('takes a mirror over plain http on a loopback origin the settings list', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('PUT', MIRROR, owner, { ...PULL, url: 'http://127.0.0.1:8081/widgets.git' })
    await forge.stop()
    expect(answer.status).toBe(200)
  })

  it('answers the state a mirror left, whole', async () => {
    const { api, owner, forge, collections, id } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    const stored = await collections.mirrorState.get('forge', id)
    await collections.mirrorState.put('forge', id, RAN as MirrorState, stored?.version ?? null)
    const answer = await api('GET', MIRROR, owner)
    await forge.stop()
    expect(body(answer)['state']).toEqual(answered(RAN))
  })

  it('asks for a reconciliation as soon as a push mirror is set, under the policy of a mirror job', async () => {
    const { api, owner, forge, id } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    const jobs = await forge.stores.jobs.lease(QUEUE, { leaseMs: 1000, limit: 10 })
    await forge.stop()
    expect(jobs.map((job) => [job.payload, job.maxAttempts])).toEqual([[{ repository: id, path: 'acme/widgets' }, 10]])
  })

  it('asks for one reconciliation when a push mirror is set twice before it ran', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    await api('PUT', MIRROR, owner, PUSH)
    const jobs = await forge.stores.jobs.lease(QUEUE, { leaseMs: 1000, limit: 10 })
    await forge.stop()
    expect(jobs.length).toBe(1)
  })

  it('asks for no run when a pull mirror is set', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', MIRROR, owner, PULL)
    const jobs = await forge.stores.jobs.lease(QUEUE, { leaseMs: 1000, limit: 10 })
    await forge.stop()
    expect(jobs).toEqual([])
  })

  it('audits a mirror set by its direction, the origin and a digest of its URL, under the owner who set it', async () => {
    const { api, owner, forge, id } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    const records = (await forge.stores.audit.read('forge')).data.filter((record) => record.action === 'mirror.put')
    await forge.stop()
    expect(records.map((record) => [record.actor?.subject, record.target, record.detail])).toEqual([
      [
        'owner-1',
        id,
        { direction: 'push', 'url-origin': ORIGIN, 'url-digest': createHash('sha256').update(URL).digest('hex').slice(0, 16) },
      ],
    ])
  })

  it('starts the state over when the mirror is pointed at another remote', async () => {
    const { api, owner, forge, collections, id } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    await collections.mirrorState.put('forge', id, RAN as MirrorState, (await collections.mirrorState.get('forge', id))?.version ?? null)
    const answer = await api('PUT', MIRROR, owner, { ...PUSH, url: `${ORIGIN}/acme/elsewhere.git` })
    await forge.stop()
    expect(body(answer)['state']).toEqual(UNRUN)
  })

  it('starts the state over when the mirror is turned the other way', async () => {
    const { api, owner, forge, collections, id } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    await collections.mirrorState.put('forge', id, RAN as MirrorState, (await collections.mirrorState.get('forge', id))?.version ?? null)
    const answer = await api('PUT', MIRROR, owner, { ...PUSH, direction: 'pull' })
    await forge.stop()
    expect(body(answer)['state']).toEqual(UNRUN)
  })

  it('keeps the state when only the credential of the mirror changes', async () => {
    const { api, owner, forge, collections, id } = await start()
    await api('PUT', MIRROR, owner, PUSH)
    await collections.mirrorState.put('forge', id, RAN as MirrorState, (await collections.mirrorState.get('forge', id))?.version ?? null)
    const answer = await api('PUT', MIRROR, owner, { ...PUSH, credential: null })
    await forge.stop()
    expect(body(answer)['state']).toEqual(answered(RAN))
  })

  it('removes a mirror and its state', async () => {
    const { api, owner, forge, collections, id } = await start()
    await api('PUT', MIRROR, owner, PULL)
    const removed = await api('DELETE', MIRROR, owner)
    const read = await api('GET', MIRROR, owner)
    const state = await collections.mirrorState.get('forge', id)
    await forge.stop()
    expect({ status: removed.status, body: removed.body, cache: removed.headers.get('cache-control'), read: body(read), state }).toEqual({
      status: 204,
      body: '',
      cache: 'no-store',
      read: { schema: 1, mirror: null, state: null },
      state: null,
    })
  })

  it('audits a mirror removed, by the direction and the URL it had', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', MIRROR, owner, PULL)
    await api('DELETE', MIRROR, owner)
    const records = (await forge.stores.audit.read('forge')).data.filter((record) => record.action === 'mirror.delete')
    await forge.stop()
    expect(records.map((record) => [record.actor?.subject, record.detail])).toEqual([
      ['owner-1', { direction: 'pull', 'url-origin': ORIGIN, 'url-digest': createHash('sha256').update(URL).digest('hex').slice(0, 16) }],
    ])
  })

  it('answers 204 for the removal of a mirror nobody set, and audits nothing', async () => {
    const { api, owner, forge } = await start()
    const removed = await api('DELETE', MIRROR, owner)
    const records = (await forge.stores.audit.read('forge')).data.filter((record) => record.action === 'mirror.delete')
    await forge.stop()
    expect({ status: removed.status, records }).toEqual({ status: 204, records: [] })
  })

  it.each([
    ['a direction nobody names', { ...PULL, direction: 'both' }, 'invalid', 'direction'],
    ['no direction', { url: URL, credential: null }, 'invalid', 'direction'],
    ['a URL that is no text', { ...PULL, url: 7 }, 'invalid', 'url'],
    ['no URL', { direction: 'pull', credential: null }, 'invalid', 'url'],
    ['an SSH address', { ...PULL, url: 'git@git.acme.example:acme/widgets.git' }, 'invalid', 'url'],
    ['a URL Git would read as an SSH address', { ...PULL, url: 'https:git.acme.example/acme/widgets.git' }, 'invalid', 'url'],
    [
      'a URL that carries a user and a password',
      { ...PULL, url: 'https://user:password@git.acme.example/acme/widgets.git' },
      'invalid',
      'url',
    ],
    ['a URL past 2,048 characters', { ...PULL, url: `${ORIGIN}/${'a'.repeat(2048)}` }, 'invalid', 'url'],
    ['what Git would read as an option', { ...PULL, url: '--upload-pack=touch /tmp/owned' }, 'invalid', 'url'],
    [
      'a URL of an origin the settings do not list',
      { ...PULL, url: 'https://unlisted.example/acme/widgets.git' },
      'url-not-allowed',
      'url',
    ],
    ['a URL of a listed host over plain http', { ...PULL, url: 'http://git.acme.example/acme/widgets.git' }, 'url-not-allowed', 'url'],
    ['a path on the machine', { ...PULL, url: 'file:///srv/git/widgets.git' }, 'url-not-allowed', 'url'],
    ['a transport that runs a command', { ...PULL, url: 'ext::sh -c id' }, 'url-not-allowed', 'url'],
    ['a credential the settings do not name', { ...PULL, credential: 'other' }, 'invalid', 'credential'],
    ['a credential that is no text', { ...PULL, credential: 7 }, 'invalid', 'credential'],
    ['no credential member', { direction: 'pull', url: URL }, 'invalid', 'credential'],
    ['a credential of another origin', { ...PUSH, url: 'https://elsewhere.example/acme/widgets.git' }, 'credential-origin', 'credential'],
    ['a member nobody names', { ...PULL, active: true }, 'invalid', 'active'],
    ['a body that is a list', [PULL], 'invalid', null],
  ])('refuses %s with 400 and the member', async (_name, given, code, member) => {
    const { api, owner, forge, collections } = await start()
    const answer = await api('PUT', MIRROR, owner, given)
    const kept = (await collections.repositories.get('forge', 'acme/widgets'))?.value.mirror
    await forge.stop()
    expect({ status: answer.status, body: body(answer), kept }).toEqual({ status: 400, body: { schema: 1, code, member }, kept: null })
  })

  it.each([
    ['the mirror', 'GET', undefined],
    ['a mirror set', 'PUT', PULL],
    ['a removal', 'DELETE', undefined],
  ])('answers the 404 for %s of a repository nobody made', async (_name, method, given) => {
    const { api, owner, forge } = await start()
    const answer = await api(method, '/repositories/acme/none/mirror', owner, given)
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({ status: 404, body: { schema: 1, code: 'not-found', member: null } })
  })

  it('refuses a person who is no owner with 403', async () => {
    const { api, forge, person } = await start()
    const answer = await api('PUT', MIRROR, await person('alice'), PULL)
    await forge.stop()
    expect(answer.status).toBe(403)
  })

  it('refuses a mirror set while the instance does not hold its lease', async () => {
    const { api, owner, forge } = await start()
    forge.clock.now += 30001
    const answer = await api('PUT', MIRROR, owner, PULL)
    await forge.stop()
    expect(answer.status).toBe(503)
  })

  it('removes the state of a mirror with its repository', async () => {
    const { api, owner, forge, collections, id } = await start()
    await api('PUT', MIRROR, owner, PULL)
    await api('DELETE', '/repositories/acme/widgets?confirm=acme/widgets', owner)
    const state = await collections.mirrorState.get('forge', id)
    await forge.stop()
    expect(state).toBe(null)
  })
})
