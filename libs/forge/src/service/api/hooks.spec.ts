import type { OwnedForge } from '../__test-utils__/owner'
import type { SpecForgeSetup } from '../__test-utils__/service'
import type { ForgeSettings } from '../settings'
import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED, startOwned } from '../__test-utils__/owner'
import { standInReceiver } from '../__test-utils__/receiver'

const SECRET_VALUE = 'a-hook-secret-of-16+'
const HOOKED: ForgeSettings = {
  ...OWNED,
  outbound: ['https://hooks.acme.example', 'http://127.0.0.1:8081'],
  hookSecrets: [{ name: 'ci', variable: 'FORGE_HOOK_CI' }],
}
const URL = 'https://hooks.acme.example/forge?source=spec'
const NEW = { url: URL, events: ['push', 'tag'], secret: 'ci' }
const HOOKS = '/repositories/acme/widgets/hooks'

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

describe('the hook routes of the owner API', () => {
  const temp = useTempDir()

  /**
   * Starts an instance with one hook secret and one repository, `acme/widgets`, whose deliveries would contact nothing.
   *
   * @param over - What differs.
   * @returns The instance and its owner.
   */
  const start = async (over: Partial<SpecForgeSetup> = {}): Promise<OwnedForge> => {
    const owned = await startOwned({
      dataDir: temp.path,
      settings: HOOKED,
      env: { FORGE_HOOK_CI: SECRET_VALUE },
      options: { fetch: standInReceiver().fetch },
      ...over,
    })
    await owned.api('PUT', '/repositories/acme/widgets', owned.owner, { visibility: 'private', defaultBranch: 'main' })
    return owned
  }

  it('makes a hook and answers it with its id, its secret by name', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('POST', HOOKS, owner, NEW)
    await forge.stop()
    expect({ status: answer.status, cache: answer.headers.get('cache-control'), body: body(answer) }).toEqual({
      status: 201,
      cache: 'no-store',
      body: {
        schema: 1,
        hook: { id: expect.stringMatching(/^[0-9a-f]{32}$/), url: URL, events: ['push', 'tag'], secret: 'ci', createdAt: forge.clock.now },
      },
    })
  })

  it('audits a hook made by its origin and a digest of its URL, under the owner who made it', async () => {
    const { api, owner, forge } = await start()
    const made = body(await api('POST', HOOKS, owner, NEW))['hook'] as { id: string }
    const records = (await forge.stores.audit.read('forge')).data.filter((record) => record.action === 'hook.create')
    await forge.stop()
    expect(records.map((record) => [record.actor?.subject, record.detail])).toEqual([
      [
        'owner-1',
        {
          hook: made.id,
          'url-origin': 'https://hooks.acme.example',
          'url-digest': createHash('sha256').update(URL).digest('hex').slice(0, 16),
        },
      ],
    ])
  })

  it('takes a hook over plain http on a loopback origin the settings list', async () => {
    const { api, owner, forge } = await start()
    const answer = await api('POST', HOOKS, owner, { ...NEW, url: 'http://127.0.0.1:8081/hook', events: ['tag'] })
    await forge.stop()
    expect(answer.status).toBe(201)
  })

  it('lists the hooks of a repository, and of no other', async () => {
    const { api, owner, forge } = await start()
    await api('PUT', '/repositories/acme/gadgets', owner, { visibility: 'private', defaultBranch: 'main' })
    const first = body(await api('POST', HOOKS, owner, NEW))['hook'] as { id: string }
    const second = body(await api('POST', HOOKS, owner, { ...NEW, events: ['tag'] }))['hook'] as { id: string }
    await api('POST', '/repositories/acme/gadgets/hooks', owner, NEW)
    const answer = await api('GET', HOOKS, owner)
    await forge.stop()
    expect({ status: answer.status, hooks: (body(answer)['hooks'] as { id: string }[]).map((hook) => hook.id).sort() }).toEqual({
      status: 200,
      hooks: [first.id, second.id].sort(),
    })
  })

  it('lists each hook as it was made', async () => {
    const { api, owner, forge } = await start()
    const made = body(await api('POST', HOOKS, owner, NEW))['hook']
    const answer = await api('GET', HOOKS, owner)
    await forge.stop()
    expect(body(answer)).toEqual({ schema: 1, hooks: [made] })
  })

  it('never answers the value of a secret', async () => {
    const { api, owner, forge } = await start()
    const made = await api('POST', HOOKS, owner, NEW)
    const listed = await api('GET', HOOKS, owner)
    await forge.stop()
    expect(`${made.body}${listed.body}`).not.toContain(SECRET_VALUE)
  })

  it('removes a hook', async () => {
    const { api, owner, forge } = await start()
    const made = body(await api('POST', HOOKS, owner, NEW))['hook'] as { id: string }
    const removed = await api('DELETE', `${HOOKS}/${made.id}`, owner)
    const listed = await api('GET', HOOKS, owner)
    await forge.stop()
    expect({ status: removed.status, body: removed.body, left: body(listed)['hooks'] }).toEqual({ status: 204, body: '', left: [] })
  })

  it('audits a hook removed, by the URL it had', async () => {
    const { api, owner, forge } = await start()
    const made = body(await api('POST', HOOKS, owner, NEW))['hook'] as { id: string }
    await api('DELETE', `${HOOKS}/${made.id}`, owner)
    const records = (await forge.stores.audit.read('forge')).data.filter((record) => record.action === 'hook.delete')
    await forge.stop()
    expect(records.map((record) => record.detail)).toEqual([
      {
        hook: made.id,
        'url-origin': 'https://hooks.acme.example',
        'url-digest': createHash('sha256').update(URL).digest('hex').slice(0, 16),
      },
    ])
  })

  it.each([
    ['a hook nobody made', 'f'.repeat(32)],
    ['an id of no hook', 'not-a-hook'],
  ])('answers 204 for %s and audits nothing', async (_name, id) => {
    const { api, owner, forge } = await start()
    const removed = await api('DELETE', `${HOOKS}/${id}`, owner)
    const records = (await forge.stores.audit.read('forge')).data.filter((record) => record.action === 'hook.delete')
    await forge.stop()
    expect({ status: removed.status, records }).toEqual({ status: 204, records: [] })
  })

  it.each([
    ['a URL that is no text', { ...NEW, url: 7 }, 'invalid', 'url'],
    ['no URL', { events: ['push'], secret: 'ci' }, 'invalid', 'url'],
    ['a URL that is a path alone', { ...NEW, url: '/forge' }, 'invalid', 'url'],
    ['a URL that carries a user and a password', { ...NEW, url: 'https://user:password@hooks.acme.example/forge' }, 'invalid', 'url'],
    ['a URL past 2,048 characters', { ...NEW, url: `https://hooks.acme.example/${'a'.repeat(2048)}` }, 'invalid', 'url'],
    ['a URL of an origin the settings do not list', { ...NEW, url: 'https://elsewhere.example/forge' }, 'url-not-allowed', 'url'],
    ['a URL of a listed host over plain http', { ...NEW, url: 'http://hooks.acme.example/forge' }, 'url-not-allowed', 'url'],
    ['a URL of an internal address', { ...NEW, url: 'http://169.254.169.254/latest' }, 'url-not-allowed', 'url'],
    ['events that are no list', { ...NEW, events: 'push' }, 'invalid', 'events'],
    ['no event', { ...NEW, events: [] }, 'invalid', 'events'],
    ['an event nobody names', { ...NEW, events: ['push', 'delete'] }, 'invalid', 'events'],
    ['an event named twice', { ...NEW, events: ['push', 'push'] }, 'invalid', 'events'],
    ['an event that is no text', { ...NEW, events: [1] }, 'invalid', 'events'],
    ['a secret the settings do not name', { ...NEW, secret: 'cd' }, 'invalid', 'secret'],
    ['a secret that is no text', { ...NEW, secret: null }, 'invalid', 'secret'],
    ['a member nobody names', { ...NEW, active: true }, 'invalid', 'active'],
    ['a body that is a list', [NEW], 'invalid', null],
  ])('refuses %s with 400 and the member', async (_name, given, code, member) => {
    const { api, owner, forge } = await start()
    const answer = await api('POST', HOOKS, owner, given)
    const kept = await forge.stores.metadata.list('forge', 'hooks')
    await forge.stop()
    expect({ status: answer.status, body: body(answer), kept: kept.data }).toEqual({
      status: 400,
      body: { schema: 1, code, member },
      kept: [],
    })
  })

  it('refuses a hook past the limit with 409 too-many-hooks', async () => {
    const { api, owner, forge } = await start({ settings: { ...HOOKED, limits: { hooks: 2 } } })
    await api('POST', HOOKS, owner, NEW)
    await api('POST', HOOKS, owner, NEW)
    const answer = await api('POST', HOOKS, owner, NEW)
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({
      status: 409,
      body: { schema: 1, code: 'too-many-hooks', member: null },
    })
  })

  it.each([
    ['the list', 'GET', '/repositories/acme/none/hooks', undefined],
    ['a new hook', 'POST', '/repositories/acme/none/hooks', NEW],
    ['a removal', 'DELETE', `/repositories/acme/none/hooks/${'f'.repeat(32)}`, undefined],
  ])('answers the 404 for %s of a repository nobody made', async (_name, method, path, given) => {
    const { api, owner, forge } = await start()
    const answer = await api(method, path, owner, given)
    await forge.stop()
    expect({ status: answer.status, body: body(answer) }).toEqual({ status: 404, body: { schema: 1, code: 'not-found', member: null } })
  })

  it('refuses a person who is no owner with 403', async () => {
    const { api, forge, person } = await start()
    const answer = await api('POST', HOOKS, await person('alice'), NEW)
    await forge.stop()
    expect(answer.status).toBe(403)
  })

  it('refuses a new hook while the instance does not hold its lease', async () => {
    const { api, owner, forge } = await start()
    forge.clock.now += 30001
    const answer = await api('POST', HOOKS, owner, NEW)
    await forge.stop()
    expect(answer.status).toBe(503)
  })

  it('removes the hooks of a repository with it', async () => {
    const { api, owner, forge } = await start()
    await api('POST', HOOKS, owner, NEW)
    await api('DELETE', '/repositories/acme/widgets?confirm=acme/widgets', owner)
    const kept = await forge.stores.metadata.list('forge', 'hooks')
    await forge.stop()
    expect(kept.data).toEqual([])
  })
})
