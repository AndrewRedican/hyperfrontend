import type { GrantSettings, IssuerSettings, KeySettings, RunStateSettings } from './settings'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { SETTINGS } from './__test-utils__/run'
import { settingsProblems } from './settings'

/** The issuer of the specs' settings that numbers its tries. */
const ISSUER = SETTINGS.issuers[0] as IssuerSettings

/** Its first repository. */
const REPOSITORY = ISSUER.repositories[0] as IssuerSettings['repositories'][number]

/** That repository without its webhook. */
const UNHOOKED: IssuerSettings['repositories'][number] = { ...REPOSITORY, webhook: undefined }

/** That repository's main grant. */
const GRANT = REPOSITORY.grants[0] as GrantSettings

/** The specs' one key. */
const KEY = SETTINGS.keys[0] as KeySettings

/**
 * Builds settings whose first issuer's first repository has one grant changed.
 *
 * @param change - The members the grant is given.
 * @returns The settings.
 */
function withGrant(change: Partial<GrantSettings>): RunStateSettings {
  return withRepository({ grants: [{ ...GRANT, ...change }] })
}

/**
 * Builds settings whose first issuer's first repository is changed.
 *
 * @param change - The members the repository is given.
 * @returns The settings.
 */
function withRepository(change: Partial<IssuerSettings['repositories'][number]>): RunStateSettings {
  return withIssuer({ repositories: [{ ...REPOSITORY, ...change }] })
}

/**
 * Builds settings whose first issuer is changed.
 *
 * @param change - The members the issuer is given.
 * @returns The settings.
 */
function withIssuer(change: Partial<IssuerSettings>): RunStateSettings {
  return { ...SETTINGS, issuers: [{ ...ISSUER, ...change }, ...SETTINGS.issuers.slice(1)] }
}

/**
 * Builds settings whose one key is changed.
 *
 * @param change - The members the key is given.
 * @returns The settings.
 */
function withKey(change: Partial<KeySettings>): RunStateSettings {
  return { ...SETTINGS, keys: [{ ...KEY, ...change }] }
}

describe('settingsProblems', () => {
  it('finds nothing wrong with the settings of the specs', () => {
    expect(settingsProblems(SETTINGS)).toEqual([])
  })

  it('finds nothing wrong with the settings the service is built with', () => {
    expect(settingsProblems(config.immutable)).toEqual([])
  })

  it.each(
    (
      [
        [withGrant({ name: 'Main' }), '"issuers[0].repositories[0].grants[0].name" must be 1 to 32 lowercase letters, digits and hyphens.'],
        [
          withGrant({ role: 'runs:admin' as GrantSettings['role'] }),
          '"issuers[0].repositories[0].grants[0].role" must be "runs:main" or "runs:change".',
        ],
        [
          withGrant({ refPattern: 'refs/heads/a b' }),
          '"issuers[0].repositories[0].grants[0]" must name its two claims and their patterns in visible ASCII.',
        ],
        [
          withGrant({ definitionPattern: '*@{change}' }),
          '"issuers[0].repositories[0].grants[0].definitionPattern" must not capture a change request.',
        ],
        [
          withGrant({ definitionPattern: '*' }),
          '"issuers[0].repositories[0].grants[0].definitionPattern" must hold more than `*`: it would match every pipeline definition.',
        ],
        [
          withGrant({ definitionPattern: '**' }),
          '"issuers[0].repositories[0].grants[0].definitionPattern" must hold more than `*`: it would match every pipeline definition.',
        ],
        [
          withGrant({ refPattern: '*' }),
          '"issuers[0].repositories[0].grants[0].refPattern" must hold more than `*`: it would match every ref.',
        ],
        [withGrant({ commitClaim: '' }), '"issuers[0].repositories[0].grants[0].commitClaim" must be null or a claim\'s name.'],
        [withRepository({ grants: [GRANT, GRANT] }), '"issuers[0].repositories[0].grants" must name each grant once.'],
        [withRepository({ repositoryId: '' }), '"issuers[0].repositories[0].repositoryId" must be 1 to 64 visible ASCII characters.'],
        [withRepository({ tenant: 'Acme' }), '"issuers[0].repositories[0].tenant" must be a tenant\'s name.'],
        [
          withRepository({ runPagePrefix: 'http://ci.example.com/' }),
          '"issuers[0].repositories[0].runPagePrefix" must be an https address of at most 255 visible ASCII characters.',
        ],
        [
          withRepository({ phases: ['plan', 'plan'] }),
          '"issuers[0].repositories[0].phases" must be at most 16 names of lowercase letters, digits and hyphens, each listed once.',
        ],
        [
          withRepository({ phases: ['Plan'] }),
          '"issuers[0].repositories[0].phases" must be at most 16 names of lowercase letters, digits and hyphens, each listed once.',
        ],
        [
          withRepository({ phases: from({ length: 17 }, (_value, index) => `phase-${index}`) }),
          '"issuers[0].repositories[0].phases" must be at most 16 names of lowercase letters, digits and hyphens, each listed once.',
        ],
        [
          withRepository({ phases: 'plan' as unknown as readonly string[] }),
          '"issuers[0].repositories[0].phases" must be at most 16 names of lowercase letters, digits and hyphens, each listed once.',
        ],
        [
          withIssuer({ host: 'c-i' }),
          '"issuers[0].host" must be a host\'s name: a lowercase letter, then up to 15 lowercase letters and digits.',
        ],
        [withIssuer({ attemptClaim: 'run attempt' }), '"issuers[0]" must name its claims in visible ASCII.'],
        [withIssuer({ maxTokenLifetimeMs: 999 }), '"issuers[0].maxTokenLifetimeMs" must be null or at least 1000.'],
        [withIssuer({ maxTokenLifetimeMs: 1000.5 }), '"issuers[0].maxTokenLifetimeMs" must be null or at least 1000.'],
        [withIssuer({ repositories: [REPOSITORY, { ...UNHOOKED, repositoryId: '44' }] }), 'An issuer must list each tenant once.'],
        [withIssuer({ repositories: [REPOSITORY, { ...UNHOOKED, tenant: 'acme-other' }] }), 'An issuer must list each repository id once.'],
        [withRepository({ coverageLeg: 'Linux', tenant: 'acme-solo' }), '"issuers[0].repositories[0].coverageLeg" must be a leg\'s name.'],
        [
          {
            ...SETTINGS,
            issuers: [ISSUER, { ...(SETTINGS.issuers[1] as IssuerSettings), repositories: [{ ...UNHOOKED, coverageLeg: 'macos' }] }],
          },
          'Every repository of one tenant must name the same "coverageLeg".',
        ],
        [
          withIssuer({ repositories: [REPOSITORY, { ...REPOSITORY, tenant: 'acme-other', repositoryId: '44' }] }),
          "Each repository's webhook must have a variable of its own.",
        ],
        [
          {
            ...SETTINGS,
            issuers: [
              ISSUER,
              {
                ...(SETTINGS.issuers[1] as IssuerSettings),
                repositories: [{ ...UNHOOKED, tenant: 'acme-other', webhook: REPOSITORY.webhook }],
              },
            ],
          },
          "Each repository's webhook must have a variable of its own.",
        ],
        [
          withRepository({ webhook: { variable: 'run_state_webhook', workflows: ['ci.yml'] } }),
          '"issuers[0].repositories[0].webhook.variable" must be the name of an environment variable.',
        ],
        [
          withRepository({ webhook: { variable: 'RUN_STATE_WEBHOOK', workflows: [] } }),
          '"issuers[0].repositories[0].webhook.workflows" must be at least one workflow file in visible ASCII, each listed once.',
        ],
        [
          withRepository({ webhook: { variable: 'RUN_STATE_WEBHOOK', workflows: ['ci.yml', 'ci.yml'] } }),
          '"issuers[0].repositories[0].webhook.workflows" must be at least one workflow file in visible ASCII, each listed once.',
        ],
        [
          withRepository({ webhook: { variable: 'RUN_STATE_WEBHOOK', workflows: ['ci .yml'] } }),
          '"issuers[0].repositories[0].webhook.workflows" must be at least one workflow file in visible ASCII, each listed once.',
        ],
        [
          withRepository({ webhook: { variable: 'RUN_STATE_WEBHOOK', workflows: 'ci.yml' as unknown as readonly string[] } }),
          '"issuers[0].repositories[0].webhook.workflows" must be at least one workflow file in visible ASCII, each listed once.',
        ],
        [withRepository({ webhook: { variable: KEY.variable, workflows: ['ci.yml'] } }), "A webhook's variable must be no key's variable."],
        [withKey({ name: 'Keyed' }), '"keys[0].name" must be 1 to 32 lowercase letters, digits and hyphens.'],
        [withKey({ variable: 'run_state_key' }), '"keys[0].variable" must be the name of an environment variable.'],
        [withKey({ host: 'Keyed' }), '"keys[0].host" must be a host\'s name.'],
        [withKey({ tenant: '-acme' }), '"keys[0].tenant" must be a tenant\'s name.'],
        [withKey({ host: 'ci' }), 'Each issuer and each key must have a host name of its own.'],
        [{ ...SETTINGS, keys: [KEY, { ...KEY, host: 'other' }] }, 'Each key must have a name of its own.'],
        [{ ...SETTINGS, publicTenants: ['Acme'] }, '"publicTenants" must hold tenants\' names.'],
        [
          { ...SETTINGS, writeLimits: { ...SETTINGS.writeLimits, perRun: { limit: 0, perMs: 60000 } } },
          '"writeLimits" must hold counts and periods of at least 1.',
        ],
      ] as const
    ).map(([settings, problem]) => [problem, settings])
  )('reports %s', (problem, settings) => {
    expect(settingsProblems(settings as RunStateSettings)).toEqual([problem])
  })
})
