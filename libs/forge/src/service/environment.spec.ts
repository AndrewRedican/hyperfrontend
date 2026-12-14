import type { ForgeSettings } from './settings'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SESSION_KEYS, SETTINGS } from './__test-utils__/service'
import { asAbsolutePath, asBudget, asCount, asHeldSecret, checkEnvironment, environmentShape } from './environment'

const SETTINGS_WITH_SECRETS: ForgeSettings = {
  ...SETTINGS,
  signIn: [{ ...(SETTINGS.signIn[0] as ForgeSettings['signIn'][number]), variable: 'FORGE_ONE_SECRET' }],
  outbound: ['https://github.com'],
  credentials: [{ name: 'github', variable: 'FORGE_GITHUB_TOKEN', origin: 'https://github.com', username: 'x-access-token' }],
  hookSecrets: [
    { name: 'ci', variable: 'FORGE_HOOK_CI', previous: 'FORGE_HOOK_CI_BEFORE' },
    { name: 'cd', variable: 'FORGE_HOOK_CD' },
  ],
}

const BASE = {
  PORT: '8080',
  FORGE_ORIGIN: 'https://git.acme.example',
  FORGE_DATA_DIR: '/data',
  FORGE_SESSION_KEYS: SESSION_KEYS,
  FORGE_ONE_SECRET: 'a-client-secret',
  FORGE_GITHUB_TOKEN: 'a-token-of-at-least-16',
  FORGE_HOOK_CI: 'a-hook-secret-of-16+',
  FORGE_HOOK_CI_BEFORE: 'an-older-hook-secret',
  FORGE_HOOK_CD: 'another-hook-secret',
}

const environment = defineEnvironment(environmentShape(SETTINGS_WITH_SECRETS, true))

/**
 * Loads the environment and runs its cross-checks.
 *
 * @param over - Variables laid over the base; an undefined value removes one.
 * @returns The message of the TypeError the checks throw, or `null` when they pass.
 */
function crossCheck(over: Readonly<Record<string, string | undefined>>): string | null {
  try {
    checkEnvironment(environment.load({ ...BASE, ...over }), SETTINGS_WITH_SECRETS)
    return null
  } catch (error) {
    return (error as Error).message
  }
}

describe('the environment', () => {
  it('reads every default', () => {
    const values = environment.load(BASE)
    expect({
      http: values.http,
      git: values.git,
      limits: values.limits,
      time: values.time,
      outbound: values.outbound,
      shield: values.shield,
    }).toEqual({
      http: { PORT: 8080, HOST: null, FORGE_ORIGIN: 'https://git.acme.example', FORGE_TRUSTED_PROXY_HOPS: 0 },
      git: { FORGE_GIT: 'git', FORGE_GIT_CHILDREN: 4, FORGE_BROWSE_CHILDREN: 4, FORGE_GIT_PROXY: null, FORGE_GIT_CA_FILE: null },
      limits: {
        FORGE_REQUESTS_PER_MINUTE: 240,
        FORGE_CALLER_REQUESTS_PER_MINUTE: 1200,
        FORGE_ANONYMOUS_BYTES_PER_DAY: 1073741824,
        FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR: 1073741824,
        FORGE_ANONYMOUS_BYTES_PER_HOUR: 4294967296,
        FORGE_MIN_FREE_BYTES: 2147483648,
        FORGE_MAX_OBJECT_BYTES: 52428800,
      },
      time: {
        FORGE_TRANSFER_CEILING: 3600000,
        FORGE_PUSH_TIMEOUT: 900000,
        FORGE_BACKGROUND_TIMEOUT: 600000,
        FORGE_BUNDLE_TIMEOUT: 1800000,
        FORGE_MIRROR_PULL_EVERY: 60000,
        FORGE_HOOK_RETRY_BASE: 30000,
        FORGE_BACKUP_EVERY: 86400000,
      },
      outbound: { FORGE_OUTBOUND: 'on' },
      shield: { SHIELD_ORIGIN: null, SHIELD_KEY: null },
    })
  })

  it('declares the shield variables only when the consumer brings no shield', () => {
    expect(environmentShape(SETTINGS, false)).not.toHaveProperty('shield')
  })

  it('reads a budget turned off', () => {
    expect(environment.load({ ...BASE, FORGE_ANONYMOUS_BYTES_PER_HOUR: 'off' }).limits.FORGE_ANONYMOUS_BYTES_PER_HOUR).toBeNull()
  })

  it('names every variable at fault and never a value', () => {
    expect(
      environment.check({
        ...BASE,
        FORGE_ONE_SECRET: 'short',
        FORGE_GIT_CHILDREN: '1',
        FORGE_DATA_DIR: 'relative/dir',
        FORGE_OUTBOUND: 'maybe',
      })
    ).toEqual([
      expect.objectContaining({ name: 'FORGE_DATA_DIR', problem: 'malformed' }),
      expect.objectContaining({ name: 'FORGE_ONE_SECRET', problem: 'malformed' }),
      expect.objectContaining({ name: 'FORGE_GIT_CHILDREN', problem: 'malformed' }),
      expect.objectContaining({ name: 'FORGE_OUTBOUND', problem: 'malformed' }),
    ])
  })

  it('passes its cross-checks with every secret present', () => {
    expect(crossCheck({})).toBeNull()
  })

  it.each([
    [
      'a push timeout past the transfer ceiling',
      { FORGE_PUSH_TIMEOUT: '2h', FORGE_TRANSFER_CEILING: '1h' },
      'FORGE_PUSH_TIMEOUT must be at most FORGE_TRANSFER_CEILING.',
    ],
    ['an idle session longer than a session', { FORGE_SESSION_IDLE: '13h' }, 'FORGE_SESSION_IDLE must be at most FORGE_SESSION_LIFETIME.'],
    [
      'a credential missing while outbound work is on',
      { FORGE_GITHUB_TOKEN: undefined },
      'FORGE_GITHUB_TOKEN must be set while FORGE_OUTBOUND is on, since the settings name it.',
    ],
    [
      'a hook secret missing while outbound work is on',
      { FORGE_HOOK_CD: undefined },
      'FORGE_HOOK_CD must be set while FORGE_OUTBOUND is on, since the settings name it.',
    ],
    ['part of the S3 group', { FORGE_BACKUP_S3_BUCKET: 'backups' }, 'must be set together, since a FORGE_BACKUP_S3_ variable is.'],
    [
      'a directory and S3 both',
      { FORGE_BACKUP_DIR: '/backups', FORGE_BACKUP_S3_PREFIX: 'forge' },
      'FORGE_BACKUP_DIR and the FORGE_BACKUP_S3_ variables must not both be set.',
    ],
  ] as [string, Readonly<Record<string, string | undefined>>, string][])('refuses %s', (_name, over, line) => {
    expect(crossCheck(over)).toContain(line)
  })

  it('never needs the previous value of a hook secret, so a rotation ends by unsetting it', () => {
    expect(crossCheck({ FORGE_HOOK_CI_BEFORE: undefined })).toBeNull()
  })

  it('reads the previous value of a hook secret while it is set', () => {
    expect(environment.load(BASE).held['FORGE_HOOK_CI_BEFORE']?.reveal()).toBe(BASE.FORGE_HOOK_CI_BEFORE)
  })

  it('reads no previous value of a hook secret once it is unset', () => {
    expect(environment.load({ ...BASE, FORGE_HOOK_CI_BEFORE: undefined }).held['FORGE_HOOK_CI_BEFORE']).toBeNull()
  })

  it('needs no held secret while outbound work is off', () => {
    expect(crossCheck({ FORGE_OUTBOUND: 'off', FORGE_GITHUB_TOKEN: undefined, FORGE_HOOK_CI: undefined })).toBeNull()
  })

  it('takes the whole S3 group', () => {
    expect(
      crossCheck({
        FORGE_BACKUP_S3_ENDPOINT: 'https://s3.example',
        FORGE_BACKUP_S3_REGION: 'eu-1',
        FORGE_BACKUP_S3_BUCKET: 'backups',
        FORGE_BACKUP_S3_ACCESS_KEY_ID: 'key-id',
        FORGE_BACKUP_S3_SECRET_ACCESS_KEY: 'a-secret-key-of-16',
        FORGE_BACKUP_S3_CONDITIONAL_PUT: 'on',
        FORGE_BACKUP_S3_ADDRESSING: 'virtual',
      })
    ).toBeNull()
  })

  it('never puts a value in a cross-check', () => {
    expect(crossCheck({ FORGE_GITHUB_TOKEN: undefined, FORGE_PUSH_TIMEOUT: '2h', FORGE_TRANSFER_CEILING: '1h' })).not.toContain(
      BASE.FORGE_HOOK_CI
    )
  })
})

describe('the readers of the environment', () => {
  it.each([
    ['the least', '2', 2],
    ['the most', '64', 64],
    ['a count below', '1', undefined],
    ['a count above', '65', undefined],
    ['a padded count', '04', undefined],
    ['a sign', '+4', undefined],
    ['a word', 'four', undefined],
  ])('reads %s of a count', (_name, raw, count) => {
    expect(asCount(2, 64).read(raw)).toBe(count)
  })

  it.each([
    ['off', null],
    ['1048576', 1048576],
    ['1048575', undefined],
    ['1099511627777', undefined],
  ])('reads %s as a budget', (raw, budget) => {
    expect(asBudget().read(raw)).toBe(budget)
  })

  it('keeps a held secret behind reveal', () => {
    expect(asHeldSecret().read('sixteen-chars-ok')?.reveal()).toBe('sixteen-chars-ok')
  })

  it('refuses a held secret shorter than 16 characters', () => {
    expect(asHeldSecret().read('fifteen-chars-o')).toBeUndefined()
  })

  it('says what it expects of a held secret without being a declared secret', () => {
    expect({ expected: asHeldSecret().expected, secret: asHeldSecret().secret }).toEqual({
      expected: 'a secret of 16 characters or more',
      secret: false,
    })
  })

  it('takes a held secret of the length it was built with', () => {
    expect(asHeldSecret(8).read('8-chars!')?.reveal()).toBe('8-chars!')
  })

  it('refuses a held secret shorter than the length it was built with', () => {
    expect(asHeldSecret(8).read('7-chars')).toBeUndefined()
  })

  it('names the length it was built with in what it expects', () => {
    expect(asHeldSecret(8).expected).toBe('a secret of 8 characters or more')
  })

  it('refuses a relative path', () => {
    expect(asAbsolutePath().read('data')).toBeUndefined()
  })
})
