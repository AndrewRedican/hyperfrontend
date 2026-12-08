import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { targetSettingsOf } from './targets'

/** The workspace's defaults of the cases. */
const DEFAULTS = {
  targetDefaults: { test: { executor: '@hyperfrontend/workspace:test', options: { coverageDirectory: 'a', bail: true } } },
}

/**
 * A reader over a few files.
 *
 * @param files - The files' contents by workspace-relative path
 * @returns The reader, null for any other path
 */
function reader(files: Readonly<Record<string, unknown>>): (path: string) => string | null {
  return (path) => (path in files ? stringify(files[path]) : null)
}

describe('targetSettingsOf', () => {
  it("takes the project's options over the defaults where the project names no executor", () => {
    const read = reader({ 'hf.json': DEFAULTS, 'libs/a/project.json': { targets: { test: { options: { coverageDirectory: 'b' } } } } })
    expect(targetSettingsOf(read, 'libs/a', 'test')).toEqual({
      executor: '@hyperfrontend/workspace:test',
      options: { coverageDirectory: 'b', bail: true },
    })
  })

  it('applies the defaults where the project names their executor', () => {
    const read = reader({
      'hf.json': DEFAULTS,
      'libs/a/project.json': { targets: { test: { executor: '@hyperfrontend/workspace:test' } } },
    })
    expect(targetSettingsOf(read, 'libs/a', 'test').options).toEqual({ coverageDirectory: 'a', bail: true })
  })

  it('leaves the defaults out where the project names another executor', () => {
    const read = reader({ 'hf.json': DEFAULTS, 'libs/a/project.json': { targets: { test: { executor: 'other:run', options: { x: 1 } } } } })
    expect(targetSettingsOf(read, 'libs/a', 'test')).toEqual({ executor: 'other:run', options: { x: 1 } })
  })

  it('answers no executor and no options where neither file holds the target', () => {
    expect(targetSettingsOf(reader({ 'hf.json': {}, 'libs/a/project.json': {} }), 'libs/a', 'probe')).toEqual({
      executor: null,
      options: {},
    })
  })

  it('answers no executor where neither file exists', () => {
    expect(targetSettingsOf(reader({}), 'libs/a', 'test')).toEqual({ executor: null, options: {} })
  })
})
