import type { ExpectedError } from '@hyperfrontend/linter/testing'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import rule from './project-description.ts'

const PROJECTS = createTempDir({
  prefix: 'lint-project-description-',
  tree: {
    'described/package.json': JSON.stringify({ name: '@hyperfrontend/logging', description: 'Levelled logging.' }),
    'undescribed/package.json': JSON.stringify({ name: 'docs-site', private: true }),
    'bare/README.md': '# bare\n',
  },
})
const DESCRIBED = join(PROJECTS.path, 'described', 'project.json')

const MESSAGE =
  "The package.json beside this project file carries the project's description, which the documentation site and the registry read; this copy is read by nothing and drifts from it. Run lint with --fix to remove it."

/**
 * The error on the description property of a project file.
 *
 * @param text - The file's text
 * @returns The error, spanning the property
 */
function onDescription(text: string): ExpectedError {
  const start = text.indexOf('"description"')
  const end = text.indexOf('"', text.indexOf(': "', start) + 3) + 1
  const before = text.slice(0, start).split(/\r?\n/)
  const line = before.length
  const column = (before[line - 1] as string).length + 1
  return { message: MESSAGE, line, column, endLine: line, endColumn: column + end - start }
}

const FIRST = '{\n  "name": "lib-logging",\n  "description": "Logging utilities.",\n  "projectType": "library"\n}\n'
const MIDDLE = '{\n  "description": "Logging utilities.",\n  "name": "lib-logging"\n}\n'
const LAST = '{ "name": "lib-logging", "description": "Logging utilities." }'
const ONLY = '{ "description": "Logging utilities." }'

testRule(rule, {
  valid: [
    { name: 'a project file without a description', path: DESCRIBED, text: '{ "name": "lib-logging" }' },
    {
      name: 'a description beside a package.json that has none',
      path: join(PROJECTS.path, 'undescribed', 'project.json'),
      text: '{ "description": "The documentation site." }',
    },
    { name: 'a description with no package.json beside it', path: join(PROJECTS.path, 'bare', 'project.json'), text: ONLY },
    { name: 'another file beside a described package', path: join(PROJECTS.path, 'described', 'tsconfig.json'), text: ONLY },
    { name: 'a project file that is not an object', path: DESCRIBED, text: '[]' },
    { name: 'a nested description', path: DESCRIBED, text: '{ "targets": { "build": { "description": "Builds it." } } }' },
  ],
  invalid: [
    {
      name: 'a description between other properties',
      path: DESCRIBED,
      text: FIRST,
      errors: [onDescription(FIRST)],
      output: '{\n  "name": "lib-logging",\n  "projectType": "library"\n}\n',
    },
    {
      name: 'a description opening the file',
      path: DESCRIBED,
      text: MIDDLE,
      errors: [onDescription(MIDDLE)],
      output: '{\n  "name": "lib-logging"\n}\n',
    },
    {
      name: 'a description closing the file',
      path: DESCRIBED,
      text: LAST,
      errors: [onDescription(LAST)],
      output: '{ "name": "lib-logging" }',
    },
    { name: 'a description alone', path: DESCRIBED, text: ONLY, errors: [onDescription(ONLY)], output: '{  }' },
  ],
})

describe('the disposable projects', () => {
  it('are removed at the end', () => {
    PROJECTS.remove()
    expect(existsSync(PROJECTS.path)).toBe(false)
  })
})
