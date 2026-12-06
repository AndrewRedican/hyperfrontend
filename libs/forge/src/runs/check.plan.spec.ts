import type { RunChain, RunPlan, RunTask } from './model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { NOW, ORIGIN, PLAN, RUN_PAGES, TASK, withMember } from './__test-utils__/documents'
import { RUN_BOUNDS } from './bounds'
import { checkWire } from './check'

const REASON = TASK.reasons[0]

/**
 * Builds a chain of many small tasks on one leg.
 *
 * @param leg - Where the chain runs.
 * @param tasks - How many of them the chain has.
 * @returns A chain of that many tasks.
 */
function chainOf(leg: string, tasks: number): RunChain {
  const task: RunTask = { id: 't', target: 'test', needs: [], weight: 'light', reasons: [], reasonsOmitted: 0, inherited: null }
  return { project: 'lib-many', leg, order: 0, tasks: Array.from({ length: tasks }, () => task) }
}

/**
 * Builds a plan of four legs from chains.
 *
 * @param chains - Everything the plan runs.
 * @returns A plan whose legs are `a` to `d`.
 */
function planOf(chains: readonly RunChain[]): RunPlan {
  return { ...PLAN, legs: ['a', 'b', 'c', 'd'], chains, skipped: [] }
}

describe('checkWire of a plan', () => {
  it.each([
    ['base', 'b'.repeat(256)],
    ['base', null],
    ['head', 7],
    ['mode', 'everything'],
    ['main', 'false'],
    ['legs', 'linux'],
    ['legs', ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i']],
    ['legs[1]', 'Windows'],
    ['chains', {}],
    ['chains[0]', null],
    ['chains[0].project', 'lib forge'],
    ['chains[0].project', 7],
    ['chains[0].leg', 'macos'],
    ['chains[0].leg', 'Linux'],
    ['chains[0].order', 1.5],
    ['chains[0].order', '0'],
    ['chains[0].tasks', 'none'],
    ['chains[0].tasks[1]', 'lib-forge:lint'],
    ['chains[0].tasks[1].id', 'lib forge:lint'],
    ['chains[0].tasks[1].id', ''],
    ['chains[0].tasks[1].id', `t${'x'.repeat(160)}`],
    ['chains[0].tasks[1].target', 't'.repeat(65)],
    ['chains[0].tasks[1].target', 'unit test'],
    ['chains[0].tasks[1].needs', Array.from({ length: 65 }, () => 'a:b')],
    ['chains[0].tasks[1].needs[0]', 'a b'],
    ['chains[0].tasks[1].weight', 'medium'],
    ['chains[0].tasks[1].reasons', Array.from({ length: 6 }, () => REASON)],
    ['chains[0].tasks[1].reasons[0]', 'own-file'],
    ['chains[0].tasks[1].reasons[0].rule', 'r'.repeat(65)],
    ['chains[0].tasks[1].reasons[0].file', 'f'.repeat(513)],
    ['chains[0].tasks[1].reasons[0].path', Array.from({ length: 17 }, () => 'lib-forge')],
    ['chains[0].tasks[1].reasons[0].path[0]', 'p'.repeat(201)],
    ['chains[0].tasks[1].reasons[0].message', 'm'.repeat(513)],
    ['chains[0].tasks[1].reasons[0].message', 'two\nlines'],
    ['chains[0].tasks[1].reasonsOmitted', -1],
    ['chains[0].tasks[1].inherited', 'run 8001'],
    ['chains[0].tasks[0].inherited.ref', 'ci/8001/1'],
    ['chains[0].tasks[0].inherited.ref.host', 'git-hub'],
    ['chains[0].tasks[0].inherited.ref.host', 7],
    ['chains[0].tasks[0].inherited.ref.run', '80/01'],
    ['chains[0].tasks[0].inherited.ref.attempt', 0],
    ['chains[0].tasks[0].inherited.ref.attempt', 1000],
    ['chains[0].tasks[0].inherited.commit', 'main'],
    ['chains[0].tasks[0].inherited.url', 'ci.example.com/acme/app/runs/8001'],
    ['chains[0].tasks[0].inherited.tree', null],
    ['chains[0].tasks[0].inherited.node', 'node 24'],
    ['chains[0].tasks[0].inherited.endedAt', 'last week'],
    ['skipped', null],
    ['skipped[0]', 'lib-docs:build'],
    ['skipped[0].task', 'lib docs:build'],
    ['skipped[0].reasons', Array.from({ length: 6 }, () => REASON)],
    ['skipped[0].reasonsOmitted', 2.5],
    ['tested', 'tree'],
    ['tested.tree', 'main'],
  ] as [string, unknown][])('refuses a plan whose %s is %j', (member, value) => {
    expect(checkWire('plan', withMember(PLAN, member, value))).toEqual({ code: 'invalid', member })
  })

  it.each([
    ['head', 'feature/login'],
    ['mode', 'all'],
    ['main', true],
    ['legs', []],
    ['chains', []],
    ['chains[0].order', -3],
    ['chains[0].tasks', []],
    ['chains[0].tasks[1].needs', []],
    ['chains[0].tasks[1].reasons', []],
    ['chains[0].tasks[1].reasons[0].file', null],
    ['chains[0].tasks[0].inherited.ref', null],
    ['chains[0].tasks[0].inherited.commit', null],
    ['chains[0].tasks[0].inherited.url', null],
    ['skipped', []],
    ['tested', null],
  ] as [string, unknown][])('accepts a plan whose %s is %j', (member, value) => {
    const plan = member === 'legs' ? { ...PLAN, chains: [] } : PLAN
    expect(checkWire('plan', withMember(plan, member, value))).toBeNull()
  })

  it('refuses a plan that leaves out more tasks than a plan may', () => {
    const skipped = Array.from({ length: RUN_BOUNDS.skippedTasks + 1 }, () => ({ task: 'a:b', reasons: [], reasonsOmitted: 0 }))
    expect(checkWire('plan', { ...PLAN, skipped })).toEqual({ code: 'invalid', member: 'skipped' })
  })

  it('refuses a chain with more tasks than a leg may have', () => {
    expect(checkWire('plan', planOf([chainOf('a', RUN_BOUNDS.legTasks + 1)]))).toEqual({ code: 'invalid', member: 'chains[0].tasks' })
  })

  it('accepts as many tasks on every leg as a leg may have, where the plan stays under its own count', () => {
    expect(checkWire('plan', planOf(['a', 'b', 'c'].map((leg) => chainOf(leg, RUN_BOUNDS.legTasks))))).toBeNull()
  })

  it('refuses the chain that takes a leg over its count, counted across the chains of the leg', () => {
    expect(checkWire('plan', planOf([chainOf('a', RUN_BOUNDS.legTasks), chainOf('b', 1), chainOf('a', 1)]))).toEqual({
      code: 'invalid',
      member: 'chains[2].tasks',
    })
  })

  it('refuses the chain that takes the plan over its count, each leg within its own', () => {
    const chains = [...['a', 'b', 'c'].map((leg) => chainOf(leg, RUN_BOUNDS.legTasks)), chainOf('d', 1)]
    expect(checkWire('plan', planOf(chains))).toEqual({ code: 'invalid', member: 'chains[3].tasks' })
  })
})

describe('checkWire of a plan, with what a service knows', () => {
  const service = { now: NOW, attemptReceivedAt: NOW, runReceivedAt: NOW - 86400000, runPagePrefix: RUN_PAGES }

  const ended = 'chains[0].tasks[0].inherited.endedAt'

  it.each([
    ['seven days and an hour before the run', service.runReceivedAt - RUN_BOUNDS.originBehindMs, null],
    [
      'longer before the run than a proof stands',
      service.runReceivedAt - RUN_BOUNDS.originBehindMs - 1,
      { code: 'invalid', member: ended },
    ],
    ['five minutes ahead of the clock', NOW + RUN_BOUNDS.aheadMs, null],
    ['more than five minutes ahead of the clock', NOW + RUN_BOUNDS.aheadMs + 1, { code: 'invalid', member: ended }],
  ])('measures the end of an inherited task from when the run was first heard of: %s', (_title, endedAt, expected) => {
    expect(checkWire('plan', withMember(PLAN, ended, endedAt), service)).toEqual(expected)
  })

  it('measures the end of an inherited task from the clock where the run is not known', () => {
    expect(checkWire('plan', withMember(PLAN, ended, NOW - RUN_BOUNDS.originBehindMs - 1), { now: NOW })).toEqual({
      code: 'invalid',
      member: ended,
    })
  })

  it('holds the address of the run an inherited task ran in to the prefix of the repository', () => {
    expect(
      checkWire('plan', withMember(PLAN, 'chains[0].tasks[0].inherited.url', 'https://elsewhere.example.com/runs/1'), service)
    ).toEqual({
      code: 'invalid',
      member: 'chains[0].tasks[0].inherited.url',
    })
  })

  it("accepts the sample origin, three days old, which a day's window would refuse", () => {
    expect(checkWire('plan', { ...PLAN, chains: [{ ...PLAN.chains[0], tasks: [{ ...TASK, inherited: ORIGIN }] }] }, service)).toBeNull()
  })
})
