import type { ProjectRecord } from '../model'
import type { BaseContents, Judgement } from './globals'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createInstallWorkspace, INSTALL_LOCK, INSTALL_MANIFEST } from '../__test-utils__/install-workspace'
import { workspaceGraph } from '../build'
import { judgeGlobals } from './globals'

const graph = workspaceGraph(createInstallWorkspace())
const view = graph.projects.get('lib-view') as ProjectRecord

/** The lock file as it stood before `dom` was bumped. */
const ANOTHER_DOM = {
  ...INSTALL_LOCK,
  packages: { ...INSTALL_LOCK.packages, 'node_modules/dom': { ...INSTALL_LOCK.packages['node_modules/dom'], version: '1.0.0' } },
}

/**
 * What an edit to one global configuration file comes to.
 *
 * @param path - The file
 * @param base - The files as they stood at the base
 * @param of - The graph at the head
 * @returns The judgement of the file
 */
function judged(path: string, base: BaseContents, of = graph): Judgement {
  return judgeGlobals(of, [{ path, status: 'modified' }], base).get(path) as Judgement
}

describe('judgeGlobals', () => {
  it('judges each changed file once', () => {
    const changes = [
      { path: 'package-lock.json', status: 'deleted' },
      { path: 'package-lock.json', status: 'added' },
      { path: 'package.json', status: 'modified' },
    ] as const
    expect([...judgeGlobals(graph, changes, {}).keys()]).toEqual(['package-lock.json', 'package.json'])
  })

  it('has a file select every task without its content at the base', () => {
    expect(judged('package-lock.json', {}).whole(view, 'test', 'lib-view:test')?.rule).toBe('global-config')
  })

  it('leaves a task to what it reads for a lock file whose installs all answer to a file', () => {
    expect(judged('package-lock.json', { previousLock: ANOTHER_DOM }).whole(view, 'test', 'lib-view:test')).toBeNull()
  })

  it('gives the files loading a package installed differently as the files whose readers the lock file selects', () => {
    expect([...judged('package-lock.json', { previousLock: ANOTHER_DOM }).readers.keys()]).toEqual([
      'libs/view/package.json',
      'libs/view/src/index.ts',
    ])
  })

  it('marks a root manifest that asks for other packages alone as answered by the lock file', () => {
    const previousManifest = { ...INSTALL_MANIFEST, devDependencies: {} }
    expect(judged('package.json', { previousManifest }).answered).toBe(true)
  })

  it('reads an hf.json that does not parse at the head as an empty one', () => {
    const unreadable = workspaceGraph(createInstallWorkspace({ 'hf.json': '{' }))
    expect(judged('hf.json', { previousWorkspace: {} }, unreadable).whole(view, 'test', 'lib-view:test')).toBeNull()
  })
})
