import { existsSync } from 'node:fs'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createReadmeMediaWorkspace } from './__test-utils__/readme-media-workspace.ts'
import rule from './lib-project-readme-media.ts'

const workspace = createReadmeMediaWorkspace()
const BANNER = '{workspaceRoot}/assets/media/banner-sample/*.json'
const RUNTIMES = '{workspaceRoot}/assets/media/runtimes-sample/*.json'
const TOUR = '{workspaceRoot}/assets/media/sample-tour/*.json'
const MESSAGE = `The build of this library reads the media records its README names. List them as the "readmeMedia" named input, in this order, so that recording one again selects this build and no other: ${BANNER}, ${RUNTIMES}, ${TOUR}`

/**
 * The named input as the fix writes it.
 *
 * @param indent - The whitespace before the property
 * @returns The property's text
 */
function written(indent: string): string {
  return `"readmeMedia": [\n${indent}  "${BANNER}",\n${indent}  "${RUNTIMES}",\n${indent}  "${TOUR}"\n${indent}]`
}

/**
 * Where a needle starts in a text, as a column of its first line.
 *
 * @param text - A single-line document
 * @param needle - What to find
 * @returns The 1-based column
 */
function columnOf(text: string, needle: string): number {
  return text.indexOf(needle) + 1
}

const LISTED = `{ "namedInputs": { "readmeMedia": ["${BANNER}", "${RUNTIMES}", "${TOUR}"] }, "targets": {} }`
const REORDERED = `{ "namedInputs": { "readmeMedia": ["${RUNTIMES}", "${BANNER}", "${TOUR}"] } }`
const SHORT = `{\n  "namedInputs": {\n    "readmeMedia": ["${BANNER}"]\n  }\n}\n`
const NOT_A_LIST = '{ "namedInputs": { "readmeMedia": "banner" } }'
const NOT_STRINGS = '{ "namedInputs": { "readmeMedia": [1, 2, 3] } }'
const WRITTEN_TWICE = `{ "namedInputs": { "readmeMedia": ["${BANNER}", "${RUNTIMES}", "${TOUR}"], "readmeMedia": [] } }`
const OTHER_INPUTS = '{\n  "namedInputs": {\n    "documented": []\n  },\n  "targets": {}\n}\n'
const NO_INPUTS = '{\n  "namedInputs": {},\n  "targets": {}\n}\n'
const MALFORMED = '{ "namedInputs": [] }'
const UNNAMED = '{\n  "name": "lib-sample",\n  "targets": {}\n}\n'
const BARE = '{}'

testRule(rule, {
  valid: [
    { name: 'the banner and each scene of the README once, in its order', path: workspace.named, text: LISTED },
    { name: 'a library whose manifest names no package', path: workspace.nameless, text: BARE },
    { name: 'a library without a README', path: workspace.unread, text: BARE },
    { name: 'a library that is not publishable', path: workspace.internal, text: BARE },
  ],
  invalid: [
    {
      name: 'the records in another order',
      path: workspace.named,
      text: REORDERED,
      errors: [{ message: MESSAGE, line: 1, column: columnOf(REORDERED, '"readmeMedia"') }],
      output: `{ "namedInputs": { ${written(' ')} } }`,
    },
    {
      name: 'a list that leaves records out, rewritten at its indentation',
      path: workspace.named,
      text: SHORT,
      errors: [{ message: MESSAGE, line: 3, column: 5 }],
      output: `{\n  "namedInputs": {\n    ${written('    ')}\n  }\n}\n`,
    },
    {
      name: 'a named input that is no list',
      path: workspace.named,
      text: NOT_A_LIST,
      errors: [{ message: MESSAGE, line: 1, column: columnOf(NOT_A_LIST, '"readmeMedia"') }],
      output: `{ "namedInputs": { ${written(' ')} } }`,
    },
    {
      name: 'a list of the right length that holds no strings',
      path: workspace.named,
      text: NOT_STRINGS,
      errors: [{ message: MESSAGE, line: 1, column: columnOf(NOT_STRINGS, '"readmeMedia"') }],
      output: `{ "namedInputs": { ${written(' ')} } }`,
    },
    {
      name: 'a named input written twice, read as its last list',
      path: workspace.named,
      text: WRITTEN_TWICE,
      errors: [{ message: MESSAGE, line: 1, column: columnOf(WRITTEN_TWICE, '"readmeMedia": []') }],
      output: `{ "namedInputs": { "readmeMedia": ["${BANNER}", "${RUNTIMES}", "${TOUR}"], ${written(' ')} } }`,
    },
    {
      name: 'named inputs without it, added ahead of the others',
      path: workspace.named,
      text: OTHER_INPUTS,
      errors: [{ message: MESSAGE, line: 2, column: 3, endLine: 4, endColumn: 4 }],
      output: `{\n  "namedInputs": {\n    ${written('    ')},\n    "documented": []\n  },\n  "targets": {}\n}\n`,
    },
    {
      name: 'empty named inputs',
      path: workspace.named,
      text: NO_INPUTS,
      errors: [{ message: MESSAGE, line: 2, column: 3 }],
      output: `{\n  "namedInputs": {\n    ${written('    ')}\n  },\n  "targets": {}\n}\n`,
    },
    {
      name: 'named inputs that are no object, left for a hand',
      path: workspace.named,
      text: MALFORMED,
      errors: [{ message: MESSAGE, line: 1, column: 3 }],
    },
    {
      name: 'no named inputs, introduced ahead of the targets',
      path: workspace.named,
      text: UNNAMED,
      errors: [{ message: MESSAGE, line: 3, column: 3, endLine: 3, endColumn: 16 }],
      output: `{\n  "name": "lib-sample",\n  "namedInputs": {\n    ${written('    ')}\n  },\n  "targets": {}\n}\n`,
    },
    {
      name: 'neither named inputs nor targets, on the whole document',
      path: workspace.named,
      text: BARE,
      errors: [{ message: MESSAGE, line: 1, column: 1, endLine: 1, endColumn: 3 }],
    },
  ],
})

describe('the disposable workspace', () => {
  it('is removed once the cases have run', () => {
    workspace.remove()
    expect(existsSync(workspace.root)).toBe(false)
  })
})
