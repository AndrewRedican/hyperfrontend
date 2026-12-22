import type { ForgeSettings } from './settings'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { fromCharCode } from '@hyperfrontend/immutable-api-utils/built-in-copy/string'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS } from './__test-utils__/service'
import { limitsOf, tenantOf, tokenPrefixOf } from './settings'
import { settingsProblems } from './settings-problems'

const PROVIDER = SETTINGS.signIn[0] as ForgeSettings['signIn'][number]

const FULL: ForgeSettings = {
  schema: 1,
  site: {
    name: 'Acme Code',
    links: [{ label: 'Impressum · Acme', href: 'https://acme.example/legal' }],
    intro: 'Where Acme keeps its code — open to read, by invitation to write.',
    operator: { name: 'Acme GmbH', href: 'https://acme.example' },
    robots: 'User-agent: *\nDisallow: /\n',
  },
  tenant: 'acme',
  owners: [{ issuer: 'https://one.test', subject: 'owner-1' }],
  namespaces: ['acme', 'tools'],
  signIn: [
    { ...PROVIDER, variable: 'FORGE_ONE_SECRET' },
    { name: 'two', label: 'Two', issuer: 'http://127.0.0.1:9000/realms/two', clientId: 'forge', scopes: ['openid', 'email'] },
  ],
  outbound: ['https://github.com', 'http://localhost:8081'],
  credentials: [{ name: 'github', variable: 'FORGE_GITHUB_TOKEN', origin: 'https://github.com', username: 'x-access-token' }],
  hookSecrets: [{ name: 'ci', variable: 'FORGE_HOOK_CI', previous: 'FORGE_HOOK_CI_BEFORE' }],
  tokenPrefix: 'acme_',
  limits: { repositories: 100000, profileIdleDays: 30, backupMonths: 0 },
}

// note: The first character after the two blocks of controls, written by its code since it reads as a space.
const NO_BREAK_SPACE = fromCharCode(160)

/**
 * Lays members over the full settings.
 *
 * @param over - The members that differ.
 * @returns The settings, of any shape.
 */
function settingsWith(over: Readonly<Record<string, unknown>>): unknown {
  return { ...FULL, ...over }
}

/**
 * Lays members over a site of a name alone.
 *
 * @param over - The members of the site beside its name.
 * @returns The settings, of any shape.
 */
function siteWith(over: Readonly<Record<string, unknown>>): unknown {
  return settingsWith({ site: { name: 'Acme', ...over } })
}

const INTRO = '"site.intro" must be 1 to 280 characters with no control character.'
const OPERATOR_NAME = '"site.operator.name" must be 1 to 64 characters with no control character.'
const OPERATOR_HREF = '"site.operator.href" must be an https address.'

describe('settingsProblems', () => {
  it('finds nothing wrong with settings that use every member', () => {
    expect(settingsProblems(FULL)).toEqual([])
  })

  it('takes a site name of the characters beside the two it refuses', () => {
    expect(settingsProblems(settingsWith({ site: { name: ' !#09AZ[]az~' } }))).toEqual([])
  })

  it('finds nothing wrong with the least settings', () => {
    expect(settingsProblems(SETTINGS)).toEqual([])
  })

  it.each([
    ['a value that is not an object', 'forge', ['"settings" must be an object.']],
    ['a list', [], ['"settings" must be an object.']],
  ])('refuses %s whole', (_name, settings, lines) => {
    expect(settingsProblems(settings)).toEqual(lines)
  })

  it.each([
    ['a member nobody names', { owner: null }, '"settings.owner" is not a setting.'],
    ['another schema', { schema: 2 }, '"schema" must be 1.'],
    ['a site that is not an object', { site: 'Acme' }, '"site" must be an object.'],
    [
      'a site name with a quote',
      { site: { name: 'Acme "Code"' } },
      '"site.name" must be 1 to 64 characters from space to "~", without \'"\' or "\\".',
    ],
    [
      'a site name with a backslash',
      { site: { name: 'Acme\\Code' } },
      '"site.name" must be 1 to 64 characters from space to "~", without \'"\' or "\\".',
    ],
    [
      'a site name beyond ASCII',
      { site: { name: 'Acmé' } },
      '"site.name" must be 1 to 64 characters from space to "~", without \'"\' or "\\".',
    ],
    ['a site member nobody names', { site: { name: 'Acme', logo: 'x' } }, '"site.logo" is not a setting.'],
    [
      'nine links',
      { site: { name: 'Acme', links: from({ length: 9 }, () => ({ label: 'x', href: 'https://x.example' })) } },
      '"site.links" must be a list of 0 to 8 entries.',
    ],
    ['a link that is not an object', { site: { name: 'Acme', links: ['https://x.example'] } }, '"site.links[0]" must be an object.'],
    [
      'a link label with a control',
      { site: { name: 'Acme', links: [{ label: 'a\u0085b', href: 'https://x.example' }] } },
      '"site.links[0].label" must be 1 to 64 characters with no control character.',
    ],
    [
      'a link of plain http',
      { site: { name: 'Acme', links: [{ label: 'x', href: 'http://x.example' }] } },
      '"site.links[0].href" must be an https address.',
    ],
    [
      'a link of no address',
      { site: { name: 'Acme', links: [{ label: 'x', href: 'legal' }] } },
      '"site.links[0].href" must be an https address.',
    ],
    [
      'robots over 4,096 bytes',
      { site: { name: 'Acme', robots: 'é'.repeat(2049) } },
      '"site.robots" must be a text of at most 4,096 bytes.',
    ],
    ['robots that are not text', { site: { name: 'Acme', robots: 1 } }, '"site.robots" must be a text of at most 4,096 bytes.'],
    [
      'a tenant in upper case',
      { tenant: 'Acme' },
      '"tenant" must be a lower-case letter, then up to 31 lower-case letters, digits and hyphens.',
    ],
    ['no provider', { signIn: [] }, '"signIn" must be a list of 1 to 8 entries.'],
    ['a provider that is not an object', { signIn: ['one'] }, '"signIn[0]" must be an object.'],
    [
      'a provider name with a capital',
      { signIn: [{ ...PROVIDER, name: 'One' }] },
      '"signIn[0].name" must be a lower-case letter, then up to 15 lower-case letters, digits and hyphens.',
    ],
    [
      'a provider label too long',
      { signIn: [{ ...PROVIDER, label: 'x'.repeat(65) }] },
      '"signIn[0].label" must be 1 to 64 characters with no control character.',
    ],
    [
      'an issuer of plain http',
      { signIn: [{ ...PROVIDER, issuer: 'http://one.test' }] },
      '"signIn[0].issuer" must be an https address, or http on a loopback host.',
    ],
    [
      'an issuer with a user',
      { signIn: [{ ...PROVIDER, issuer: 'https://me@one.test' }] },
      '"signIn[0].issuer" must be an https address, or http on a loopback host.',
    ],
    [
      'an issuer with a password',
      { signIn: [{ ...PROVIDER, issuer: 'https://:pw@one.test' }] },
      '"signIn[0].issuer" must be an https address, or http on a loopback host.',
    ],
    [
      'a client id with a space',
      { signIn: [{ ...PROVIDER, clientId: 'for ge' }] },
      '"signIn[0].clientId" must be 1 to 255 visible characters.',
    ],
    [
      'scopes without openid',
      { signIn: [{ ...PROVIDER, scopes: ['email'] }] },
      '"signIn[0].scopes" must be 1 to 10 scopes of visible characters, "openid" among them.',
    ],
    [
      'scopes that are not a list',
      { signIn: [{ ...PROVIDER, scopes: 'openid' }] },
      '"signIn[0].scopes" must be 1 to 10 scopes of visible characters, "openid" among them.',
    ],
    [
      'eleven scopes',
      { signIn: [{ ...PROVIDER, scopes: ['openid', ...from({ length: 10 }, (_, index) => `s${index}`)] }] },
      '"signIn[0].scopes" must be 1 to 10 scopes of visible characters, "openid" among them.',
    ],
    [
      'a scope with a space',
      { signIn: [{ ...PROVIDER, scopes: ['openid', 'a b'] }] },
      '"signIn[0].scopes" must be 1 to 10 scopes of visible characters, "openid" among them.',
    ],
    [
      'two providers of one name',
      { signIn: [PROVIDER, { ...PROVIDER, issuer: 'https://other.test' }], owners: [] },
      '"signIn" must name each provider once.',
    ],
    [
      'two providers of one issuer',
      { signIn: [PROVIDER, { ...PROVIDER, name: 'other' }], owners: [] },
      '"signIn" must list each issuer once.',
    ],
    [
      'eleven owners',
      { owners: from({ length: 11 }, (_, index) => ({ issuer: 'https://one.test', subject: `s${index}` })) },
      '"owners" must be a list of 0 to 10 entries.',
    ],
    ['an owner that is not an object', { owners: ['owner-1'] }, '"owners[0]" must be an object.'],
    [
      'an owner of an unlisted issuer',
      { owners: [{ issuer: 'https://else.test', subject: 'x' }] },
      '"owners[0].issuer" must be the issuer of a provider of "signIn".',
    ],
    [
      'an owner of a subject with a space',
      { owners: [{ issuer: 'https://one.test', subject: 'a b' }] },
      '"owners[0].subject" must be 1 to 255 visible characters.',
    ],
    ['one owner twice', { owners: [FULL.owners[0], FULL.owners[0]] }, '"owners" must name each owner once.'],
    ['no namespace', { namespaces: [] }, '"namespaces" must be a list of 1 to 20 entries.'],
    [
      'a namespace a probe answers',
      { namespaces: ['healthz'] },
      '"namespaces[0]" must be a lower-case letter or digit, then up to 38 lower-case letters, digits and hyphens, and not "healthz" or "readyz".',
    ],
    [
      'a namespace with a dot',
      { namespaces: ['acme.dev'] },
      '"namespaces[0]" must be a lower-case letter or digit, then up to 38 lower-case letters, digits and hyphens, and not "healthz" or "readyz".',
    ],
    ['one namespace twice', { namespaces: ['acme', 'acme'] }, '"namespaces" must name each namespace once.'],
    [
      'an outbound address with a path',
      { outbound: ['https://github.com/acme'], credentials: [] },
      '"outbound[0]" must be an origin: https, or http on a loopback host.',
    ],
    [
      'an outbound origin of plain http',
      { outbound: ['http://github.com'], credentials: [] },
      '"outbound[0]" must be an origin: https, or http on a loopback host.',
    ],
    [
      'eleven credentials',
      { credentials: from({ length: 11 }, () => FULL.credentials[0]) },
      '"credentials" must be a list of 0 to 10 entries.',
    ],
    ['a credential that is not an object', { credentials: ['github'] }, '"credentials[0]" must be an object.'],
    [
      'a credential name with a capital',
      { credentials: [{ ...FULL.credentials[0], name: 'GitHub' }] },
      '"credentials[0].name" must be a lower-case letter, then up to 31 lower-case letters, digits and hyphens.',
    ],
    [
      'a credential for an origin not outbound',
      { credentials: [{ ...FULL.credentials[0], origin: 'https://gitlab.com' }] },
      '"credentials[0].origin" must be one of "outbound".',
    ],
    [
      'a user name with a colon',
      { credentials: [{ ...FULL.credentials[0], username: 'a:b' }] },
      '"credentials[0].username" must be 1 to 255 visible characters without ":".',
    ],
    [
      'a user name that is not text',
      { credentials: [{ ...FULL.credentials[0], username: 7 }] },
      '"credentials[0].username" must be 1 to 255 visible characters without ":".',
    ],
    [
      'two credentials of one name',
      { credentials: [FULL.credentials[0], { ...FULL.credentials[0], variable: 'FORGE_OTHER' }] },
      '"credentials" must name each credential once.',
    ],
    ['a hook secret that is not an object', { hookSecrets: [1] }, '"hookSecrets[0]" must be an object.'],
    [
      'a hook secret name with a space',
      { hookSecrets: [{ name: 'c i', variable: 'FORGE_HOOK_CI' }] },
      '"hookSecrets[0].name" must be a lower-case letter, then up to 31 lower-case letters, digits and hyphens.',
    ],
    [
      'two hook secrets of one name',
      {
        hookSecrets: [
          { name: 'ci', variable: 'FORGE_A' },
          { name: 'ci', variable: 'FORGE_B' },
        ],
      },
      '"hookSecrets" must name each secret once.',
    ],
    [
      'a variable without the prefix',
      { hookSecrets: [{ name: 'ci', variable: 'HOOK_CI' }] },
      '"hookSecrets[0].variable" must be "FORGE_" and 1 to 64 upper-case letters, digits and underscores, and not a variable Forge reads itself.',
    ],
    [
      'a variable Forge reads itself',
      { credentials: [{ ...FULL.credentials[0], variable: 'FORGE_ORIGIN' }] },
      '"credentials[0].variable" must be "FORGE_" and 1 to 64 upper-case letters, digits and underscores, and not a variable Forge reads itself.',
    ],
    [
      'a previous variable in lower case',
      { hookSecrets: [{ name: 'ci', variable: 'FORGE_A', previous: 'forge_b' }] },
      '"hookSecrets[0].previous" must be "FORGE_" and 1 to 64 upper-case letters, digits and underscores, and not a variable Forge reads itself.',
    ],
    [
      'a provider variable in lower case',
      { signIn: [{ ...PROVIDER, variable: 'forge_one' }] },
      '"signIn[0].variable" must be "FORGE_" and 1 to 64 upper-case letters, digits and underscores, and not a variable Forge reads itself.',
    ],
    [
      'one variable named twice',
      { hookSecrets: [{ name: 'ci', variable: 'FORGE_GITHUB_TOKEN' }] },
      'Each variable the settings name must be named once.',
    ],
    [
      'a token prefix without its underscore',
      { tokenPrefix: 'acme' },
      '"tokenPrefix" must be a lower-case letter, 1 to 14 lower-case letters and digits, then "_".',
    ],
    ['limits that are not an object', { limits: 5 }, '"limits" must be an object.'],
    ['a limit nobody names', { limits: { repos: 10 } }, '"limits.repos" is not a setting.'],
    ['a limit below its range', { limits: { profileIdleDays: 29 } }, '"limits.profileIdleDays" must be an integer from 30 to 3660.'],
    ['a limit above its range', { limits: { repositories: 100001 } }, '"limits.repositories" must be an integer from 1 to 100000.'],
    ['a limit that is not an integer', { limits: { hooks: 1.5 } }, '"limits.hooks" must be an integer from 1 to 100.'],
  ] as [string, Readonly<Record<string, unknown>>, string][])('refuses %s', (_name, over, line) => {
    expect(settingsProblems(settingsWith(over))).toEqual([line])
  })

  it('names a missing member', () => {
    expect(settingsProblems(fromEntries(entries(FULL).filter(([name]) => name !== 'owners')))).toEqual(
      expect.arrayContaining(['"settings.owners" is missing.'])
    )
  })

  it.each([
    ['an intro of one character', { intro: 'a' }],
    ['an intro of exactly 280 characters', { intro: 'a'.repeat(280) }],
    ['an intro beyond ASCII', { intro: 'Der Code von Acme – offen für alle, 日本語も. 🙂' }],
    ['an intro with a no-break space, the first character after the controls', { intro: `Acme${NO_BREAK_SPACE}Code` }],
    ['an intro with a tilde, the last character before the controls', { intro: 'about ~40 repositories' }],
    ['an intro of markup, which is text to it', { intro: '<b>Acme</b> & friends' }],
    ['an intro that is left undefined', { intro: undefined }],
    ['an operator of a name alone', { operator: { name: 'Acme GmbH' } }],
    ['an operator of a name beyond ASCII', { operator: { name: 'Société Acme · 東京' } }],
    ['an operator of a name of exactly 64 characters', { operator: { name: 'a'.repeat(64) } }],
    ['an operator whose address is left undefined', { operator: { name: 'Acme GmbH', href: undefined } }],
    [
      'an operator with an https address of a path and a query',
      { operator: { name: 'Acme GmbH', href: 'https://acme.example/about?lang=de' } },
    ],
    ['an operator that is left undefined', { operator: undefined }],
  ] as [string, Readonly<Record<string, unknown>>][])('takes a site with %s', (_name, over) => {
    expect(settingsProblems(siteWith(over))).toEqual([])
  })

  it.each([
    ['that is a number', 280],
    ['that is null', null],
    ['that is a list of lines', ['Acme', 'Code']],
    ['that is empty', ''],
    ['of 281 characters', 'a'.repeat(281)],
    ['with a line feed', 'Acme\nCode'],
    ['with a carriage return', 'Acme\rCode'],
    ['with a tab', 'Acme\tCode'],
    ['with a NUL', 'Acme\u0000Code'],
    ['with the last control below a space', 'Acme\u001fCode'],
    ['with a delete', 'Acme\u007fCode'],
    ['with a next-line control', 'Acme\u0085Code'],
    ['with the last control of the second block', 'Acme\u009fCode'],
    ['that ends in a control', 'Acme Code\n'],
  ])('refuses an intro %s', (_name, intro) => {
    expect(settingsProblems(siteWith({ intro }))).toEqual([INTRO])
  })

  it.each([
    ['that is a text', 'Acme GmbH', ['"site.operator" must be an object.']],
    ['that is null', null, ['"site.operator" must be an object.']],
    ['that is a list', [{ name: 'Acme GmbH' }], ['"site.operator" must be an object.']],
    ['without a name', { href: 'https://acme.example' }, ['"site.operator.name" is missing.']],
    ['with a member nobody names', { name: 'Acme GmbH', email: 'ops@acme.example' }, ['"site.operator.email" is not a setting.']],
    [
      'without a name and with a member nobody names',
      { url: 'https://acme.example' },
      ['"site.operator.name" is missing.', '"site.operator.url" is not a setting.'],
    ],
    ['whose name is not a text', { name: 7 }, [OPERATOR_NAME]],
    ['whose name is left undefined', { name: undefined }, [OPERATOR_NAME]],
    ['whose name is empty', { name: '' }, [OPERATOR_NAME]],
    ['whose name has 65 characters', { name: 'a'.repeat(65) }, [OPERATOR_NAME]],
    ['whose name has a line feed', { name: 'Acme\nGmbH' }, [OPERATOR_NAME]],
    ['whose name has a control of the second block', { name: 'Acme\u0085GmbH' }, [OPERATOR_NAME]],
    ['whose address is plain http', { name: 'Acme GmbH', href: 'http://acme.example' }, [OPERATOR_HREF]],
    ['whose address is no address', { name: 'Acme GmbH', href: 'acme.example' }, [OPERATOR_HREF]],
    ['whose address is a path', { name: 'Acme GmbH', href: '/-/about' }, [OPERATOR_HREF]],
    ['whose address is a script', { name: 'Acme GmbH', href: 'javascript:alert(1)' }, [OPERATOR_HREF]],
    ['whose address is a mail address', { name: 'Acme GmbH', href: 'mailto:ops@acme.example' }, [OPERATOR_HREF]],
    ['whose address is not a text', { name: 'Acme GmbH', href: 7 }, [OPERATOR_HREF]],
    ['whose address is null', { name: 'Acme GmbH', href: null }, [OPERATOR_HREF]],
    ['whose name and address are both wrong', { name: '', href: 'http://acme.example' }, [OPERATOR_NAME, OPERATOR_HREF]],
  ] as [string, unknown, string[]][])('refuses an operator %s', (_name, operator, lines) => {
    expect(settingsProblems(siteWith({ operator }))).toEqual(lines)
  })

  it('names what is wrong with a site in the order of its name, its links, its robots, its intro and its operator', () => {
    expect(settingsProblems(settingsWith({ site: { name: 'Acmé', links: 'none', robots: 1, intro: '', operator: { name: '' } } }))).toEqual(
      [
        '"site.name" must be 1 to 64 characters from space to "~", without \'"\' or "\\".',
        '"site.links" must be a list of 0 to 8 entries.',
        '"site.robots" must be a text of at most 4,096 bytes.',
        INTRO,
        OPERATOR_NAME,
      ]
    )
  })

  it('checks nothing of an intro and an operator while the site has a member nobody names', () => {
    expect(settingsProblems(siteWith({ intro: '', operator: 'Acme GmbH', about: 'x' }))).toEqual(['"site.about" is not a setting.'])
  })

  it('leaves the variables unchecked while the providers are wrong', () => {
    expect(settingsProblems(settingsWith({ signIn: [{ ...PROVIDER, name: 'X', variable: 'bad' }] }))).toEqual([
      '"signIn[0].name" must be a lower-case letter, then up to 15 lower-case letters, digits and hyphens.',
    ])
  })

  it('leaves the names unchecked for uniqueness while a hook secret is wrong', () => {
    expect(settingsProblems(settingsWith({ hookSecrets: [{ name: 'ci', variable: 'FORGE_A', extra: 1 }] }))).toEqual([
      '"hookSecrets[0].extra" is not a setting.',
    ])
  })

  it('checks nothing more of outbound settings that are not lists', () => {
    expect(settingsProblems(settingsWith({ outbound: 'https://github.com', credentials: [] }))).toEqual([
      '"outbound" must be a list of 0 to 20 entries.',
    ])
  })
})

describe('the settings read with their defaults', () => {
  it('reads the tenant, the prefix and every limit as given', () => {
    expect({ tenant: tenantOf(FULL), prefix: tokenPrefixOf(FULL), limits: limitsOf(FULL) }).toEqual({
      tenant: 'acme',
      prefix: 'acme_',
      limits: expect.objectContaining({ repositories: 100000, profileIdleDays: 30, backupMonths: 0, hooks: 10 }),
    })
  })

  it('reads the defaults where the settings name nothing', () => {
    expect({ tenant: tenantOf(SETTINGS), prefix: tokenPrefixOf(SETTINGS), limits: limitsOf(SETTINGS) }).toEqual({
      tenant: 'forge',
      prefix: 'forge_',
      limits: {
        repositories: 1000,
        profiles: 10000,
        collaborators: 100,
        hooks: 10,
        tokens: 20,
        tokenDays: 366,
        profileIdleDays: 180,
        trashDays: 30,
        backupDays: 30,
        backupMonths: 12,
      },
    })
  })
})
