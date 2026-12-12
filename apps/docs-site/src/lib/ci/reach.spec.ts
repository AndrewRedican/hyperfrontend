import { describe, expect, it } from 'vitest'
import { fromRecord, planReason, sampleRecord, withReasons } from './__test-utils__/fixtures'
import { projectReach } from './reach'

const execution = fromRecord(sampleRecord())
const roots = new Map([
  ['lib-a', 'libs/a'],
  ['lib-b', 'libs/b'],
  ['e2e-lib-a', 'apps/e2e/a'],
  ['workspace', '.'],
])

describe('projectReach', () => {
  it('counts a changed input under the project root as its own change', () => {
    const reach = projectReach(withReasons(execution, { 'lib-a': [planReason('changed-input', 'libs/a/src/index.ts')] }), roots)
    expect(reach.get('lib-a')).toEqual({ reach: 'changed', why: 'changed-input of libs/a/src/index.ts', through: null })
  })

  it('reaches a project through the one owning the changed input it reads', () => {
    const reach = projectReach(withReasons(execution, { 'lib-b': [planReason('changed-input', 'libs/a/src/index.ts')] }), roots)
    expect(reach.get('lib-b')).toEqual(expect.objectContaining({ reach: 'reached', through: 'lib-a' }))
  })

  it('reaches a project through the workspace root for a file no other project owns', () => {
    const reach = projectReach(withReasons(execution, { 'lib-b': [planReason('global-config', 'tsconfig.base.json')] }), roots)
    expect(reach.get('lib-b')).toEqual(expect.objectContaining({ reach: 'reached', through: 'workspace' }))
  })

  it('names no project for a reason no file started', () => {
    const reach = projectReach(withReasons(execution, { 'lib-b': [planReason('dependent-task')] }), roots)
    expect(reach.get('lib-b')).toEqual(expect.objectContaining({ reach: 'reached', through: null }))
  })

  it.each(['registry-drift', 'pipeline-task', 'folded', 'full-plan'])('carries a project whose only reason is %s', (rule) => {
    expect(projectReach(withReasons(execution, { 'lib-b': [planReason(rule)] }), roots).get('lib-b')?.reach).toBe('carried')
  })

  it('keeps the strongest of the reasons of every task', () => {
    const reach = projectReach(
      withReasons(execution, {
        'lib-a': [
          planReason('registry-drift'),
          planReason('reachable-from-entry', 'libs/b/src/x.ts'),
          planReason('changed-input', 'libs/a/a.ts'),
        ],
      }),
      roots
    )
    expect(reach.get('lib-a')?.reach).toBe('changed')
  })

  it('counts a change of the project whose task rides in the chain as the chain own', () => {
    const riding = {
      ...execution,
      chains: execution.chains.map((chain) => ({
        ...chain,
        tasks: chain.tasks.map((task) => ({ ...task, id: 'e2e-lib-a:e2e', reasons: [planReason('changed-input', 'apps/e2e/a/spec.ts')] })),
      })),
    }
    expect(projectReach(riding, roots).get('lib-a')?.reach).toBe('changed')
  })

  it('takes every changed input as the project own without the roots', () => {
    const reach = projectReach(withReasons(execution, { 'lib-b': [planReason('changed-input', 'libs/a/src/index.ts')] }), null)
    expect(reach.get('lib-b')).toEqual(expect.objectContaining({ reach: 'changed', through: null }))
  })

  it('names no project for a reached one without the roots', () => {
    const reach = projectReach(withReasons(execution, { 'lib-b': [planReason('reachable-from-entry', 'libs/a/src/index.ts')] }), null)
    expect(reach.get('lib-b')).toEqual(expect.objectContaining({ reach: 'reached', through: null }))
  })

  it('holds nothing for a project whose tasks carry no reason', () => {
    expect(projectReach(withReasons(execution, { 'lib-a': [], 'lib-b': [] }), roots).size).toBe(0)
  })
})
