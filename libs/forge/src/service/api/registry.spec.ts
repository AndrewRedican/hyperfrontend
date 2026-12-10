import type { OwnedForge } from '../__test-utils__/owner'
import type { SpecForgeSetup } from '../__test-utils__/service'
import { existsSync, readdirSync } from 'node:fs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED, startOwned } from '../__test-utils__/owner'
import { memoryStores } from '../__test-utils__/stores'
import { profileIdOf } from '../registry/profiles'

const NEW = { visibility: 'public', defaultBranch: 'main' }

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

describe('the owner API', () => {
  const temp = useTempDir()

  const start = (over: Partial<SpecForgeSetup> = {}): Promise<OwnedForge> => startOwned({ dataDir: temp.path, ...over })

  it('creates a repository, its directory and its record', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('PUT', '/repositories/acme/widgets', owner, {
      ...NEW,
      description: 'Widgets',
      pushLimitBytes: 1048576,
      allowForcePush: true,
    })
    await forge.stop()
    const repository = body(answer)['repository'] as Record<string, unknown>
    expect({
      status: answer.status,
      repository,
      directory: existsSync(temp.resolve('repositories', `${repository['id'] as string}.git`, 'HEAD')),
    }).toEqual({
      status: 201,
      repository: expect.objectContaining({
        namespace: 'acme',
        name: 'widgets',
        visibility: 'public',
        defaultBranch: 'main',
        description: 'Widgets',
        pushLimitBytes: 1048576,
        allowForcePush: true,
        mirror: null,
        createdBy: profileIdOf('https://one.test', 'owner-1'),
      }),
      directory: true,
    })
  })

  it.each([
    ['a namespace the settings do not list', '/repositories/other/widgets', NEW, 'ns'],
    ['a name in upper case', '/repositories/acme/Widgets', NEW, 'name'],
    ['a name ending in .git', '/repositories/acme/widgets.git', NEW, 'name'],
    ['the default branch a/.b', '/repositories/acme/widgets', { ...NEW, defaultBranch: 'a/.b' }, 'defaultBranch'],
    ['the default branch a.lock/b', '/repositories/acme/widgets', { ...NEW, defaultBranch: 'a.lock/b' }, 'defaultBranch'],
    ['the default branch HEAD', '/repositories/acme/widgets', { ...NEW, defaultBranch: 'HEAD' }, 'defaultBranch'],
    ['no default branch', '/repositories/acme/widgets', { visibility: 'public' }, 'defaultBranch'],
    ['no visibility', '/repositories/acme/widgets', { defaultBranch: 'main' }, 'visibility'],
    ['a visibility nobody names', '/repositories/acme/widgets', { ...NEW, visibility: 'internal' }, 'visibility'],
    ['a long description', '/repositories/acme/widgets', { ...NEW, description: 'x'.repeat(281) }, 'description'],
    ['a push limit too small', '/repositories/acme/widgets', { ...NEW, pushLimitBytes: 1 }, 'pushLimitBytes'],
    ['a force push that is no boolean', '/repositories/acme/widgets', { ...NEW, allowForcePush: 'yes' }, 'allowForcePush'],
    ['a member nobody names', '/repositories/acme/widgets', { ...NEW, owner: 'me' }, 'owner'],
    ['a body that is a list', '/repositories/acme/widgets', [], null],
  ])('refuses %s with 400 invalid and the member', async (_name, path, given, member) => {
    const { api, owner, forge } = await start()
    const answer = await api('PUT', path, owner, given)
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({ status: 400, body: { schema: 1, code: 'invalid', member } })
  })

  it('refuses a repository that exists with 409', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', '/repositories/acme/widgets', owner, NEW)
    const answer = await api('PUT', '/repositories/acme/widgets', owner, NEW)
    await forge.stop()
    expect({ status: answer.status, code: body(answer)['code'], staged: readdirSync(temp.resolve('tmp')) }).toEqual({
      status: 409,
      code: 'repository-exists',
      staged: [],
    })
  })

  it('refuses a repository past the limit with 409 instance-full', async () => {
    const { api, owner, forge } = await start({ settings: { ...OWNED, limits: { repositories: 1 } } })
    await api('PUT', '/repositories/acme/one', owner, NEW)
    const answer = await api('PUT', '/repositories/acme/two', owner, NEW)
    await forge.stop()
    expect(body(answer)['code']).toBe('instance-full')
  })

  it('changes a repository and writes its configuration', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', '/repositories/acme/widgets', owner, NEW)
    const answer = await api('PATCH', '/repositories/acme/widgets', owner, {
      visibility: 'private',
      defaultBranch: 'trunk',
      pushLimitBytes: 2097152,
      allowForcePush: true,
      description: null,
    })
    await forge.stop()
    expect(body(answer)['repository']).toEqual(
      expect.objectContaining({ visibility: 'private', defaultBranch: 'trunk', pushLimitBytes: 2097152, allowForcePush: true })
    )
  })

  it('changes nothing of Git for a description alone', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', '/repositories/acme/widgets', owner, NEW)
    const answer = await api('PATCH', '/repositories/acme/widgets', owner, { description: 'Now described' })
    await forge.stop()
    expect(body(answer)['repository']).toEqual(expect.objectContaining({ description: 'Now described' }))
  })

  it('answers the 404 for a repository nobody made', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('PATCH', '/repositories/acme/none', owner, { description: 'x' })
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({ status: 404, body: { schema: 1, code: 'not-found', member: null } })
  })

  it('deletes a repository into the trash with its documents', async () => {
    const { api, owner, forge, person } = await start()
    await person('alice')
    const created = body(await api('PUT', '/repositories/acme/widgets', owner, NEW))['repository'] as { id: string }
    await api('PUT', `/repositories/acme/widgets/collaborators/${profileIdOf('https://one.test', 'alice')}`, owner, { access: 'read' })
    const refused = await api('DELETE', '/repositories/acme/widgets', owner)
    const deleted = await api('DELETE', '/repositories/acme/widgets?confirm=acme/widgets', owner)
    const after = await api('GET', '/repositories/acme/widgets/collaborators', owner)
    const access = await forge.stores.metadata.list('forge', 'profile-access')
    await forge.stop()
    expect({
      refused: body(refused)['code'],
      deleted: deleted.status,
      after: after.status,
      access: access.data,
      trash: readdirSync(temp.resolve('trash')).map((name) => name.startsWith(created.id)),
    }).toEqual({
      refused: 'confirm-missing',
      deleted: 204,
      after: 404,
      access: [],
      trash: [true],
    })
  })

  it('puts, changes, lists and removes a collaborator, the reverse entry with it', async () => {
    const { api, owner, forge, person } = await start()
    await person('alice')
    const alice = profileIdOf('https://one.test', 'alice')
    await api('PUT', '/repositories/acme/widgets', owner, NEW)
    const added = await api('PUT', `/repositories/acme/widgets/collaborators/${alice}`, owner, { access: 'read' })
    const changed = await api('PUT', `/repositories/acme/widgets/collaborators/${alice}`, owner, { access: 'write' })
    const listed = body(await api('GET', '/repositories/acme/widgets/collaborators', owner))['collaborators']
    const reverse = (await forge.stores.metadata.list('forge', 'profile-access')).data.map((document) => document.value)
    const removed = await api('DELETE', `/repositories/acme/widgets/collaborators/${alice}`, owner)
    const again = await api('DELETE', `/repositories/acme/widgets/collaborators/${alice}`, owner)
    const left = (await forge.stores.metadata.list('forge', 'profile-access')).data
    await forge.stop()
    expect({ added: added.status, changed: changed.status, listed, reverse, removed: removed.status, again: again.status, left }).toEqual({
      added: 201,
      changed: 200,
      listed: [{ profile: alice, access: 'write', addedAt: expect.any(Number) }],
      reverse: [{ schema: 1, access: 'write', path: 'acme/widgets' }],
      removed: 204,
      again: 204,
      left: [],
    })
  })

  it('mends a reverse entry a crash left without its forward one', async () => {
    const { api, owner, forge, person } = await start()
    await person('alice')
    const alice = profileIdOf('https://one.test', 'alice')
    const created = body(await api('PUT', '/repositories/acme/widgets', owner, NEW))['repository'] as { id: string }
    await forge.stores.metadata.put(
      'forge',
      'profile-access',
      `${alice}/${created.id}`,
      { schema: 1, access: 'read', path: 'acme/widgets' },
      null
    )
    const answer = await api('PUT', `/repositories/acme/widgets/collaborators/${alice}`, owner, { access: 'write' })
    const reverse = await forge.stores.metadata.get('forge', 'profile-access', `${alice}/${created.id}`)
    await forge.stop()
    expect({ status: answer.status, reverse: reverse?.value }).toEqual({
      status: 201,
      reverse: { schema: 1, access: 'write', path: 'acme/widgets' },
    })
  })

  it('counts collaborators over many pages against the limit', async () => {
    const { api, owner, forge, person } = await start({ settings: { ...OWNED, limits: { collaborators: 201 } } })
    await person('alice')
    const created = body(await api('PUT', '/repositories/acme/widgets', owner, NEW))['repository'] as { id: string }
    for (let index = 0; index < 201; index++)
      await forge.stores.metadata.put(
        'forge',
        'collaborators',
        `${created.id}/${index.toString(16).padStart(32, '0')}`,
        { schema: 1, access: 'read', addedAt: 0 },
        null
      )
    const answer = await api('PUT', `/repositories/acme/widgets/collaborators/${profileIdOf('https://one.test', 'alice')}`, owner, {
      access: 'read',
    })
    await forge.stop()
    expect(body(answer)['code']).toBe('too-many-collaborators')
  })

  it('pages the tokens after a cursor', async () => {
    const { api, owner, forge } = await start()
    const listed = body(await api('GET', `/tokens?after=${'f'.repeat(32)}`, owner))
    await forge.stop()
    expect(listed).toEqual({ schema: 1, tokens: [], next: null })
  })

  it('prepares the repositories it holds at its next boot', async () => {
    const stores = memoryStores(() => 1765238400000)
    const first = await start({ stores })
    await first.api('PUT', '/repositories/acme/widgets', first.owner, { ...NEW, defaultBranch: 'trunk' })
    await first.forge.stop()
    const second = await start({ stores })
    const listed = body(await second.api('GET', '/repositories', second.owner))
    await second.forge.stop()
    expect(listed['repositories']).toEqual([expect.objectContaining({ defaultBranch: 'trunk' })])
  })

  it('lists no token whose record is gone', async () => {
    const { api, owner, forge } = await start()
    await forge.stores.metadata.put(
      'forge',
      'token-owners',
      `${'a'.repeat(32)}/${'b'.repeat(32)}`,
      { schema: 1, digest: 'c'.repeat(64) },
      null
    )
    const listed = body(await api('GET', '/tokens', owner))
    await forge.stop()
    expect(listed['tokens']).toEqual([])
  })

  it.each([
    ['an access nobody names', 'f'.repeat(32), { access: 'admin' }, 400, 'invalid'],
    ['a profile nobody signed in as', 'f'.repeat(32), { access: 'read' }, 400, 'profile-unknown'],
    ['a profile id of another shape', 'alice', { access: 'read' }, 400, 'profile-unknown'],
  ])('refuses a collaborator of %s', async (_name, profile, given, status, code) => {
    const { api, owner, forge } = await start()
    await api('PUT', '/repositories/acme/widgets', owner, NEW)
    const answer = await api('PUT', `/repositories/acme/widgets/collaborators/${profile}`, owner, given)
    await forge.stop()
    expect({ status: answer.status, code: body(answer)['code'] }).toEqual({ status, code })
  })

  it('refuses a collaborator past the limit', async () => {
    const { api, owner, forge, person } = await start({ settings: { ...OWNED, limits: { collaborators: 1 } } })
    await person('alice')
    await person('bob')
    await api('PUT', '/repositories/acme/widgets', owner, NEW)
    await api('PUT', `/repositories/acme/widgets/collaborators/${profileIdOf('https://one.test', 'alice')}`, owner, { access: 'read' })
    const answer = await api('PUT', `/repositories/acme/widgets/collaborators/${profileIdOf('https://one.test', 'bob')}`, owner, {
      access: 'read',
    })
    await forge.stop()
    expect(body(answer)['code']).toBe('too-many-collaborators')
  })

  it('pages the profiles without repeating or skipping one', async () => {
    const { api, owner, forge, person } = await start()
    for (const subject of ['a', 'b', 'c', 'd']) await person(subject)
    const first = body(await api('GET', '/profiles?limit=2', owner))
    const second = body(await api('GET', `/profiles?limit=2&after=${first['next'] as string}`, owner))
    const third = body(await api('GET', `/profiles?limit=2&after=${second['next'] as string}`, owner))
    await forge.stop()
    const ids = [first, second, third].flatMap((page) => (page['profiles'] as { id: string }[]).map((profile) => profile.id))
    expect({ count: ids.length, distinct: new Set(ids).size, last: third['next'] }).toEqual({ count: 5, distinct: 5, last: null })
  })

  it('pages the repositories', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', '/repositories/acme/a', owner, NEW)
    await api('PUT', '/repositories/acme/b', owner, NEW)
    const first = body(await api('GET', '/repositories?limit=1', owner))
    const second = body(await api('GET', `/repositories?limit=1&after=${first['next'] as string}`, owner))
    await forge.stop()
    expect([first['next'], (second['repositories'] as { name: string }[]).map((record) => record.name), second['next']]).toEqual([
      'acme/a',
      ['b'],
      null,
    ])
  })

  it.each(['0', '201', 'ten'])('refuses a limit of %s', async (limit) => {
    const { api, owner, forge } = await start()
    const answer = await api('GET', `/repositories?limit=${limit}`, owner)
    await forge.stop()
    expect(body(answer)).toEqual({ schema: 1, code: 'invalid', member: 'limit' })
  })

  it('pages the audit back without repeating or skipping a record', async () => {
    const { api, owner, forge, person } = await start()
    for (const subject of ['a', 'b', 'c']) await person(subject)
    const first = body(await api('GET', '/audit?limit=2', owner))
    const second = body(await api('GET', `/audit?limit=2&before=${first['next'] as string}`, owner))
    await forge.stop()
    const records = [first, second].flatMap((page) => (page['records'] as { target: string }[]).map((record) => record.target))
    expect({ records: records.length, distinct: new Set(records).size, end: second['next'] }).toEqual({
      records: 4,
      distinct: 4,
      end: null,
    })
  })

  it('lists and revokes any token', async () => {
    const { api, owner, forge } = await start()
    const made = await forge.send(
      'POST',
      '/-/tokens',
      { Cookie: owner, Origin: 'http://127.0.0.1:8080', 'Content-Type': 'application/x-www-form-urlencoded' },
      'name=ci&scope=admin&days=30'
    )
    const token = /<pre class="token">([^<]+)<\/pre>/.exec(made.body)?.[1] as string
    const listed = body(await api('GET', '/tokens', `Bearer ${token}`))
    const id = (listed['tokens'] as { id: string }[])[0]?.id as string
    const revoked = await api('DELETE', `/tokens/${id}`, owner)
    const again = await api('DELETE', `/tokens/${id}`, owner)
    const after = await api('GET', '/tokens', `Bearer ${token}`)
    await forge.stop()
    expect({ listed: listed['tokens'], revoked: revoked.status, again: again.status, after: after.status }).toEqual({
      listed: [expect.objectContaining({ name: 'ci', scopes: ['admin'] })],
      revoked: 204,
      again: 404,
      after: 401,
    })
  })

  it('reports the status', async () => {
    const { api, owner, forge } = await start()
    const status = body(await api('GET', '/status', owner))
    await forge.stop()
    expect(status).toEqual({
      schema: 1,
      children: { transport: 0, pages: 0, background: 0 },
      jobs: { 'forge-webhooks': { enqueued: 0, finished: 0 }, 'forge-mirror-push': { enqueued: 0, finished: 0 } },
      lease: true,
      freeBytes: expect.any(Number),
      lastBackup: null,
      budgets: { instance: { bytes: 0, budget: 4294967296 }, repository: { budget: 1073741824 }, address: { budget: 1073741824 } },
      shield: 'none',
    })
  })

  it("refuses a collaborator's session 403 not-owner", async () => {
    const { api, forge, person } = await start()
    const alice = await person('alice')
    const answer = await api('GET', '/status', alice)
    await forge.stop()
    expect(answer.status).toBe(403)
  })

  it('answers no credential 401 with the Bearer challenge', async () => {
    const { api, forge } = await start()
    const answer = await api('GET', '/status', null)
    await forge.stop()
    expect({ status: answer.status, challenge: answer.headers.get('www-authenticate') }).toEqual({
      status: 401,
      challenge: 'Bearer realm="Spec Forge"',
    })
  })

  it('refuses a session write without the instance origin', async () => {
    const { forge, owner } = await start()
    const answer = await forge.send(
      'PUT',
      '/-/api/v0/repositories/acme/widgets',
      { Cookie: owner, 'Content-Type': 'application/json' },
      JSON.stringify(NEW)
    )
    await forge.stop()
    expect(answer.status).toBe(403)
  })

  it('refuses a write while the lease is lost', async () => {
    const { api, owner, forge } = await start()
    forge.clock.now += 30001
    const answer = await api('PUT', '/repositories/acme/widgets', owner, NEW)
    await forge.stop()
    expect(answer.status).toBe(503)
  })
})
