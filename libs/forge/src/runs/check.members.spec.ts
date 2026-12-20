import { describe, expect, it } from '@hyperfrontend/testing'
import { HEADER, LEG, NOW, RUN_PAGES, TASKS, withMember } from './__test-utils__/documents'
import { RUN_BOUNDS } from './bounds'
import { checkWire } from './check'

const JOB = `${RUN_PAGES}8127/job/5512`

const RUNNING_LEG = { schema: 1, leg: 'linux', state: 'running', startedAt: NOW, node: 'v24.11.0', tested: null }

const PHASE = { schema: 1, phase: 'plan', state: 'ended', outcome: 'success', startedAt: NOW, endedAt: NOW + 1000 }

const RUNNING_PHASE = { schema: 1, phase: 'plan', state: 'running', startedAt: NOW }

const ENTRY = { file: 'src/pack.spec.ts', test: 'packs the tarball', durationMs: 250000, limitMs: 300000 }

describe('checkWire of the branch of a change request', () => {
  it.each([
    ['change.branch', 'pack-outside'],
    ['change.branch', null],
    ['change.branch', undefined],
    ['change.branch', 'b'.repeat(255)],
    ['merges', { id: '217', title: null, branch: 'earlier-work' }],
  ] as [string, unknown][])('accepts a header whose %s is %j', (member, value) => {
    expect(checkWire('header', withMember(HEADER, member, value))).toBeNull()
  })

  it.each([
    ['change.branch', 'b'.repeat(256)],
    ['change.branch', 'pack\noutside'],
    ['change.branch', 7],
  ] as [string, unknown][])('refuses a header whose %s is %j', (member, value) => {
    expect(checkWire('header', withMember(HEADER, member, value))).toEqual({ code: 'invalid', member })
  })
})

describe("checkWire of the address of a job's page", () => {
  it.each([
    ['an ended leg', 'leg', LEG],
    ['a running leg', 'leg', RUNNING_LEG],
    ['an ended phase', 'phase', PHASE],
    ['a running phase', 'phase', RUNNING_PHASE],
  ] as [string, 'leg' | 'phase', unknown][])('accepts %s without one, with null and with one', (_title, kind, document) => {
    expect([undefined, null, JOB].map((url) => checkWire(kind, withMember(document, 'url', url), { runPagePrefix: RUN_PAGES }))).toEqual([
      null,
      null,
      null,
    ])
  })

  it.each([
    ['an ended leg', 'leg', LEG],
    ['a running leg', 'leg', RUNNING_LEG],
    ['an ended phase', 'phase', PHASE],
    ['a running phase', 'phase', RUNNING_PHASE],
  ] as [string, 'leg' | 'phase', unknown][])('refuses %s whose page is not below the run pages', (_title, kind, document) => {
    expect(
      checkWire(kind, withMember(document, 'url', 'https://ci.example.com/other/app/runs/1/job/2'), { runPagePrefix: RUN_PAGES })
    ).toEqual({
      code: 'invalid',
      member: 'url',
    })
  })

  it.each([['http://ci.example.com/job/2'], [7], ['']])('refuses a leg whose page is %j', (url) => {
    expect(checkWire('leg', withMember(LEG, 'url', url))).toEqual({ code: 'invalid', member: 'url' })
  })
})

describe('checkWire of the tests that passed close to their limit', () => {
  it.each([
    ['absent', undefined],
    ['null', null],
    ['empty', []],
    ['one entry', [ENTRY]],
    ['an entry naming no file and no test', [{ ...ENTRY, file: null, test: null }]],
    ['an entry of zeros', [{ ...ENTRY, durationMs: 0, limitMs: 0 }]],
    ['as many entries as the bound', Array.from({ length: RUN_BOUNDS.nearLimitEntries }, () => ENTRY)],
  ])('accepts task reports whose list is %s', (_title, value) => {
    expect(checkWire('tasks', withMember(TASKS, 'tasks[1].nearLimit', value))).toBeNull()
  })

  it.each([
    ['one entry over the bound', Array.from({ length: RUN_BOUNDS.nearLimitEntries + 1 }, () => ENTRY), 'tasks[1].nearLimit'],
    ['no list', ENTRY, 'tasks[1].nearLimit'],
    ['a file too long', [{ ...ENTRY, file: 'f'.repeat(513) }], 'tasks[1].nearLimit[0].file'],
    ['a test with a control character', [{ ...ENTRY, test: 'packs\u0007' }], 'tasks[1].nearLimit[0].test'],
    ['a negative duration', [{ ...ENTRY, durationMs: -1 }], 'tasks[1].nearLimit[0].durationMs'],
    ['a limit in fractions', [ENTRY, { ...ENTRY, limitMs: 1.5 }], 'tasks[1].nearLimit[1].limitMs'],
    ['an entry without its limit', [{ file: null, test: null, durationMs: 1 }], 'tasks[1].nearLimit[0].limitMs'],
  ] as [string, unknown, string][])('refuses task reports whose list has %s', (_title, value, failed) => {
    expect(checkWire('tasks', withMember(TASKS, 'tasks[1].nearLimit', value))).toEqual({ code: 'invalid', member: failed })
  })
})
