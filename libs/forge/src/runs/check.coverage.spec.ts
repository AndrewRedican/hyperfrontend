import { describe, expect, it } from '@hyperfrontend/testing'
import { TASKS, withMember } from './__test-utils__/documents'
import { checkWire } from './check'

// note: totals a test task may carry, every count inside its bounds
const TOTALS = {
  lines: { covered: 98, total: 100 },
  branches: { covered: 40, total: 50 },
  functions: { covered: 0, total: 0 },
}

describe('checkWire of the coverage an ended task carries', () => {
  it.each([
    ['tasks[1].coverage', TOTALS],
    ['tasks[1].coverage', null],
    ['tasks[1].coverage', undefined],
    ['tasks[1].coverage', { ...TOTALS, lines: { covered: 2147483647, total: 2147483647 } }],
    ['tasks[1].coverage', { ...TOTALS, statements: { covered: 1, total: 1 } }],
  ] as [string, unknown][])('accepts task reports whose %s is %j', (member, value) => {
    expect(checkWire('tasks', withMember(TASKS, member, value))).toBeNull()
  })

  it.each([
    ['tasks[1].coverage', 'lines: 98%', 'tasks[1].coverage'],
    ['tasks[1].coverage', [], 'tasks[1].coverage'],
    ['tasks[1].coverage', { lines: TOTALS.lines, branches: TOTALS.branches }, 'tasks[1].coverage.functions'],
    ['tasks[1].coverage', { ...TOTALS, lines: 98 }, 'tasks[1].coverage.lines'],
    ['tasks[1].coverage', { ...TOTALS, lines: { covered: 98 } }, 'tasks[1].coverage.lines.total'],
    ['tasks[1].coverage', { ...TOTALS, branches: { covered: -1, total: 1 } }, 'tasks[1].coverage.branches.covered'],
    ['tasks[1].coverage', { ...TOTALS, branches: { covered: 1.5, total: 2 } }, 'tasks[1].coverage.branches.covered'],
    ['tasks[1].coverage', { ...TOTALS, functions: { covered: 0, total: 2147483648 } }, 'tasks[1].coverage.functions.total'],
    ['tasks[1].coverage', { ...TOTALS, functions: { covered: 0, total: '3' } }, 'tasks[1].coverage.functions.total'],
    ['tasks[1].coverage', { ...TOTALS, lines: { covered: 101, total: 100 } }, 'tasks[1].coverage.lines.covered'],
  ] as [string, unknown, string][])('refuses task reports whose %s is %j', (member, value, failed) => {
    expect(checkWire('tasks', withMember(TASKS, member, value))).toEqual({ code: 'invalid', member: failed })
  })
})
