import type { WireKind } from './documents'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT, END, GRAPH, HEADER, LEG, NOW, PLAN, QUEUED, RUN_PAGES, TASKS, TREE, withMember } from './__test-utils__/documents'
import { RUN_BOUNDS } from './bounds'
import { checkWire } from './check'

const PHASE = { schema: 1, phase: 'version check', state: 'ended', outcome: 'failure', startedAt: null, endedAt: NOW }

const SAMPLES: readonly (readonly [WireKind, unknown])[] = [
  ['header', HEADER],
  ['plan', PLAN],
  ['leg', LEG],
  ['tasks', TASKS],
  ['phase', PHASE],
  ['end', END],
  ['graph', GRAPH],
  ['queued', QUEUED],
]

describe('checkWire', () => {
  it.each(SAMPLES)('finds nothing wrong with a %s that holds', (kind, document) => {
    expect(checkWire(kind, document)).toBeNull()
  })

  it.each(SAMPLES)('finds nothing wrong with a %s that holds, checked by a service', (kind, document) => {
    expect(
      checkWire(kind, document, { now: NOW, attemptReceivedAt: NOW, runReceivedAt: NOW, runPagePrefix: RUN_PAGES, bytes: 512 })
    ).toBeNull()
  })

  it.each(SAMPLES)('leaves alone a member a %s has beyond its own', (kind, document) => {
    expect(checkWire(kind, withMember(document, 'added', { later: true }))).toBeNull()
  })

  it.each([
    ['null', null],
    ['a text', '{"schema":1}'],
    ['a list', [HEADER]],
    ['nothing', undefined],
  ])('refuses %s as no document', (_title, value) => {
    expect(checkWire('header', value)).toEqual({ code: 'invalid', member: '' })
  })

  it('refuses a document without a schema as invalid', () => {
    expect(checkWire('header', withMember(HEADER, 'schema', undefined))).toEqual({ code: 'invalid', member: 'schema' })
  })

  it.each([[2], ['1'], [null]])('refuses a document written in the schema %j as one it does not know', (schema) => {
    expect(checkWire('header', withMember(HEADER, 'schema', schema))).toEqual({ code: 'schema-unknown', member: 'schema' })
  })

  it('answers a frozen problem', () => {
    expect(Object.isFrozen(checkWire('header', null))).toBe(true)
  })
})

describe('checkWire against a size', () => {
  it.each([
    ['header', RUN_BOUNDS.headerBytes],
    ['plan', RUN_BOUNDS.planBytes],
    ['leg', RUN_BOUNDS.legReportBytes],
    ['tasks', RUN_BOUNDS.taskReportsBytes],
    ['phase', RUN_BOUNDS.phaseReportBytes],
    ['end', RUN_BOUNDS.endBytes],
    ['graph', RUN_BOUNDS.graphBytes],
  ] as [WireKind, number][])('refuses a %s whose body arrived one byte over its %d', (kind, max) => {
    const document = SAMPLES.find(([of]) => of === kind)?.[1]
    expect({ at: checkWire(kind, document, { bytes: max }), over: checkWire(kind, document, { bytes: max + 1 }) }).toEqual({
      at: null,
      over: { code: 'too-large', member: null },
    })
  })

  it('measures a document nobody weighed by its JSON text, in bytes', () => {
    const filler = (characters: number): unknown => ({ ...GRAPH, body: 'é'.repeat(characters) })
    const empty = new TextEncoder().encode(JSON.stringify(filler(0))).length
    const fits = (RUN_BOUNDS.graphBytes - empty) / 2
    expect({ at: checkWire('graph', filler(fits)), over: checkWire('graph', filler(fits + 1)) }).toEqual({
      at: null,
      over: { code: 'too-large', member: null },
    })
  })

  it('refuses a document over its size before it reads a member', () => {
    expect(checkWire('header', withMember(HEADER, 'commit', 'x'.repeat(RUN_BOUNDS.headerBytes)))).toEqual({
      code: 'too-large',
      member: null,
    })
  })
})

describe('checkWire of a header', () => {
  it.each([
    ['commit', 'abc1234'],
    ['commit', COMMIT.toUpperCase()],
    ['commit', `${COMMIT}0`],
    ['commit', 7],
    ['ref', 'r'.repeat(256)],
    ['ref', 'refs/heads/\nmain'],
    ['ref', 'refs/heads/\u0085main'],
    ['ref', 7],
    ['trigger', 'pull_request'],
    ['change', '218'],
    ['change', ['218']],
    ['change.id', 'refs/pull/218'],
    ['change.id', 218],
    ['change.title', 't'.repeat(257)],
    ['merges.id', ''],
    ['actor', 'a'.repeat(129)],
    ['title', 't'.repeat(257)],
    ['title', 'a\u007fb'],
    ['url', 'http://ci.example.com/acme/app/runs/8127'],
    ['url', `https://ci.example.com/${'r'.repeat(240)}`],
    ['url', 'https://ci.example.com/acme/app/runs/8 127'],
    ['url', 8127],
    ['sequence', -1],
    ['sequence', 1.5],
    ['sequence', '412'],
    ['startedAt', 1.5],
    ['startedAt', '2026-12-06'],
    ['startedAt', undefined],
  ] as [string, unknown][])('refuses a header whose %s is %j', (member, value) => {
    const merged = member.startsWith('merges') ? withMember(HEADER, 'merges', { id: '217', title: null }) : HEADER
    expect(checkWire('header', withMember(merged, member, value))).toEqual({ code: 'invalid', member })
  })

  it.each([
    ['ref', 'refs/heads/main'],
    ['change', null],
    ['change.title', null],
    ['merges', { id: '217', title: 'Earlier work' }],
    ['actor', null],
    ['title', null],
    ['title', ''],
    ['url', null],
    ['sequence', null],
    ['sequence', 0],
    ['commit', TREE],
  ] as [string, unknown][])('accepts a header whose %s is %j', (member, value) => {
    expect(checkWire('header', withMember(HEADER, member, value))).toBeNull()
  })
})

describe('checkWire with what a service knows', () => {
  it("holds the address of a run's page to the prefix of the repository", () => {
    expect(checkWire('header', withMember(HEADER, 'url', 'https://ci.example.com/other/app/runs/1'), { runPagePrefix: RUN_PAGES })).toEqual(
      {
        code: 'invalid',
        member: 'url',
      }
    )
  })

  it.each([
    ['five minutes ahead of the clock', NOW + RUN_BOUNDS.aheadMs, null],
    ['more than five minutes ahead of the clock', NOW + RUN_BOUNDS.aheadMs + 1, { code: 'invalid', member: 'startedAt' }],
    ['a day before the clock', NOW - RUN_BOUNDS.behindMs, null],
    ['more than a day before the clock', NOW - RUN_BOUNDS.behindMs - 1, { code: 'invalid', member: 'startedAt' }],
  ])('measures a time of the write that opens an attempt from the clock: %s', (_title, startedAt, expected) => {
    expect(checkWire('header', { ...HEADER, startedAt }, { now: NOW })).toEqual(expected)
  })

  it.each([
    ['a day before the attempt', NOW - 3600000 - RUN_BOUNDS.behindMs, null],
    ['more than a day before the attempt', NOW - 3600000 - RUN_BOUNDS.behindMs - 1, { code: 'invalid', member: 'startedAt' }],
  ])('measures a time of a later write from when the attempt was first heard of: %s', (_title, startedAt, expected) => {
    expect(checkWire('leg', { ...LEG, startedAt }, { now: NOW, attemptReceivedAt: NOW - 3600000 })).toEqual(expected)
  })

  it('holds no time to a window without a clock', () => {
    expect(checkWire('header', { ...HEADER, startedAt: 0 }, { attemptReceivedAt: NOW, runReceivedAt: NOW })).toBeNull()
  })
})

describe('checkWire of a leg report, a phase report, an end and a graph', () => {
  it.each([
    ['state', 'queued'],
    ['state', 7],
    ['state', 'constructor'],
    ['leg', 'Linux'],
    ['leg', 7],
    ['startedAt', null],
    ['endedAt', null],
    ['complete', 'yes'],
    ['node', '24.11.0'],
    ['node', `v24.11.0-${'n'.repeat(60)}`],
    ['node', 24],
    ['tested', 'tree'],
    ['tested.tree', 'HEAD'],
    ['tested.head', 'main'],
    ['tested.base', ''],
    ['tested.merge', 7],
  ] as [string, unknown][])('refuses a leg report whose %s is %j', (member, value) => {
    expect(checkWire('leg', withMember(LEG, member, value))).toEqual({ code: 'invalid', member })
  })

  it('accepts a leg report that only says the leg started', () => {
    expect(checkWire('leg', { schema: 1, leg: 'linux', state: 'running', startedAt: NOW, node: 'v18.0.0', tested: null })).toBeNull()
  })

  it('refuses a running leg report without the release it runs on', () => {
    expect(checkWire('leg', { schema: 1, leg: 'linux', state: 'running', startedAt: NOW, tested: null })).toEqual({
      code: 'invalid',
      member: 'node',
    })
  })

  it.each([
    ['state', 'done'],
    ['phase', ''],
    ['phase', 'tag\n'],
    ['phase', 7],
    ['outcome', 'skipped'],
    ['startedAt', 'earlier'],
    ['endedAt', null],
  ] as [string, unknown][])('refuses a phase report whose %s is %j', (member, value) => {
    expect(checkWire('phase', withMember(PHASE, member, value))).toEqual({ code: 'invalid', member })
  })

  it('accepts a phase report that only says the phase started', () => {
    expect(checkWire('phase', { schema: 1, phase: 'plan', state: 'running', startedAt: NOW })).toBeNull()
  })

  it('refuses a running phase report without its start', () => {
    expect(checkWire('phase', { schema: 1, phase: 'plan', state: 'running' })).toEqual({ code: 'invalid', member: 'startedAt' })
  })

  it.each([
    ['outcome', 'incomplete'],
    ['legs', ['linux']],
    ['legs', 'linux'],
    ['legs', Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`leg-${index}`, 'success']))],
    ['legs.linux', 'skipped'],
    ['legs.Linux', 'success'],
  ] as [string, unknown][])('refuses an end whose %s is %j', (member, value) => {
    expect(checkWire('end', withMember(END, member, value))).toEqual({ code: 'invalid', member })
  })

  it.each([[null], [{}]])('accepts an end whose legs are %j', (legs) => {
    expect(checkWire('end', { ...END, legs })).toBeNull()
  })

  it.each([
    ['commit', 'HEAD'],
    ['generatedAt', '2026-12-06T00:00:00Z'],
    ['body', undefined],
  ] as [string, unknown][])('refuses a graph whose %s is %j', (member, value) => {
    expect(checkWire('graph', withMember(GRAPH, member, value))).toEqual({ code: 'invalid', member })
  })

  it.each([[null], [0], ['text'], [[]]])('accepts a graph whose body is %j, which nobody here looks inside', (body) => {
    expect(checkWire('graph', { ...GRAPH, body })).toBeNull()
  })
})
