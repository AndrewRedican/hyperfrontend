import type {
  ArtifactHostSettings,
  GrantSettings,
  IssuerSettings,
  KeySettings,
  NameSettings,
  RepositorySettings,
  TenantSettings,
} from './settings'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describe, expect, it } from '@hyperfrontend/testing'
import ciConfig from '../service.ci.config'
import config from '../service.config'
import { SETTINGS, TENANT } from './__test-utils__/run'
import { settingsProblems } from './settings-problems'

/** The issuer of the specs' settings. */
const ISSUER = SETTINGS.issuers[0] as IssuerSettings

/** Its repository of the specs' tenant. */
const REPOSITORY = ISSUER.repositories[0] as RepositorySettings

/** A grant no name lists, which a case may change without breaking a reference. */
const SPARE_GRANT: GrantSettings = { name: 'spare', role: 'releases:publish', claims: { ref: 'refs/heads/spare' } }

/** An issuer no name lists. */
const SPARE_ISSUER: IssuerSettings = {
  host: 'spare',
  issuer: 'https://spare.test',
  audience: 'artifact-host',
  jwksUri: 'https://spare.test/keys',
  repositoryClaim: 'repository_id',
  maxTokenLifetimeMs: null,
  repositories: [],
}

/** A key no name lists. */
const SPARE_KEY: KeySettings = { name: 'spare', variable: 'ARTIFACT_HOST_KEY_SPARE', tenant: TENANT, role: 'releases:read' }

/** A name no caller is needed for. */
const SPARE_NAME: NameSettings = { name: 'spare', package: '@acme/spare', visibility: 'public', publishers: [], readers: [], withdrawn: [] }

/** A tenant no caller acts in. */
const SPARE_TENANT: TenantSettings = { tenant: 'spare', quotaBytes: 1048576, names: [SPARE_NAME] }

/**
 * Builds the specs' settings with grants added to the repository of the specs' tenant.
 *
 * @param grants - The grants added after its own.
 * @returns The settings.
 */
function withGrants(...grants: GrantSettings[]): ArtifactHostSettings {
  return withRepositories({ ...REPOSITORY, grants: [...REPOSITORY.grants, ...grants] }, ...ISSUER.repositories.slice(1))
}

/**
 * Builds the specs' settings with the first issuer's repositories replaced.
 *
 * @param repositories - What the first issuer lists in place of its own.
 * @returns The settings.
 */
function withRepositories(...repositories: RepositorySettings[]): ArtifactHostSettings {
  return { ...SETTINGS, issuers: [{ ...ISSUER, repositories }] }
}

/**
 * Builds the specs' settings with an issuer added.
 *
 * @param change - The members the spare issuer is given.
 * @returns The settings.
 */
function withIssuer(change: Partial<IssuerSettings>): ArtifactHostSettings {
  return { ...SETTINGS, issuers: [ISSUER, { ...SPARE_ISSUER, ...change }] }
}

/**
 * Builds the specs' settings with a key added.
 *
 * @param change - The members the spare key is given.
 * @returns The settings.
 */
function withKey(change: Partial<KeySettings>): ArtifactHostSettings {
  return { ...SETTINGS, keys: [...SETTINGS.keys, { ...SPARE_KEY, ...change }] }
}

/**
 * Builds the specs' settings with a tenant added.
 *
 * @param change - The members the spare tenant is given.
 * @returns The settings.
 */
function withTenant(change: Partial<TenantSettings>): ArtifactHostSettings {
  return { ...SETTINGS, tenants: [...SETTINGS.tenants, { ...SPARE_TENANT, ...change }] }
}

/**
 * Builds the specs' settings with a name added to the spare tenant.
 *
 * @param change - The members the spare name is given.
 * @returns The settings.
 */
function withName(change: Partial<NameSettings>): ArtifactHostSettings {
  return withTenant({ names: [{ ...SPARE_NAME, ...change }] })
}

/**
 * Builds settings that hold the given lists alone.
 *
 * @param change - The lists.
 * @returns The settings.
 */
function only(change: Partial<ArtifactHostSettings>): ArtifactHostSettings {
  return {
    issuers: [],
    keys: [SPARE_KEY],
    tenants: [{ ...SPARE_TENANT, tenant: TENANT, names: [] }],
    publishLimits: SETTINGS.publishLimits,
    ...change,
  }
}

// note: The paths of the spare grant and of the spare tenant's name.
const GRANT_AT = 'issuers[0].repositories[0].grants[2]'
const NAME_AT = 'tenants[2].names[0]'

// note: What a grant with a malformed pin is refused with.
const CLAIMS_LINE = `"${GRANT_AT}.claims" must pin 1 to 16 claims named in visible ASCII, each to a text of 1 to 1024 characters.`

describe('settingsProblems', () => {
  it.each([
    ['the deployed settings', config.immutable],
    ['the settings of the docs site round trip', ciConfig.immutable],
    ['the specs settings', SETTINGS],
    ['an issuer on a loopback host', withIssuer({ issuer: 'http://localhost:8080', jwksUri: 'http://127.0.0.1/keys' })],
  ])('finds nothing wrong with %s', (_name, settings) => {
    expect(settingsProblems(settings)).toEqual([])
  })

  it.each([
    [
      'a grant name that is no name',
      withGrants({ ...SPARE_GRANT, name: 'Spare' }),
      [`"${GRANT_AT}.name" must be 1 to 32 lowercase letters, digits and hyphens.`],
    ],
    [
      'a role of no kind',
      withGrants({ ...SPARE_GRANT, role: 'releases:write' as GrantSettings['role'] }),
      [`"${GRANT_AT}.role" must be "releases:publish" or "releases:read".`],
    ],
    ['a grant that pins nothing', withGrants({ ...SPARE_GRANT, claims: {} }), [CLAIMS_LINE]],
    ['a pin to an empty text', withGrants({ ...SPARE_GRANT, claims: { ref: '' } }), [CLAIMS_LINE]],
    ['a pin to a text over 1024 characters', withGrants({ ...SPARE_GRANT, claims: { ref: 'r'.repeat(1025) } }), [CLAIMS_LINE]],
    ['a pin of a claim named with a space', withGrants({ ...SPARE_GRANT, claims: { 'a ref': 'x' } }), [CLAIMS_LINE]],
    [
      'seventeen pins',
      withGrants({ ...SPARE_GRANT, claims: fromEntries(from({ length: 17 }, (_, index) => [`c${index}`, 'x'])) }),
      [CLAIMS_LINE],
    ],
  ])('refuses %s', (_name, settings, lines) => {
    expect(settingsProblems(settings)).toEqual(lines)
  })

  it('refuses a grant that pins every claim an earlier grant pins, with the same texts', () => {
    const shadowed = { ...SPARE_GRANT, claims: { ...(REPOSITORY.grants[0] as GrantSettings).claims, extra: 'x' } }
    expect(settingsProblems(withGrants(shadowed))).toEqual([
      `"${GRANT_AT}" pins every claim an earlier grant of its repository pins, with the same texts, so no token can reach it.`,
    ])
  })

  it('takes a grant that pins fewer claims than an earlier one', () => {
    expect(settingsProblems(withGrants({ ...SPARE_GRANT, claims: { ref: 'refs/heads/main' } }))).toEqual([])
  })

  it('refuses a grant whose subject passes 255 characters', () => {
    const long: RepositorySettings = { repositoryId: '9'.repeat(250), tenant: TENANT, grants: [{ ...SPARE_GRANT, name: 'long' }] }
    expect(settingsProblems(withRepositories(...ISSUER.repositories, long))).toEqual([
      '"issuers[0].repositories[2].grants[0]" must make a subject of at most 255 visible ASCII characters.',
    ])
  })

  it.each([
    [
      'a repository id that is empty',
      { repositoryId: '' },
      ['"issuers[0].repositories[2].repositoryId" must be 1 to 1024 visible ASCII characters.'],
    ],
    [
      'a repository whose tenant is no name',
      { tenant: 'Acme' },
      [
        '"issuers[0].repositories[2].tenant" must be a tenant\'s name.',
        'Every tenant a repository or a key acts in must be listed in "tenants".',
      ],
    ],
    [
      'a repository that names a grant twice',
      { grants: [SPARE_GRANT, { ...SPARE_GRANT, claims: { ref: 'refs/heads/other' } }] },
      ['"issuers[0].repositories[2].grants" must name each grant once.'],
    ],
  ])('refuses %s', (_name, change, lines) => {
    expect(
      settingsProblems(withRepositories(...ISSUER.repositories, { repositoryId: '44', tenant: TENANT, grants: [], ...change }))
    ).toEqual(lines)
  })

  it.each([
    [
      'a host named key',
      { host: 'key' },
      '"issuers[1].host" must be a lowercase letter, then up to 15 lowercase letters and digits, and never "key".',
    ],
    [
      'a host that is no name',
      { host: 'Spare' },
      '"issuers[1].host" must be a lowercase letter, then up to 15 lowercase letters and digits, and never "key".',
    ],
    [
      'an issuer over http elsewhere than a loopback host',
      { issuer: 'http://spare.test' },
      '"issuers[1]" must name its issuer and its key set by https, or http on a loopback host.',
    ],
    [
      'a key set over http elsewhere than a loopback host',
      { jwksUri: 'http://spare.test/keys' },
      '"issuers[1]" must name its issuer and its key set by https, or http on a loopback host.',
    ],
    ['an empty audience', { audience: '' }, '"issuers[1]" must name its audience and its repository claim in visible ASCII.'],
    [
      'a repository claim with a space',
      { repositoryClaim: 'repository id' },
      '"issuers[1]" must name its audience and its repository claim in visible ASCII.',
    ],
    ['a token lifetime under a second', { maxTokenLifetimeMs: 999 }, '"issuers[1].maxTokenLifetimeMs" must be null or at least 1000.'],
    [
      'a token lifetime that is no whole number',
      { maxTokenLifetimeMs: 1000.5 },
      '"issuers[1].maxTokenLifetimeMs" must be null or at least 1000.',
    ],
    ['a second issuer under the host of the first', { host: 'ci' }, 'Each issuer must have a host name of its own.'],
    ['an issuer listed twice', { issuer: ISSUER.issuer }, 'Each issuer must be listed once.'],
  ])('refuses %s', (_name, change, line) => {
    expect(settingsProblems(withIssuer(change))).toEqual([line])
  })

  it.each([
    ['a key name that is no name', { name: 'Spare' }, ['"keys[4].name" must be 1 to 32 lowercase letters, digits and hyphens.']],
    ['a variable that is no variable', { variable: 'spare' }, ['"keys[4].variable" must be the name of an environment variable.']],
    [
      'a key whose tenant is no name',
      { tenant: 'Acme' },
      ['"keys[4].tenant" must be a tenant\'s name.', 'Every tenant a repository or a key acts in must be listed in "tenants".'],
    ],
    ['a key of a tenant not listed', { tenant: 'nowhere' }, ['Every tenant a repository or a key acts in must be listed in "tenants".']],
    [
      'a role of no kind',
      { role: 'releases:write' as KeySettings['role'] },
      ['"keys[4].role" must be "releases:publish" or "releases:read".'],
    ],
    ['a key named twice', { name: 'gauge' }, ['Each key must have a name of its own.']],
    ['a variable read twice', { variable: 'ARTIFACT_HOST_KEY_LOCAL' }, ['Each key must read a variable of its own.']],
  ])('refuses %s', (_name, change, lines) => {
    expect(settingsProblems(withKey(change))).toEqual(lines)
  })

  it.each([
    ['a name that is no name', { name: 'Spare' }, `"${NAME_AT}.name" must be 1 to 63 lowercase letters, digits and hyphens.`],
    [
      'a package npm would not take',
      { package: '@Acme/Spare' },
      `"${NAME_AT}.package" must be a package name npm takes for a new package.`,
    ],
    [
      'a package over 214 characters',
      { package: 'p'.repeat(215) },
      `"${NAME_AT}.package" must be a package name npm takes for a new package.`,
    ],
    [
      'a visibility of no kind',
      { visibility: 'internal' as NameSettings['visibility'] },
      `"${NAME_AT}.visibility" must be "public" or "private".`,
    ],
    ['a withdrawn version with build metadata', { withdrawn: ['1.0.0+a'] }, `"${NAME_AT}.withdrawn" must list versions the host takes.`],
    [
      'a withdrawn version that is no text',
      { withdrawn: [1 as unknown as string] },
      `"${NAME_AT}.withdrawn" must list versions the host takes.`,
    ],
    [
      'a publisher of the role that reads',
      { publishers: ['key:reader'] },
      `"${NAME_AT}.publishers" must name callers of its tenant with role "releases:publish".`,
    ],
    [
      'a publisher no setting names',
      { publishers: ['nobody'] },
      `"${NAME_AT}.publishers" must name callers of its tenant with role "releases:publish".`,
    ],
    [
      'a reader of the role that publishes',
      { readers: ['key:local'] },
      `"${NAME_AT}.readers" must name callers of its tenant with role "releases:read".`,
    ],
  ])('refuses %s', (_name, change, line) => {
    expect(settingsProblems(withName(change))).toEqual([line])
  })

  it('refuses a name that lists a caller of another tenant', () => {
    const settings = withTenant({ tenant: 'spare', names: [{ ...SPARE_NAME, readers: ['key:reader'] }] })
    expect(settingsProblems(settings)).toEqual([`"${NAME_AT}.readers" must name callers of its tenant with role "releases:read".`])
  })

  it.each([
    ['a tenant that is no name', { tenant: 'Spare' }, '"tenants[2].tenant" must be a tenant\'s name.'],
    ['a quota under a mebibyte', { quotaBytes: 1048575 }, '"tenants[2].quotaBytes" must be a whole number from 1048576 to 1099511627776.'],
    [
      'a quota over a tebibyte',
      { quotaBytes: 1099511627777 },
      '"tenants[2].quotaBytes" must be a whole number from 1048576 to 1099511627776.',
    ],
    [
      'more than 256 names',
      { names: from({ length: 257 }, (_, index) => ({ ...SPARE_NAME, name: `n${index}`, package: `p${index}` })) },
      '"tenants[2].names" must hold at most 256 names.',
    ],
    ['a name listed twice', { names: [SPARE_NAME, { ...SPARE_NAME, package: 'other' }] }, '"tenants[2].names" must name each name once.'],
    [
      'a package of two names',
      { names: [SPARE_NAME, { ...SPARE_NAME, name: 'other' }] },
      '"tenants[2].names" must give each package to one name.',
    ],
    ['a tenant listed twice', { tenant: TENANT }, 'Each tenant must be listed once.'],
  ])('refuses %s', (_name, change, line) => {
    expect(settingsProblems(withTenant(change))).toEqual([line])
  })

  it.each([
    ['settings with neither an issuer nor a key', only({ keys: [] }), 'The settings must hold at least one issuer or one key.'],
    [
      'more than 16 issuers',
      only({ issuers: from({ length: 17 }, (_, index) => ({ ...SPARE_ISSUER, host: `h${index}`, issuer: `https://h${index}.test` })) }),
      '"issuers" must hold at most 16 issuers.',
    ],
    [
      'more than 32 keys',
      only({ keys: from({ length: 33 }, (_, index) => ({ ...SPARE_KEY, name: `k${index}`, variable: `KEY_${index}` })) }),
      '"keys" must hold at most 32 keys.',
    ],
    [
      'more than 64 tenants',
      only({ tenants: from({ length: 65 }, (_, index) => ({ ...SPARE_TENANT, tenant: index === 0 ? TENANT : `t${index}` })) }),
      '"tenants" must hold at most 64 tenants.',
    ],
    [
      'a publish limit of no request',
      only({ publishLimits: { ...SETTINGS.publishLimits, perName: { limit: 0, perMs: 1000 } } }),
      '"publishLimits" must hold counts and periods of at least 1.',
    ],
  ])('refuses %s', (_name, settings, line) => {
    expect(settingsProblems(settings)).toEqual([line])
  })
})
