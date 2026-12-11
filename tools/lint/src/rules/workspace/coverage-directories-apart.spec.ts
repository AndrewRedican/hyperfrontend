import { testRule } from '@hyperfrontend/linter/testing'
import rule from './coverage-directories-apart.ts'

const PROJECT = '/root/apps/run-state/project.json'
const EXECUTOR = '"executor": "@hyperfrontend/workspace:test"'

/**
 * The report a target earns for a directory that overlaps an earlier target's.
 *
 * @param target - The target reported
 * @param directory - Where it writes
 * @param earlier - The target it overlaps
 * @param earlierDirectory - Where that one writes
 * @returns The message
 */
function overlapping(target: string, directory: string, earlier: string, earlierDirectory: string): string {
  return `Target '${target}' writes its coverage to '${directory}', which overlaps '${earlierDirectory}' of target '${earlier}'. The test executor empties a target's coverage directory when it starts, so a run of one deletes the report the other is still writing. Name a directory outside it, such as 'coverage/${target}/{projectRoot}'.`
}

/**
 * Where a piece of a case's text sits.
 *
 * @param text - The case's text
 * @param needle - The piece, on one line, which the text holds
 * @returns The line and column of its first character, and of the character after its last
 */
function spanOf(text: string, needle: string): { line: number; column: number; endLine: number; endColumn: number } {
  const before = text.slice(0, text.indexOf(needle)).split(/\r?\n/)
  const column = (before.at(-1) as string).length + 1
  return { line: before.length, column, endLine: before.length, endColumn: column + needle.length }
}

const NESTED = `{
  "targets": {
    "test": {},
    "e2e": { ${EXECUTOR}, "options": { "coverageDirectory": "coverage/{projectRoot}/e2e" } }
  }
}
`
const SHARED = `{
  "targets": {
    "test": {},
    "e2e": { ${EXECUTOR} }
  }
}
`
const UNDECLARED_TEST = `{
  "targets": {
    "e2e": { "options": { "coverageDirectory": "{workspaceRoot}/coverage/{projectRoot}/e2e/" } }
  }
}
`
const HOLDS = `{
  "targets": {
    "e2e": { "options": { "coverageDirectory": "coverage/{projectRoot}" } },
    "test": { "options": { "coverageDirectory": "coverage/{projectRoot}/unit" } }
  }
}
`
const THREE = `{
  "targets": {
    "test": {},
    "e2e": { "options": { "coverageDirectory": "coverage/e2e/{projectRoot}" } },
    "smoke": { "options": { "coverageDirectory": "coverage/e2e/{projectRoot}/smoke" } }
  }
}
`

testRule(rule, {
  valid: [
    {
      name: 'a second target whose directory is outside that of the test target',
      path: PROJECT,
      text: `{ "targets": { "test": {}, "e2e": { ${EXECUTOR}, "options": { "coverageDirectory": "coverage/e2e/{projectRoot}" } } } }`,
    },
    {
      name: 'two directories side by side under the default, once the test target names its own',
      path: PROJECT,
      text: '{ "targets": { "test": { "options": { "coverageDirectory": "coverage/{projectRoot}/unit" } }, "e2e": { "options": { "coverageDirectory": "coverage/{projectRoot}/e2e" } } } }',
    },
    {
      name: 'a directory that only starts with the same letters as another',
      path: PROJECT,
      text: '{ "targets": { "e2e": { "options": { "coverageDirectory": "coverage/{projectRoot}-e2e" } } } }',
    },
    {
      name: 'targets that write no coverage',
      path: PROJECT,
      text: '{ "targets": { "build": { "executor": "@hyperfrontend/workspace:service" }, "dev": { "command": "node main.ts" }, "lint": {} } }',
    },
    {
      name: 'a target that is no object, options that are none, and a directory that is no text',
      path: PROJECT,
      text: '{ "targets": { "build": [], "typecheck": { "options": [] }, "e2e": { "executor": 7, "options": { "coverageDirectory": 7 } } } }',
    },
    { name: 'a project without targets', path: PROJECT, text: '{ "name": "service-run-state" }' },
    { name: 'targets that are no object', path: PROJECT, text: '{ "targets": [] }' },
    { name: 'a document that is no object', path: PROJECT, text: '[]' },
    { name: 'any other file, whatever it holds', path: '/root/apps/run-state/package.json', text: NESTED },
  ],
  invalid: [
    {
      name: 'a directory inside the one the test target defaults to, on the option',
      path: PROJECT,
      text: NESTED,
      errors: [
        {
          message: overlapping('e2e', 'coverage/{projectRoot}/e2e', 'test', 'coverage/{projectRoot}'),
          ...spanOf(NESTED, '"coverageDirectory": "coverage/{projectRoot}/e2e"'),
        },
      ],
    },
    {
      name: 'a second target of the test executor that names no directory, on its name',
      path: PROJECT,
      text: SHARED,
      errors: [{ message: overlapping('e2e', 'coverage/{projectRoot}', 'test', 'coverage/{projectRoot}'), ...spanOf(SHARED, '"e2e"') }],
    },
    {
      name: 'a directory inside that of a test target left to the defaults, whatever spells the workspace root or closes the directory',
      path: PROJECT,
      text: UNDECLARED_TEST,
      errors: [
        {
          message: overlapping('e2e', 'coverage/{projectRoot}/e2e', 'test', 'coverage/{projectRoot}'),
          ...spanOf(UNDECLARED_TEST, '"coverageDirectory": "{workspaceRoot}/coverage/{projectRoot}/e2e/"'),
        },
      ],
    },
    {
      name: 'the later of two targets where the earlier one holds its directory',
      path: PROJECT,
      text: HOLDS,
      errors: [
        {
          message: overlapping('test', 'coverage/{projectRoot}/unit', 'e2e', 'coverage/{projectRoot}'),
          ...spanOf(HOLDS, '"coverageDirectory": "coverage/{projectRoot}/unit"'),
        },
      ],
    },
    {
      name: 'two targets beside the test target that overlap each other',
      path: PROJECT,
      text: THREE,
      errors: [
        {
          message: overlapping('smoke', 'coverage/e2e/{projectRoot}/smoke', 'e2e', 'coverage/e2e/{projectRoot}'),
          ...spanOf(THREE, '"coverageDirectory": "coverage/e2e/{projectRoot}/smoke"'),
        },
      ],
    },
  ],
})
