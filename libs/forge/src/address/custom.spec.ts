import type { WebAddresses } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { customAddresses } from './custom'

const BASE = 'https://code.example.com/team/app'

const MEMBERS = ['clone', 'commit', 'compare', 'file', 'directory', 'raw', 'issue', 'newIssue', 'changeRequest', 'read'] as const

/**
 * Calls every member of a repository's addresses once, with an argument of the shape the member takes.
 *
 * @param addresses - The addresses under test.
 * @returns What each member answered, by its name.
 */
function everyAnswer(addresses: WebAddresses): Record<string, unknown> {
  const revision = { kind: 'default' } as const
  return {
    clone: addresses.clone(),
    commit: addresses.commit('4f2a9c1'),
    compare: addresses.compare(revision, revision),
    file: addresses.file({ revision, path: 'README.md' }),
    directory: addresses.directory({ revision, path: 'docs' }),
    raw: addresses.raw({ revision, path: 'README.md' }),
    issue: addresses.issue('7'),
    newIssue: addresses.newIssue(),
    changeRequest: addresses.changeRequest('9'),
    read: addresses.read(`${BASE}/files/README.md`),
  }
}

describe('customAddresses', () => {
  it('describes the host as custom, with the origin and the path read from the home address', () => {
    expect(customAddresses({ base: BASE }, {}).repository).toEqual({
      host: { kind: 'custom', origin: 'https://code.example.com', numbering: 'none' },
      path: 'team/app',
      base: BASE,
    })
  })

  it('keeps the numbering a caller gives', () => {
    expect(customAddresses({ base: BASE, numbering: 'separate' }, {}).repository.host.numbering).toBe('separate')
  })

  it('reads a path without the slash a home address ends with', () => {
    expect(customAddresses({ base: `${BASE}/` }, {}).repository.path).toBe('team/app')
  })

  it('reads an empty path from a home address that is an origin alone', () => {
    expect(customAddresses({ base: 'https://code.example.com' }, {}).repository).toEqual(
      expect.objectContaining({ host: expect.objectContaining({ origin: 'https://code.example.com' }), path: '' })
    )
  })

  it('takes text that is no address for the origin, with an empty path', () => {
    expect(customAddresses({ base: 'team/app' }, {}).repository).toEqual(
      expect.objectContaining({ host: expect.objectContaining({ origin: 'team/app' }), path: '' })
    )
  })

  it('answers null from every member without a formatter', () => {
    expect(everyAnswer(customAddresses({ base: BASE }, {}))).toEqual(Object.fromEntries(MEMBERS.map((member) => [member, null])))
  })

  it('answers what each formatter writes', () => {
    const formatters = Object.fromEntries(MEMBERS.map((member) => [member, () => `${BASE}/${member}`]))
    expect(everyAnswer(customAddresses({ base: BASE }, formatters))).toEqual(
      Object.fromEntries(MEMBERS.map((member) => [member, `${BASE}/${member}`]))
    )
  })

  it('hands a formatter the arguments the member was called with', () => {
    const addresses = customAddresses({ base: BASE }, { compare: (from, to) => `${BASE}/diff/${from.kind}/${to.kind}` })
    expect(addresses.compare({ kind: 'commit', id: 'a1' }, { kind: 'tag', name: 'v2' })).toBe(`${BASE}/diff/commit/tag`)
  })

  it('answers frozen addresses of a frozen repository', () => {
    const addresses = customAddresses({ base: BASE }, {})
    expect([addresses, addresses.repository, addresses.repository.host].filter((value) => !Object.isFrozen(value))).toEqual([])
  })
})
