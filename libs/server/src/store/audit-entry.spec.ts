import type { AuditRecord } from './contract'
import { describe, expect, it } from '@hyperfrontend/testing'
import { auditFields, auditPage, auditReading, auditRecord, entryProblem, fieldsProblem, matchesReading, queryProblem } from './audit-entry'

const INVALID = 'store-argument-invalid'

const ACTOR = { issuer: 'https://id.example', subject: 'user-41', tenant: 'acme', credential: { kind: 'session', id: 'sid-7' } }

/**
 * Builds an entry that differs from a sound one in its actor.
 *
 * @param actor - The members to put over the sound actor.
 * @returns The entry.
 */
const withActor = (actor: Record<string, unknown>): unknown => ({ action: 'push', actor: { ...ACTOR, ...actor } })

/**
 * Builds an entry that differs from a sound one in its actor's credential.
 *
 * @param credential - The members to put over the sound credential.
 * @returns The entry.
 */
const withCredential = (credential: Record<string, unknown>): unknown => withActor({ credential: { ...ACTOR.credential, ...credential } })

/**
 * Builds a record of the tenant `acme`.
 *
 * @param place - Where the record stands in its log, from 1.
 * @param entry - What the record differs in from a bare `push`.
 * @param createdAt - The time of the append.
 * @returns A frozen record as a read gives it.
 */
const record = (place: number, entry: Record<string, unknown> = {}, createdAt = 1700000000000): AuditRecord =>
  auditRecord(place, 'acme', createdAt, auditFields({ action: 'push', actor: null, ...entry }))

const REFUSED: readonly (readonly [string, unknown])[] = [
  ['an entry that is no object', 'push'],
  ['an entry that is null', null],
  ['an entry that is an array', []],
  ['an action that is no text', { action: 7, actor: null }],
  ['an empty action', { action: '', actor: null }],
  ['an action with an upper-case letter', { action: 'Push', actor: null }],
  ['an action that ends in a joint', { action: 'release.', actor: null }],
  ['an action with two joints in a row', { action: 'release..put', actor: null }],
  ['an action of 65 characters', { action: 'a'.repeat(65), actor: null }],
  ['an actor left out', { action: 'push' }],
  ['an actor that is no object', { action: 'push', actor: 'user-41' }],
  ['an actor without a credential', withActor({ credential: undefined })],
  ['an actor whose credential is an array', withActor({ credential: [] })],
  ['an issuer with a space', withActor({ issuer: 'id example' })],
  ['an empty issuer', withActor({ issuer: '' })],
  ['an issuer of 513 characters', withActor({ issuer: 'i'.repeat(513) })],
  ['a subject that is no text', withActor({ subject: 41 })],
  ['a subject of 256 characters', withActor({ subject: 's'.repeat(256) })],
  ['an actor tenant of 129 characters', withActor({ tenant: 't'.repeat(129) })],
  ['a credential kind with an upper-case letter', withCredential({ kind: 'Session' })],
  ['a credential kind of 33 characters', withCredential({ kind: 'k'.repeat(33) })],
  ['an empty credential id', withCredential({ id: '' })],
  ['a credential id of 256 characters', withCredential({ id: 'c'.repeat(256) })],
  ['an empty via', withCredential({ via: '' })],
  ['a via of 65 characters', withCredential({ via: 'v'.repeat(65) })],
  ['a via that is no text', withCredential({ via: 7 })],
  ['an empty target', { action: 'push', actor: null, target: '' }],
  ['a target of 257 characters', { action: 'push', actor: null, target: 't'.repeat(257) }],
  ['a target with a line feed', { action: 'push', actor: null, target: 'two\nlines' }],
  ['a target that is no text', { action: 'push', actor: null, target: 7 }],
  ['a detail that is null', { action: 'push', actor: null, detail: null }],
  ['a detail that is an array', { action: 'push', actor: null, detail: [] }],
  [
    'a detail of 17 members',
    { action: 'push', actor: null, detail: Object.fromEntries('abcdefghijklmnopq'.split('').map((name) => [name, 1])) },
  ],
  ['a detail name with an upper-case letter', { action: 'push', actor: null, detail: { Count: 1 } }],
  ['a detail name of 33 characters', { action: 'push', actor: null, detail: { ['n'.repeat(33)]: 1 } }],
  ['a detail value of 257 units', { action: 'push', actor: null, detail: { note: 'n'.repeat(257) } }],
  ['a detail value that is not finite', { action: 'push', actor: null, detail: { count: Number.POSITIVE_INFINITY } }],
  ['a detail value that is NaN', { action: 'push', actor: null, detail: { count: Number.NaN } }],
  ['a nested detail', { action: 'push', actor: null, detail: { nested: { deeper: 1 } } }],
  ['a detail value that is null', { action: 'push', actor: null, detail: { nothing: null } }],
]

const ACCEPTED: readonly (readonly [string, unknown])[] = [
  ['a bare action with no actor', { action: 'push', actor: null }],
  ['an action of parts joined by each joint', { action: 'release.put_all-now', actor: null }],
  ['an action of 64 characters', { action: 'a'.repeat(64), actor: null }],
  ['an actor without a via', { action: 'push', actor: ACTOR }],
  ['a via that is null', withCredential({ via: null })],
  ['a via of 64 characters', withCredential({ via: 'v'.repeat(64) })],
  ['an issuer of 512 characters', withActor({ issuer: 'i'.repeat(512) })],
  [
    'a subject and a credential id of 255 characters',
    withActor({ subject: 's'.repeat(255), credential: { kind: 'session', id: 'c'.repeat(255) } }),
  ],
  ['an actor tenant of 128 characters', withActor({ tenant: 't'.repeat(128) })],
  ['an actor with members a record drops', withActor({ roles: ['admin'] })],
  ['a target that is null', { action: 'push', actor: null, target: null }],
  ['a target of 256 characters with spaces', { action: 'push', actor: null, target: `a b${'t'.repeat(253)}` }],
  [
    'a detail of 16 members',
    { action: 'push', actor: null, detail: Object.fromEntries('abcdefghijklmnop'.split('').map((name) => [name, 1])) },
  ],
  [
    'a detail of a string of 256 units, a number and a boolean',
    { action: 'push', actor: null, detail: { note: 'n'.repeat(256), count: -1.5, sent: false } },
  ],
  ['a detail name of 32 characters', { action: 'push', actor: null, detail: { [`n${'_'.repeat(31)}`]: 1 } }],
]

// note: Entries whose four fields are sound and which hold a member no entry has.
const WITH_UNKNOWN_MEMBERS: readonly (readonly [string, unknown])[] = [
  ['a member no entry has', { action: 'push', actor: null, details: { count: 1 } }],
  ['a member no entry has, set to undefined', { action: 'push', actor: null, tenant: undefined }],
  ['the members of a stored line', { action: 'push', actor: null, sequence: 3, createdAt: 1700000000000 }],
]

describe('fieldsProblem', () => {
  it.each(REFUSED)('refuses %s', (_name, holder) => {
    expect(fieldsProblem(holder)).toBe(INVALID)
  })

  it.each(ACCEPTED)('accepts %s', (_name, holder) => {
    expect(fieldsProblem(holder)).toBeNull()
  })

  it.each(WITH_UNKNOWN_MEMBERS)('passes over %s', (_name, holder) => {
    expect(fieldsProblem(holder)).toBeNull()
  })
})

describe('entryProblem', () => {
  it.each(REFUSED)('refuses %s', (_name, entry) => {
    expect(entryProblem(entry)).toBe(INVALID)
  })

  it.each(ACCEPTED)('accepts %s', (_name, entry) => {
    expect(entryProblem(entry)).toBeNull()
  })

  it.each(WITH_UNKNOWN_MEMBERS)('refuses %s', (_name, entry) => {
    expect(entryProblem(entry)).toBe(INVALID)
  })
})

describe('auditFields', () => {
  it('keeps a via that was given', () => {
    expect(
      auditFields({ action: 'push', actor: { ...ACTOR, credential: { ...ACTOR.credential, via: 'gateway-1' } } }).actor?.credential
    ).toEqual({
      kind: 'session',
      id: 'sid-7',
      via: 'gateway-1',
    })
  })

  it.each([[null], [undefined]])('reads a via of %s as null', (via) => {
    expect(auditFields({ action: 'push', actor: { ...ACTOR, credential: { ...ACTOR.credential, via } } }).actor?.credential.via).toBeNull()
  })

  it('reads an omitted target and an omitted detail as null and empty', () => {
    expect(auditFields({ action: 'push', actor: null })).toEqual({ action: 'push', actor: null, target: null, detail: {} })
  })

  it('shares nothing with the entry', () => {
    const detail = { count: 1 }
    expect(auditFields({ action: 'push', actor: null, detail }).detail).not.toBe(detail)
  })
})

describe('queryProblem', () => {
  it('accepts no query', () => {
    expect(queryProblem(undefined)).toBeNull()
  })

  it('accepts a query with none of its members', () => {
    expect(queryProblem({})).toBeNull()
  })

  it('accepts a query with every filter', () => {
    expect(
      queryProblem({
        limit: 200,
        after: '12',
        from: 0,
        to: 1700000000000,
        action: 'push',
        target: 'clock',
        actor: { issuer: 'i', subject: 's' },
      })
    ).toBeNull()
  })

  it.each([[null], ['after'], [[]]])('refuses the query %s', (query) => {
    expect(queryProblem(query)).toBe(INVALID)
  })

  it.each([
    ['a limit of 0', { limit: 0 }],
    ['both cursors', { after: '3', before: '1' }],
    ['a from below zero', { from: -1 }],
    ['a from that is no integer', { from: 1.5 }],
    ['a to beyond the safe integers', { to: Number.MAX_SAFE_INTEGER + 1 }],
    ['a to that is no number', { to: '1700000000000' }],
    ['an action that is no text', { action: 7 }],
    ['a target that is no text', { target: null }],
    ['an actor that is no object', { actor: 'user-41' }],
    ['an actor without an issuer', { actor: { subject: 'user-41' } }],
    ['an actor without a subject', { actor: { issuer: 'https://id.example' } }],
    ['a member no query has', { actions: 'push' }],
    ['a member no query has beside one it has', { limit: 10, since: 0 }],
    ['a member no query has, set to undefined', { cursor: undefined }],
    [
      'an actor with a member beside its issuer and subject',
      { actor: { issuer: 'https://id.example', subject: 'user-41', tenant: 'acme' } },
    ],
  ])('refuses %s', (_name, query) => {
    expect(queryProblem(query)).toBe(INVALID)
  })

  it.each([
    ['an after that is no place', { after: '0' }],
    ['a before that is no place', { before: 'abc' }],
    ['a cursor that is a number', { after: 3 }],
  ])('answers store-cursor-invalid for %s', (_name, query) => {
    expect(queryProblem(query)).toBe('store-cursor-invalid')
  })

  it('names a member no query has ahead of a bad cursor', () => {
    expect(queryProblem({ cursor: '3', after: '0' })).toBe(INVALID)
  })

  it('names a bad limit ahead of a bad cursor', () => {
    expect(queryProblem({ limit: 0, after: '0' })).toBe(INVALID)
  })
})

describe('auditReading', () => {
  it('fills in a query that names nothing', () => {
    expect(auditReading(undefined)).toEqual({
      limit: 50,
      after: null,
      before: null,
      from: null,
      to: null,
      action: null,
      target: null,
      actor: null,
    })
  })

  it('reads each cursor as a number and keeps each filter', () => {
    const actor = { issuer: 'https://id.example', subject: 'user-41' }
    expect([
      auditReading({ after: '12', limit: 5, from: 1, to: 2, action: 'push', target: 'clock', actor }),
      auditReading({ before: '999999999999999' }).before,
    ]).toEqual([{ limit: 5, after: 12, before: null, from: 1, to: 2, action: 'push', target: 'clock', actor }, 999999999999999])
  })
})

describe('matchesReading', () => {
  it('matches every record for a query without filters', () => {
    expect(matchesReading(record(1), auditReading({}))).toBe(true)
  })

  it.each([
    ['an action that differs', { action: 'release.put' }],
    ['a target that differs', { target: 'clock' }],
    ['an actor, for a record that has none', { actor: { issuer: ACTOR.issuer, subject: ACTOR.subject } }],
    ['a from after the record', { from: 1700000000001 }],
    ['a to at the record', { to: 1700000000000 }],
  ])('refuses a record by %s', (_name, query) => {
    expect(matchesReading(record(1), auditReading(query))).toBe(false)
  })

  it.each([
    ['its action', { action: 'push' }],
    ['its target', { target: 'koi' }],
    ['its actor', { actor: { issuer: ACTOR.issuer, subject: ACTOR.subject } }],
    ['a from at the record', { from: 1700000000000 }],
    ['a to after the record', { to: 1700000000001 }],
  ])('matches a record by %s', (_name, query) => {
    expect(matchesReading(record(1, { actor: ACTOR, target: 'koi' }), auditReading(query))).toBe(true)
  })

  it.each([
    ['another issuer', { issuer: 'https://other.example', subject: ACTOR.subject }],
    ['another subject', { issuer: ACTOR.issuer, subject: 'user-42' }],
  ])('refuses a record whose actor has %s', (_name, actor) => {
    expect(matchesReading(record(1, { actor: ACTOR }), auditReading({ actor }))).toBe(false)
  })
})

describe('auditPage', () => {
  const records = [1, 2, 3, 4, 5, 6].map((place) => record(place, { target: place % 2 === 0 ? 'even' : 'odd' }, 1700000000000 + place))
  const read = (query: Parameters<typeof auditReading>[0], oldest = 1): ReturnType<typeof auditPage> =>
    auditPage(auditReading(query), oldest, 6, (place) => records[place - 1])
  const ids = (page: ReturnType<typeof auditPage>): string[] => page.data.map((entry) => entry.id)

  it('answers an empty page for a log that holds nothing', () => {
    expect(auditPage(auditReading(undefined), 1, 0, () => records[0])).toEqual({ data: [] })
  })

  it('names the oldest record of a full page as after, and the newest as before', () => {
    const page = read({ limit: 2 })
    expect({ ids: ids(page), after: page.after, before: page.before }).toEqual({ ids: ['6', '5'], after: '5', before: '6' })
  })

  it('names no after on a page that reaches the oldest record held', () => {
    const page = read({ limit: 2 }, 5)
    expect({ ids: ids(page), after: page.after }).toEqual({ ids: ['6', '5'], after: undefined })
  })

  it('names after on a page read upwards when an older record matches', () => {
    const page = read({ before: '2', limit: 2 })
    expect({ ids: ids(page), after: page.after, before: page.before }).toEqual({ ids: ['4', '3'], after: '3', before: '4' })
  })

  it('names no after on a page read upwards when no older record matches', () => {
    const page = read({ before: '2', limit: 2, target: 'odd', from: 1700000000003 })
    expect({ ids: ids(page), after: page.after }).toEqual({ ids: ['5', '3'], after: undefined })
  })

  it('looks for an older match of a page read upwards no further than the newest record', () => {
    expect(ids(read({ before: '999' }))).toEqual([])
  })

  it('walks past records that do not match until the page is full', () => {
    const page = read({ target: 'odd', limit: 2 })
    expect({ ids: ids(page), after: page.after }).toEqual({ ids: ['5', '3'], after: '3' })
  })

  it('reads no record for a from at or above the to', () => {
    let reads = 0
    const page = auditPage(auditReading({ from: 5, to: 5 }), 1, 6, (place) => {
      reads += 1
      return records[place - 1]
    })
    expect({ page, reads }).toEqual({ page: { data: [] }, reads: 0 })
  })

  it('freezes the page and its list', () => {
    const page = read({})
    expect([Object.isFrozen(page), Object.isFrozen(page.data)]).toEqual([true, true])
  })
})
