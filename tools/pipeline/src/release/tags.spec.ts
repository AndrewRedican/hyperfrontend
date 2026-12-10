import type { RunResults, TaskResult } from '../pipeline/model'
import { describe, expect, it } from '@hyperfrontend/testing'
import { publishedProjects, tagsToCreate } from './tags'

/**
 * A task's result.
 *
 * @param project - Its project
 * @param target - Its target
 * @param outcome - How it ended
 * @returns The result
 */
function task(project: string, target: string, outcome: TaskResult['outcome']): TaskResult {
  return {
    id: `${project}:${target}`,
    project,
    target,
    environment: 'linux',
    reasons: [],
    outcome,
    exitCode: null,
    detail: null,
    startedAt: null,
    endedAt: null,
    durationMs: 0,
    log: null,
  }
}

/**
 * A leg's results.
 *
 * @param tasks - Its tasks
 * @returns The results
 */
function leg(tasks: TaskResult[]): RunResults {
  return { environment: 'linux', base: 'all', head: null, mode: 'all', startedAt: 0, endedAt: 0, durationMs: 0, complete: true, tasks }
}

describe('publishedProjects', () => {
  it('names each project whose publish task succeeded once, and no other', () => {
    const results = [
      leg([task('lib-a', 'publish', 'success'), task('lib-b', 'publish', 'skipped'), task('lib-c', 'build', 'success')]),
      leg([task('lib-a', 'publish', 'success')]),
    ]
    expect(publishedProjects(results)).toEqual(['lib-a'])
  })
})

describe('tagsToCreate', () => {
  const projects = [
    { name: 'lib-b', root: 'libs/b' },
    { name: 'lib-a', root: 'libs/a' },
    { name: 'lib-c', root: 'libs/c' },
    { name: 'lib-d', root: 'libs/d' },
  ]
  const versions: Record<string, string> = { 'libs/a': '1.0.0', 'libs/b': '2.0.0', 'libs/c': '3.0.0' }

  it('tags the published versions the repository lacks, in the order of the roots, and says what it did with each', () => {
    expect(
      tagsToCreate({
        published: ['lib-a', 'lib-b', 'lib-c', 'lib-d'],
        projects,
        versionOf: (root) => versions[root] ?? null,
        exists: (tag) => tag === 'lib-b@2.0.0',
      })
    ).toEqual({
      created: ['lib-a@1.0.0', 'lib-c@3.0.0'],
      lines: [
        'Created lib-a@1.0.0',
        'lib-b@2.0.0 exists',
        'Created lib-c@3.0.0',
        'lib-d has no version in its manifest, so it is not tagged',
      ],
    })
  })

  it('orders two projects of one root as they were given', () => {
    const twins = [
      { name: 'lib-a', root: 'libs/a' },
      { name: 'lib-b', root: 'libs/a' },
    ]
    expect(tagsToCreate({ published: ['lib-a', 'lib-b'], projects: twins, versionOf: () => '1.0.0', exists: () => false }).created).toEqual(
      ['lib-a@1.0.0', 'lib-b@1.0.0']
    )
  })
})
