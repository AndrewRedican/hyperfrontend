import { describe, expect, it } from '@hyperfrontend/testing'
import { ENDED_TASK, NOW, ORIGIN, TASKS, withMember } from './__test-utils__/documents'
import { RUN_BOUNDS } from './bounds'
import { checkWire } from './check'

describe('checkWire of task reports', () => {
  it.each([
    ['tasks', []],
    ['tasks', {}],
    ['tasks', undefined],
    ['tasks', Array.from({ length: RUN_BOUNDS.taskReports + 1 }, () => ENDED_TASK)],
    ['tasks[0]', 'lib-forge:lint'],
    ['tasks[0].state', 'queued'],
    ['tasks[0].state', undefined],
    ['tasks[0].id', 'lib forge:lint'],
    ['tasks[0].id', 7],
    ['tasks[0].startedAt', null],
    ['tasks[1].outcome', 'incomplete'],
    ['tasks[1].exitCode', 1.5],
    ['tasks[1].exitCode', '0'],
    ['tasks[1].detail', 'd'.repeat(513)],
    ['tasks[1].detail', 'line one\nline two'],
    ['tasks[1].startedAt', 'earlier'],
    ['tasks[1].endedAt', 1.5],
    ['tasks[1].inherited', true],
    ['tasks[1].inherited.tree', 'main'],
  ] as [string, unknown][])('refuses task reports whose %s is %j', (member, value) => {
    const tasks = member.startsWith('tasks[1].inherited.') ? withMember(TASKS, 'tasks[1].inherited', ORIGIN) : TASKS
    expect(checkWire('tasks', withMember(tasks, member, value))).toEqual({ code: 'invalid', member })
  })

  it.each([
    ['tasks', Array.from({ length: RUN_BOUNDS.taskReports }, () => ENDED_TASK)],
    ['tasks[1].outcome', 'skipped'],
    ['tasks[1].outcome', 'cancelled'],
    ['tasks[1].outcome', 'failure'],
    ['tasks[1].exitCode', null],
    ['tasks[1].exitCode', -1],
    ['tasks[1].detail', 'A task it needs did not succeed.'],
    ['tasks[1].startedAt', null],
    ['tasks[1].endedAt', null],
    ['tasks[1].inherited', ORIGIN],
  ] as [string, unknown][])('accepts task reports whose %s is %j', (member, value) => {
    expect(checkWire('tasks', withMember(TASKS, member, value))).toBeNull()
  })

  it('holds the times of every report to the window of a checker with a clock', () => {
    expect(
      checkWire('tasks', withMember(TASKS, 'tasks[1].endedAt', NOW + RUN_BOUNDS.aheadMs + 1), { now: NOW, attemptReceivedAt: NOW })
    ).toEqual({
      code: 'invalid',
      member: 'tasks[1].endedAt',
    })
  })
})
