import { join, resolve } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { publishedSources } from './published-sources.ts'

const ROOT = resolve(import.meta.dirname, '..', '..', '..')

/**
 * The rules a project's blocks turn on, each with the files it reads.
 *
 * @param project - The project's directory, relative to the workspace root
 * @returns One `id files` line per rule
 */
const scopes = (project: string): string[] =>
  publishedSources(join(ROOT, project)).flatMap((block) =>
    Object.keys(block.rules ?? {}).map((id) => `${id} ${(block.files ?? []).join(',')}`)
  )

describe('publishedSources', () => {
  it('checks the sources of a publishable library', () => {
    expect(scopes('libs/logging')).toEqual(['require-pure-annotation src/**/*.{ts,tsx}'])
  })

  it('leaves the specs and the modules only specs import out', () => {
    expect(publishedSources(join(ROOT, 'libs/logging'))[0]?.ignores).toEqual([
      '**/*.spec.{ts,tsx}',
      '**/__test-utils__/**',
      '**/test.setup.ts',
      '**/mocks.ts',
      '**/test-fixtures.ts',
      '**/*.assert.ts',
    ])
  })

  it('checks nothing in an application', () => {
    expect(scopes('apps/docs-site')).toEqual([])
  })

  it('checks nothing at the workspace root', () => {
    expect(scopes('')).toEqual([])
  })
})
