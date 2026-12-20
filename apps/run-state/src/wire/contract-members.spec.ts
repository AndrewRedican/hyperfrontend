import type { RunPlan } from '@hyperfrontend/forge/runs'
import { describe, expect, it } from '@hyperfrontend/testing'
import {
  CHANGE_HEADER,
  COMMIT,
  END,
  ended,
  endedPhase,
  endedTask,
  NOW,
  OTHER_COMMIT,
  PLAN,
  RUN_PAGES,
  running,
  runningPhase,
  TREE,
} from '../__test-utils__/documents'
import { endOf, headerOf, legReportOf, phaseReportOf, planOf, taskReportOf } from './contract-members'

/**
 * Adds a member the contract does not name to a document.
 *
 * @param value - The document.
 * @returns The document with the member.
 */
function extra<Value extends object>(value: Value): Value {
  return { ...value, extra: 'kept nowhere' }
}

/** What a plan or a leg stood on. */
const TESTED = { tree: TREE, head: COMMIT, base: OTHER_COMMIT, merge: null }

/** Where an inherited task ran. */
const ORIGIN = {
  ref: { host: 'ci', run: '7', attempt: 1 },
  commit: COMMIT,
  url: `${RUN_PAGES}7`,
  tree: TREE,
  node: 'v24.11.0',
  endedAt: NOW,
}

/** A reason a task is in a plan. */
const REASON = { rule: 'changed', file: 'src/a.ts', path: ['lib-a', 'lib-b'], message: 'a source file changed' }

/** A plan that holds every kind of member. */
const FULL: RunPlan = {
  ...PLAN,
  tested: TESTED,
  chains: [
    {
      project: '@acme/forge',
      leg: 'linux',
      order: 0,
      tasks: [
        {
          id: 'forge:test',
          target: 'test',
          needs: ['forge:build'],
          weight: 'heavy',
          reasons: [REASON],
          reasonsOmitted: 2,
          inherited: ORIGIN,
        },
      ],
    },
  ],
  skipped: [{ task: 'forge:e2e', reasons: [REASON], reasonsOmitted: 0 }],
}

describe('the members of the contract', () => {
  it('copies a plan at every depth without a member the contract does not name', () => {
    const written = {
      ...extra(FULL),
      tested: extra(TESTED),
      chains: FULL.chains.map((chain) =>
        extra({
          ...chain,
          tasks: chain.tasks.map((task) =>
            extra({ ...task, reasons: [extra(REASON)], inherited: extra({ ...ORIGIN, ref: extra(ORIGIN.ref) }) })
          ),
        })
      ),
      skipped: FULL.skipped.map((skipped) => extra({ ...skipped, reasons: [extra(REASON)] })),
    }
    expect(planOf(written)).toStrictEqual(FULL)
  })

  it('copies a header without a member the contract does not name', () => {
    expect(headerOf(extra({ ...CHANGE_HEADER, change: extra({ id: '218', title: 'x' }) }))).toStrictEqual({
      ...CHANGE_HEADER,
      change: { id: '218', title: 'x' },
    })
  })

  it('copies a leg that ended with what it stood on', () => {
    expect(legReportOf(extra({ ...ended('linux'), tested: extra(TESTED) }))).toStrictEqual({ ...ended('linux'), tested: TESTED })
  })

  it('copies an inherited task with an origin that ran on no CI host', () => {
    const report = { ...endedTask('forge:test'), inherited: { ...ORIGIN, ref: null } }
    expect(taskReportOf(extra(report))).toStrictEqual(report)
  })

  it("copies a test task's coverage with its counts' members alone", () => {
    const count = { covered: 9, total: 10 }
    const report = { ...endedTask('forge:test'), coverage: { lines: count, branches: count, functions: count } }
    expect(taskReportOf(extra({ ...report, coverage: extra({ ...report.coverage, lines: extra(count) }) }))).toStrictEqual(report)
  })

  it('keeps a coverage of null apart from none', () => {
    expect([taskReportOf({ ...endedTask('forge:test'), coverage: null }), taskReportOf(endedTask('forge:test'))]).toStrictEqual([
      { ...endedTask('forge:test'), coverage: null },
      endedTask('forge:test'),
    ])
  })

  it("copies an end with the host's word for each leg", () => {
    expect(endOf(extra(END))).toStrictEqual(END)
  })

  it("copies a change request's branch", () => {
    const change = { id: '218', title: 'x', branch: 'count-reads' }
    expect(headerOf({ ...CHANGE_HEADER, change: extra(change) }).change).toStrictEqual(change)
  })

  it("keeps a change request's branch of null apart from none", () => {
    expect([
      headerOf({ ...CHANGE_HEADER, change: { id: '218', title: 'x', branch: null } }).change,
      headerOf({ ...CHANGE_HEADER, change: { id: '218', title: 'x' } }).change,
    ]).toStrictEqual([
      { id: '218', title: 'x', branch: null },
      { id: '218', title: 'x' },
    ])
  })

  it.each([
    ['a leg that ended', ended('linux'), legReportOf],
    ['a leg that started', running('linux'), legReportOf],
    ['a phase that ended', endedPhase('plan'), phaseReportOf],
    ['a phase that started', runningPhase('plan'), phaseReportOf],
  ] as [string, object, (report: never) => unknown][])("copies the address of the job's page of %s", (_title, report, copy) => {
    const sent = { ...report, url: `${RUN_PAGES}8127/job/5` }
    expect(copy(extra(sent) as never)).toStrictEqual(sent)
  })

  it.each([
    ['a leg', ended('linux'), legReportOf],
    ['a phase', endedPhase('plan'), phaseReportOf],
  ] as [string, object, (report: never) => unknown][])('keeps the page of %s of null apart from none', (_title, report, copy) => {
    expect([copy({ ...report, url: null } as never), copy(report as never)]).toStrictEqual([{ ...report, url: null }, report])
  })

  it('copies the tests that passed close to their limit with their members alone', () => {
    const entry = { file: 'src/a.spec.ts', test: 'reads', durationMs: 280000, limitMs: 300000 }
    const report = { ...endedTask('forge:test'), nearLimit: [entry] }
    expect(taskReportOf(extra({ ...report, nearLimit: [extra(entry)] }))).toStrictEqual(report)
  })

  it('keeps a near-limit list of null apart from none', () => {
    expect([taskReportOf({ ...endedTask('forge:test'), nearLimit: null }), taskReportOf(endedTask('forge:test'))]).toStrictEqual([
      { ...endedTask('forge:test'), nearLimit: null },
      endedTask('forge:test'),
    ])
  })
})
