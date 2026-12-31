import type { Node, Problem, RuleContext } from '@hyperfrontend/linter'
import type { ExpectedError } from '@hyperfrontend/linter/testing'
import { parseCode } from '@hyperfrontend/linter/helpers'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createIsomorphicWorkspace, createLoneLibrary } from './__test-utils__/isomorphic-workspace.ts'
import rule, { differentDocs } from './lib-isomorphic-docs.ts'

// why: the rule reads every platform's declarations, so each case lints a file of a disposable workspace.
const WORKSPACE = createIsomorphicWorkspace()
const LONE = createLoneLibrary()

/**
 * An expected error at the first occurrence of a needle in a text.
 *
 * @param text - The text linted
 * @param needle - What the error starts at
 * @param message - The message expected
 * @returns The expected error
 */
function at(text: string, needle: string, message: string): ExpectedError {
  const before = text.slice(0, text.indexOf(needle)).split(/\r?\n/)
  return { message, line: before.length, column: (before[before.length - 1] as string).length + 1 }
}

/**
 * A case linting a workspace file with the text it holds on disk.
 *
 * @param name - What the case shows
 * @param path - The file's workspace-relative path
 * @returns The case
 */
function onDisk(name: string, path: string): { name: string; path: string; root: string; text: string } {
  return { name, path: WORKSPACE.file(path), root: WORKSPACE.root, text: WORKSPACE.texts[path] as string }
}

/**
 * The problems the rule reports on a workspace file, suggestions included, which the rule
 * tester does not compare.
 *
 * @param path - Where the file sits below the workspace
 * @returns Every report, in the order the rule made it
 */
function problemsIn(path: string): Problem[] {
  const text = WORKSPACE.texts[path] as string
  const parsed = parseCode(text, '.ts')
  const problems: Problem[] = []
  const context = {
    file: { path: WORKSPACE.file(path), root: WORKSPACE.root, relativePath: path, text, lines: [], comments: parsed.comments },
    tree: parsed.tree,
    options: undefined,
    settings: {},
    language: {},
    report: (problem: Problem) => problems.push(problem),
  } as unknown as RuleContext<undefined, Node>
  rule.create(context)['Program']?.(parsed.tree as Node, [])
  return problems
}

const driftBrowser = WORKSPACE.texts['drift/src/browser/index.ts'] as string
const loneNode = LONE.texts['lone/src/node/index.ts'] as string
const trioBrowser = WORKSPACE.texts['trio/src/browser/index.ts'] as string

testRule(rule, {
  valid: [
    onDisk('a function, its overloads and a class documented alike, whatever their bodies say', 'iso/src/lib/run/browser.ts'),
    onDisk('values declared in the entry points and documented alike', 'iso/src/browser/index.ts'),
    onDisk('values five levels down documented alike, and a default export', 'iso/src/node/a/b/c/d/e/index.ts'),
    onDisk('a module declaring no mirrored value', 'iso/src/lib/neutral.ts'),
    onDisk("entries re-exporting another package's mirrors", 'ext/src/browser/index.ts'),
    onDisk('a library declaring no group', 'plain/src/browser/index.ts'),
    onDisk('a library that is not publishable', 'internal/src/browser/index.ts'),
    { name: 'a file in no project', path: WORKSPACE.file('loose.ts'), root: WORKSPACE.root, text: 'export const a = 1\n' },
    {
      name: 'a text whose mirrored declaration the linter no longer holds',
      path: WORKSPACE.file('iso/src/lib/run/node.ts'),
      root: WORKSPACE.root,
      text: 'export const renamed = 1\n',
    },
  ],
  invalid: [
    {
      ...onDisk('documentation that differs, and a declaration documented on one platform only', 'drift/src/browser/index.ts'),
      errors: [
        at(driftBrowser, '/** Runs it in the browser. */', differentDocs('run', 'browser', ['Node.js (drift/src/node/index.ts:3)'])),
        at(driftBrowser, 'export const undocumented', differentDocs('undocumented', 'browser', ['Node.js (drift/src/node/index.ts:9)'])),
        at(driftBrowser, '/** One way. */', differentDocs('overloaded', 'browser', ['Node.js (drift/src/node/index.ts:14)'])),
      ],
      output: driftBrowser.replace('export const undocumented', '/**\n * Documented here.\n */\nexport const undocumented'),
    },
    {
      name: 'documentation that differs in a library no workspace holds',
      path: LONE.file('lone/src/node/index.ts'),
      root: LONE.root,
      text: loneNode,
      errors: [at(loneNode, '/** Greets. */', differentDocs('hello', 'node', ['browser (src/browser/index.ts:1)']))],
    },
    {
      ...onDisk('documentation that differs from two mirrors', 'trio/src/browser/index.ts'),
      errors: [
        at(
          trioBrowser,
          '/** Goes in the browser. */',
          differentDocs('go', 'browser', ['Node.js (trio/src/node/index.ts:1)', 'web worker (trio/src/worker/index.ts:1)'])
        ),
        at(
          trioBrowser,
          'export const quiet',
          differentDocs('quiet', 'browser', ['Node.js (trio/src/node/index.ts:4)', 'web worker (trio/src/worker/index.ts:4)'])
        ),
      ],
    },
  ],
})

describe('lib-isomorphic-docs suggestions', () => {
  it("offer each mirror's documentation in place of one that differs", () => {
    const run = problemsIn('drift/src/browser/index.ts').find(({ message }) => message.startsWith("'run'")) as Problem
    expect(run.suggestions).toEqual([
      {
        message: 'Use the Node.js documentation',
        fix: {
          start: driftBrowser.indexOf('/** Runs'),
          end: driftBrowser.indexOf('\nexport const run'),
          text: '/** Runs it in Node.js. */',
        },
      },
    ])
  })

  it('offer nothing for overloads, which need an author', () => {
    expect(problemsIn('drift/src/browser/index.ts').find(({ message }) => message.startsWith("'overloaded'"))?.suggestions).toEqual([])
  })

  it('name every mirror sharing the documentation offered', () => {
    expect(problemsIn('trio/src/node/index.ts').map(({ suggestions }) => suggestions?.map(({ message }) => message))).toEqual([
      ['Use the browser documentation'],
      ['Use the web worker documentation'],
    ])
  })

  it('offer a choice, not a fix, when the mirrors document a declaration differently', () => {
    expect(problemsIn('trio/src/browser/index.ts').map(({ fix, suggestions }) => [fix, suggestions])).toEqual([
      [undefined, [{ message: 'Use the Node.js and web worker documentation', fix: expect.anything() }]],
      [
        undefined,
        [
          { message: 'Use the Node.js documentation', fix: expect.anything() },
          { message: 'Use the web worker documentation', fix: expect.anything() },
        ],
      ],
    ])
  })

  it('removes the disposable workspace', () => {
    WORKSPACE.remove()
    LONE.remove()
    expect(WORKSPACE.root).toBeDefined()
  })
})
