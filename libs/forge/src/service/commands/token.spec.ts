import type { ForgeStores } from '../runtime'
import type { ForgeSettings } from '../settings'
import type { OwnerTokenOptions } from './token'
import { createHash } from 'node:crypto'
import { readdirSync } from 'node:fs'
import { posix, relative, sep } from 'node:path'
import { after, afterEach } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir, useTempDir } from '@hyperfrontend/testing/fs'
import { OWNED, startOwned } from '../__test-utils__/owner'
import { SETTINGS } from '../__test-utils__/service'
import { memoryStores } from '../__test-utils__/stores'
import { dataLayout, markRestoring, prepareDataDirectory, writeInstanceMark } from '../data-dir'
import { bindInstance, countersCollection } from '../instance'
import { openDefaultStores } from '../open-stores'
import { registryCollections } from '../registry/documents'
import { profileIdOf } from '../registry/profiles'
import { tenantOf } from '../settings'
import { issueOwnerToken } from './token'

const SECOND = { issuer: 'https://one.test', subject: 'owner-2' }
const TWO_OWNERS: ForgeSettings = { ...OWNED, owners: [...OWNED.owners, SECOND] }

// note: The id of the instance the marked directories and the stores handed over both name.
const INSTANCE = 'a'.repeat(32)

// note: The data directories the commands write into, each with the mark of an instance of its settings' tenant.
const MARKED = createTempDir()
after(() => MARKED.remove())
let made = 0

/**
 * Makes a data directory that holds an instance's mark, as one an instance started on does.
 *
 * @param tenant - The tenant the mark names.
 * @returns The directory, as an absolute path.
 */
function markedDirectory(tenant: string): string {
  made += 1
  const directory = MARKED.mkdir(String(made))
  writeInstanceMark(dataLayout(directory), { tenant, instance: INSTANCE })
  return directory
}

// why: a test that fails before its own close leaves a database open, and a spec file's process that still holds one never exits
const opened: ForgeStores[] = []

/**
 * Closes the stores a test opened. A suite registers it before its temporary directory, since a suite's hooks run in the order they were
 * registered: Windows refuses to delete a directory while a file in it is open.
 *
 * @returns Once every store is closed.
 */
async function closeOpened(): Promise<void> {
  for (const stores of opened.splice(0)) await stores.close()
}

/** Memory stores a command is handed, with how often it closed them. */
interface Handed {
  /** The stores, which stay readable after the command closed them. */
  readonly stores: ForgeStores
  /** What the command is given to open them, and what it asked with. */
  readonly options: Pick<OwnerTokenOptions, 'dataDir' | 'settings' | 'scopes' | 'days' | 'name' | 'openStores'>
  /** The directories the command opened stores for, in order. */
  readonly asked: string[]
  /** How often the command closed the stores. */
  closed: number
}

/**
 * Builds memory stores of one instance the command opens through `openStores`, its data directory, and a command's options that are all valid.
 *
 * @param settings - The settings; those with one owner when omitted.
 * @param audit - What an append to the audit answers; the audit's own when omitted.
 * @param instance - The id the stores hold; the directory's own when omitted, none when `null`.
 * @returns The stores, the options, and what the command did with the stores.
 */
function handed(settings: ForgeSettings = OWNED, audit?: () => Promise<never>, instance: string | null = INSTANCE): Handed {
  const memory = memoryStores(() => 1000)
  if (instance !== null) {
    void countersCollection(memory.metadata).put(
      tenantOf(settings),
      'instance',
      { schema: 1, repositories: 0, profiles: 0, instance },
      null
    )
  }
  const inner: ForgeStores = audit === undefined ? memory : { ...memory, audit: { ...memory.audit, append: audit } }
  const seen: Handed = {
    stores: inner,
    asked: [],
    closed: 0,
    options: {
      dataDir: markedDirectory(tenantOf(settings)),
      settings,
      scopes: ['admin'],
      days: 1,
      name: 'recovery',
      openStores: (directory) => {
        seen.asked.push(directory)
        return {
          ...inner,
          close: async () => {
            seen.closed += 1
          },
        }
      },
    },
  }
  return seen
}

/**
 * Reads the record of a token from stores.
 *
 * @param stores - The stores the token was written to.
 * @param token - What the command resolved, whose SHA-256 the record is kept under.
 * @param tenant - The tenant it was written under.
 * @returns The record under the token's SHA-256, or `undefined` for none.
 */
async function recordOf(stores: ForgeStores, token: string, tenant = 'forge') {
  return (await registryCollections(stores.metadata).tokens.get(tenant, createHash('sha256').update(token).digest('hex')))?.value
}

/**
 * Settles a command and answers the message it rejected with.
 *
 * @param command - A command, started.
 * @returns The rejection's message, or `null` when it resolved.
 */
async function refusalOf(command: Promise<unknown>): Promise<string | null> {
  return command.then(
    () => null,
    (error: Error) => error.message
  )
}

describe('issueOwnerToken', () => {
  it('resolves a token of the default prefix and 32 random bytes', async () => {
    expect(await issueOwnerToken(handed().options)).toMatch(/^forge_[A-Za-z0-9_-]{43}$/)
  })

  it('resolves a token of the settings’ prefix', async () => {
    expect(await issueOwnerToken(handed({ ...OWNED, tokenPrefix: 'acme_' }).options)).toMatch(/^acme_[A-Za-z0-9_-]{43}$/)
  })

  it('writes the token of the first owner listed when none is named', async () => {
    const { stores, options } = handed(TWO_OWNERS)
    expect(await recordOf(stores, await issueOwnerToken(options))).toMatchObject({
      profile: profileIdOf('https://one.test', 'owner-1'),
      issuer: 'https://one.test',
      subject: 'owner-1',
      name: 'recovery',
      scopes: ['admin'],
    })
  })

  it('writes the token of the owner it is given', async () => {
    const { stores, options } = handed(TWO_OWNERS)
    expect(await recordOf(stores, await issueOwnerToken({ ...options, owner: SECOND }))).toMatchObject({
      profile: profileIdOf('https://one.test', 'owner-2'),
      subject: 'owner-2',
    })
  })

  it('writes the token under the settings’ tenant', async () => {
    const { stores, options } = handed({ ...OWNED, tenant: 'acme' })
    expect(await recordOf(stores, await issueOwnerToken(options), 'acme')).toMatchObject({ name: 'recovery' })
  })

  it('lists the token under its owner, where the owner finds and revokes it', async () => {
    const { stores, options } = handed()
    const record = await recordOf(stores, await issueOwnerToken(options))
    const owned = await registryCollections(stores.metadata).tokenOwners.list('forge', { limit: 10 })
    expect(owned.data.map((entry) => entry.id)).toEqual([`${profileIdOf('https://one.test', 'owner-1')}/${record?.id}`])
  })

  it('writes the scopes in the order a record lists them, whatever order they were given in', async () => {
    const { stores, options } = handed()
    expect((await recordOf(stores, await issueOwnerToken({ ...options, scopes: ['admin', 'git:write', 'git:read'] })))?.scopes).toEqual([
      'git:read',
      'git:write',
      'admin',
    ])
  })

  it('writes an expiry the days after its making', async () => {
    const { stores, options } = handed({ ...OWNED, limits: { tokenDays: 7 } })
    const record = await recordOf(stores, await issueOwnerToken({ ...options, days: 7 }))
    expect((record?.expiresAt ?? 0) - (record?.createdAt ?? 0)).toBe(7 * 86400000)
  })

  it('audits token.create with via command, no actor and the profile id of the owner', async () => {
    const { stores, options } = handed()
    const record = await recordOf(stores, await issueOwnerToken(options))
    expect((await stores.audit.read('forge')).data.map(({ action, actor, target, detail }) => ({ action, actor, target, detail }))).toEqual(
      [
        {
          action: 'token.create',
          actor: null,
          target: record?.id,
          detail: {
            profile: profileIdOf('https://one.test', 'owner-1'),
            scopes: 'admin',
            'expires-at': record?.expiresAt,
            via: 'command',
          },
        },
      ]
    )
  })

  it('opens the stores of the data directory, as an absolute path', async () => {
    const seen = handed()
    await issueOwnerToken({ ...seen.options, dataDir: relative(process.cwd(), seen.options.dataDir).split(sep).join(posix.sep) })
    expect(seen.asked).toEqual([seen.options.dataDir])
  })

  it('closes the stores once the token is written', async () => {
    const seen = handed()
    await issueOwnerToken(seen.options)
    expect(seen.closed).toBe(1)
  })

  it('issues a token beside as many as limits.tokens allows', async () => {
    const { options } = handed({ ...OWNED, limits: { tokens: 1 } })
    await issueOwnerToken(options)
    expect(await refusalOf(issueOwnerToken(options))).toBeNull()
  })

  it('closes the stores when the write fails', async () => {
    const seen = handed(OWNED, () => Promise.reject(new Error('audit down')))
    await refusalOf(issueOwnerToken(seen.options))
    expect(seen.closed).toBe(1)
  })

  it('rejects with what the write failed with', async () => {
    const seen = handed(OWNED, () => Promise.reject(new Error('audit down')))
    expect(await refusalOf(issueOwnerToken(seen.options))).toBe('audit down')
  })

  it('issues its token whatever the stores report while it runs', async () => {
    const { stores, options } = handed()
    const openStores: OwnerTokenOptions['openStores'] = (_directory, report) => {
      report({ type: 'failure', code: 'store-failed', name: 'Error', method: null, route: null, path: null })
      return stores
    }
    expect(await issueOwnerToken({ ...options, openStores })).toMatch(/^forge_/)
  })
})

describe('issueOwnerToken, refusing', () => {
  it('refuses settings that name no owner', async () => {
    expect(await refusalOf(issueOwnerToken(handed(SETTINGS).options))).toBe('the settings name no owner')
  })

  it('refuses an owner the settings do not list', async () => {
    expect(await refusalOf(issueOwnerToken({ ...handed().options, owner: SECOND }))).toBe('that owner is not in the settings')
  })

  it('refuses an owner whose issuer is another, though the subject is listed', async () => {
    const owner = { issuer: 'https://other.test', subject: 'owner-1' }
    expect(await refusalOf(issueOwnerToken({ ...handed().options, owner }))).toBe('that owner is not in the settings')
  })

  it.each([
    ['none', []],
    ['one twice', ['admin', 'admin']],
    ['one that is no scope', ['git:read', 'everything']],
    ['a text in place of a list', 'admin'],
  ])('refuses scopes that are %s', async (_name, scopes) => {
    expect(await refusalOf(issueOwnerToken({ ...handed().options, scopes: scopes as OwnerTokenOptions['scopes'] }))).toBe(
      'the scopes must be one or more of git:read, git:write and admin, each once'
    )
  })

  it.each([
    ['no day', 0],
    ['a part of a day', 1.5],
    ['a day more than the limit', 367],
    ['a text', '1' as unknown as number],
  ])('refuses %s', async (_name, days) => {
    expect(await refusalOf(issueOwnerToken({ ...handed().options, days }))).toBe('the days must be a whole number from 1 to 366')
  })

  it('refuses days past the limit the settings set', async () => {
    const { options } = handed({ ...OWNED, limits: { tokenDays: 7 } })
    expect(await refusalOf(issueOwnerToken({ ...options, days: 8 }))).toBe('the days must be a whole number from 1 to 7')
  })

  it.each([
    ['empty', ''],
    ['of 65 characters', 'n'.repeat(65)],
    ['with a control character', 'a\u0007b'],
  ])('refuses a name that is %s', async (_name, name) => {
    expect(await refusalOf(issueOwnerToken({ ...handed().options, name }))).toBe(
      'the name must be 1 to 64 characters with no control character'
    )
  })

  it('refuses settings that are not valid, with every problem', async () => {
    const { options } = handed({ ...OWNED, namespaces: [] })
    expect(await refusalOf(issueOwnerToken(options))).toMatch(/^Invalid Forge settings:\n {2}- /)
  })

  it('refuses a data directory that holds no instance', async () => {
    expect(await refusalOf(issueOwnerToken({ ...handed().options, dataDir: MARKED.mkdir('empty') }))).toBe(
      'the data directory holds no instance: name the directory an instance runs on, or one a backup was restored into'
    )
  })

  it('refuses the data directory of an instance of another tenant', async () => {
    expect(await refusalOf(issueOwnerToken({ ...handed().options, dataDir: markedDirectory('acme') }))).toBe(
      'the data directory holds the instance of another tenant, acme'
    )
  })

  it('refuses a data directory a restore has not finished', async () => {
    const { options } = handed()
    markRestoring(dataLayout(options.dataDir))
    expect(await refusalOf(issueOwnerToken(options))).toBe(
      'the data directory holds a restore that has not finished: if none is running, restore the set again, into an empty directory'
    )
  })

  it('refuses stores of another instance than the directory’s', async () => {
    expect(await refusalOf(issueOwnerToken(handed(OWNED, undefined, 'd'.repeat(32)).options))).toBe(
      `this data directory belongs to tenant forge and instance ${INSTANCE}; the stores are tenant forge and instance ${'d'.repeat(32)}`
    )
  })

  it('writes no token into stores of another instance', async () => {
    const { stores, options } = handed(OWNED, undefined, 'd'.repeat(32))
    await refusalOf(issueOwnerToken(options))
    expect((await registryCollections(stores.metadata).tokens.list('forge')).data).toEqual([])
  })

  it('closes the stores of another instance', async () => {
    const seen = handed(OWNED, undefined, 'd'.repeat(32))
    await refusalOf(issueOwnerToken(seen.options))
    expect(seen.closed).toBe(1)
  })

  it('refuses stores that hold no instance', async () => {
    expect(await refusalOf(issueOwnerToken(handed(OWNED, undefined, null).options))).toBe(
      `the stores hold no instance; this data directory belongs to tenant forge and instance ${INSTANCE}`
    )
  })

  it('refuses a data directory without forge.db when it is given no way to open stores', async () => {
    expect(await refusalOf(issueOwnerToken({ ...handed().options, openStores: undefined }))).toBe(
      'the data directory holds no forge.db: an instance that runs on stores of its own is opened with openStores'
    )
  })

  it('makes no forge.db in a data directory without one', async () => {
    const { options } = handed()
    await refusalOf(issueOwnerToken({ ...options, openStores: undefined }))
    expect(readdirSync(options.dataDir)).toEqual(['instance.json'])
  })

  it('opens no stores for a command it refuses', async () => {
    const seen = handed()
    await refusalOf(issueOwnerToken({ ...seen.options, days: 0 }))
    expect(seen.asked).toEqual([])
  })
})

describe('issueOwnerToken, on an instance', () => {
  afterEach(closeOpened)
  const temp = useTempDir()

  /**
   * Opens the SQLite stores of the spec's directory, closed after the test whatever its outcome.
   *
   * @returns The stores.
   */
  function sqlite(): ForgeStores {
    const stores = openDefaultStores(temp.path, () => undefined)
    opened.push(stores)
    return stores
  }

  it('writes into SQLite in the data directory when it is given no way to open stores', async () => {
    await bindInstance(prepareDataDirectory(temp.path), sqlite().metadata, 'forge')
    const token = await issueOwnerToken({ dataDir: temp.path, settings: OWNED, scopes: ['git:read'], days: 1, name: 'recovery' })
    expect(await recordOf(sqlite(), token)).toMatchObject({ name: 'recovery', scopes: ['git:read'] })
  })

  it('issues, beside a running instance on the same database, an admin token its owner API accepts', async () => {
    const { api, forge } = await startOwned({ dataDir: temp.path, stores: sqlite() })
    const token = await issueOwnerToken({ dataDir: temp.path, settings: OWNED, scopes: ['admin'], days: 1, name: 'recovery' })
    const answer = await api('GET', '/status', `Bearer ${token}`)
    await forge.stop()
    expect(answer.status).toBe(200)
  })

  it('issues a token the owner API refuses when it lacks the admin scope', async () => {
    const { api, forge } = await startOwned({ dataDir: temp.path })
    const stores = { ...forge.stores, close: async () => undefined }
    const token = await issueOwnerToken({
      ...handed().options,
      dataDir: temp.path,
      scopes: ['git:read', 'git:write'],
      openStores: () => stores,
    })
    const answer = await api('GET', '/status', `Bearer ${token}`)
    await forge.stop()
    expect(answer.status).toBe(403)
  })

  it('issues a token of an owner who never signed in, which the owner API accepts', async () => {
    const { api, forge } = await startOwned({ dataDir: temp.path, settings: TWO_OWNERS })
    const stores = { ...forge.stores, close: async () => undefined }
    const token = await issueOwnerToken({ ...handed(TWO_OWNERS).options, dataDir: temp.path, owner: SECOND, openStores: () => stores })
    const answer = await api('GET', '/status', `Bearer ${token}`)
    await forge.stop()
    expect(answer.status).toBe(200)
  })
})
