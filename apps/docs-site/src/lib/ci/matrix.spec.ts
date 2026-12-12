import { describe, expect, it } from 'vitest'
import { fromRecord, planReason, sampleGraph, sampleRecord, withReasons } from './__test-utils__/fixtures'
import { buildHive, taskMatrix } from './matrix'

const execution = withReasons(fromRecord(sampleRecord()), {
  'lib-a': [planReason('changed-input', 'libs/a/src/index.ts')],
  'lib-b': [planReason('reachable-from-entry', 'apps/e2e/a/spec.ts')],
})

describe('buildHive', () => {
  it('places every project of the workspace, the most depended on first', () => {
    expect(buildHive(execution, sampleGraph(), 5).nodes.map((node) => [node.name, node.order])).toEqual([
      ['lib-a', 0],
      ['lib-b', 1],
      ['app', 2],
      ['lib-c', 3],
      ['workspace', 4],
    ])
  })

  it('counts how the change came to the projects, and the ones the run left out', () => {
    expect(buildHive(execution, sampleGraph(), 5).counts).toEqual({ changed: 1, reached: 1, carried: 0, out: 3 })
  })

  it('names the project a change came through by the chain it runs in', () => {
    expect(buildHive(execution, sampleGraph(), 5).nodes[1]).toEqual(expect.objectContaining({ reach: 'reached', through: 'lib-a' }))
  })

  it('names no project for a change that came through the project itself', () => {
    const own = withReasons(execution, { 'lib-a': [planReason('reachable-from-entry', 'libs/a/src/index.ts')] })
    expect(buildHive(own, sampleGraph(), 5).nodes[0]).toEqual(expect.objectContaining({ reach: 'reached', through: null }))
  })

  it('holds where the chain of a project stands on each runner, and its tasks over all of them', () => {
    expect(buildHive(execution, sampleGraph(), 5).nodes[0]).toEqual(
      expect.objectContaining({ chains: { linux: 'success', windows: 'success' }, tasks: 5 })
    )
  })

  it('leaves a project the run left out without a reach, a reason or a chain', () => {
    expect(buildHive(execution, sampleGraph(), 5).nodes[3]).toEqual(
      expect.objectContaining({ name: 'lib-c', reach: null, why: null, through: null, chains: {}, tasks: 0 })
    )
  })

  it('presents each project by its short label and its icon', () => {
    expect(buildHive(execution, sampleGraph(), 5).nodes.map((node) => node.presentation.label)).toEqual(['a', 'b', 'app', 'c', 'root'])
  })

  it('draws the run alone, in its own order, without a graph', () => {
    expect(buildHive(execution, null, 5).nodes.map((node) => [node.name, node.reach])).toEqual([
      ['lib-a', 'changed'],
      ['lib-b', 'reached'],
    ])
  })
})

describe('taskMatrix', () => {
  it('counts the tasks of each category of target on each runner, in the order of the categories', () => {
    const tasks = execution.chains.flatMap((chain) => [...chain.tasks])
    expect(
      taskMatrix(tasks).map(([category, cells]) => [category, [...cells].map(([environment, cell]) => [environment, cell.total])])
    ).toEqual([
      [
        'typecheck',
        [
          ['linux', 1],
          ['windows', 1],
        ],
      ],
      ['lint', [['linux', 1]]],
      ['test', [['linux', 1]]],
      [
        'build',
        [
          ['linux', 1],
          ['windows', 1],
        ],
      ],
      ['publish', [['linux', 1]]],
    ])
  })

  it('counts how the tasks of a cell stand', () => {
    const tasks = execution.chains.flatMap((chain) => [...chain.tasks])
    expect(
      taskMatrix(tasks)
        .find(([category]) => category === 'lint')?.[1]
        .get('linux')?.counts
    ).toEqual(expect.objectContaining({ failure: 1, success: 0 }))
  })
})
