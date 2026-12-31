import type { ExpectedError } from '@hyperfrontend/linter/testing'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createIsomorphicWorkspace, createLoneLibrary } from './__test-utils__/isomorphic-workspace.ts'
import rule, { STALE_PARITY, UNUSED_PARITY, missingName, mixedKinds, separateType } from './lib-isomorphic-exports.ts'

// why: the rule reads every platform's entry point and the library's manifests, so each case lints a file of a disposable workspace.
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

/** The parity proof of the conforming library: its root entries and the entries five levels below them. */
const ISO_PARITY = `/**
 * The compiler's proof that every isomorphic export of this package has one type on every
 * platform: the typecheck target fails when a mirrored value differs. Written from the
 * \`isomorphic\` groups of project.json by \`workspace/lib-isomorphic-exports --fix\`; edit those instead.
 *
 * @module isomorphic-types
 */
import type * as browser from './browser/index'
import type * as browserABCDE from './browser/a/b/c/d/e/index'
import type * as node from './node/index'
import type * as nodeABCDE from './node/a/b/c/d/e/index'

/** True when \`A\` and \`B\` are the same type, overloads, optionality and readonly included. */
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/** Compiles only for \`true\`. */
type Holds<T extends true> = T

/** One holding identity per isomorphic export and platform. */
export type Parity = [
  Holds<Same<typeof browser.Engine, typeof node.Engine>>,
  Holds<Same<typeof browser.format, typeof node.format>>,
  Holds<Same<typeof browser.local, typeof node.local>>,
  Holds<Same<typeof browser.run, typeof node.run>>,
  Holds<Same<typeof browserABCDE.deep, typeof nodeABCDE.deep>>,
  Holds<Same<typeof browserABCDE.default, typeof nodeABCDE.default>>,
]
`

const driftBrowser = WORKSPACE.texts['drift/src/browser/index.ts'] as string
const driftNode = WORKSPACE.texts['drift/src/node/index.ts'] as string
const loneBrowser = LONE.texts['lone/src/browser/index.ts'] as string
const loneNode = LONE.texts['lone/src/node/index.ts'] as string
const settingsWhere = ['browser: drift/src/lib/settings-browser.ts', 'Node.js: drift/src/lib/settings-node.ts']

testRule(rule, {
  valid: [
    onDisk("a conforming library's browser entry", 'iso/src/browser/index.ts'),
    onDisk("a conforming library's Node.js entry", 'iso/src/node/index.ts'),
    onDisk('an entry five levels below its platform root', 'iso/src/browser/a/b/c/d/e/index.ts'),
    onDisk('a module that is no entry point', 'iso/src/lib/run/browser.ts'),
    onDisk('an entry outside the group', 'iso/src/common/index.ts'),
    onDisk("entries re-exporting another package's mirrors", 'ext/src/browser/index.ts'),
    onDisk('a library declaring no group', 'plain/src/browser/index.ts'),
    onDisk('a library that is not publishable', 'internal/src/browser/index.ts'),
    { name: 'a file in no project', path: WORKSPACE.file('loose.ts'), root: WORKSPACE.root, text: 'export const a = 1\n' },
    { name: 'a current parity proof', path: WORKSPACE.file('iso/src/isomorphic-types.spec.ts'), root: WORKSPACE.root, text: ISO_PARITY },
  ],
  invalid: [
    {
      ...onDisk('a mirrored type declared per platform, and a name that is a type on one platform only', 'drift/src/browser/index.ts'),
      errors: [
        at(driftBrowser, 'Settings', separateType('Settings', settingsWhere)),
        at(driftBrowser, 'export type Kind', mixedKinds('Kind', ['./browser'], ['./node'])),
      ],
    },
    {
      ...onDisk('a name its mirror exports and it does not', 'drift/src/node/index.ts'),
      errors: [
        at(driftNode, 'export type', missingName('onlyBrowser', './node', ['./browser'])),
        at(driftNode, 'Settings', separateType('Settings', settingsWhere)),
        at(driftNode, 'export const Kind', mixedKinds('Kind', ['./browser'], ['./node'])),
      ],
    },
    {
      name: 'a name its mirror exports under a string, in a library no workspace holds',
      path: LONE.file('lone/src/browser/index.ts'),
      root: LONE.root,
      text: loneBrowser,
      errors: [at(loneBrowser, 'export const hello', missingName('other-name', './browser', ['./node']))],
    },
    {
      name: 'a name its mirror exports, beside names exported under strings',
      path: LONE.file('lone/src/node/index.ts'),
      root: LONE.root,
      text: loneNode,
      errors: [at(loneNode, 'export const hello', missingName('bye', './node', ['./browser']))],
    },
    {
      name: 'an entry point that exports nothing of its mirror',
      path: LONE.file('lone/src/node/blank/index.ts'),
      root: LONE.root,
      text: '',
      errors: [{ message: missingName('one', './node/blank', ['./browser/blank']), line: 1, column: 1 }],
    },
    {
      name: 'a parity proof that is not current',
      path: WORKSPACE.file('iso/src/isomorphic-types.spec.ts'),
      root: WORKSPACE.root,
      text: '',
      errors: [{ message: STALE_PARITY, line: 1, column: 1 }],
      output: ISO_PARITY,
    },
    {
      name: 'a parity proof in a library declaring no group',
      path: WORKSPACE.file('plain/src/isomorphic-types.spec.ts'),
      root: WORKSPACE.root,
      text: 'export {}\n',
      errors: [{ message: UNUSED_PARITY, line: 1, column: 1 }],
    },
    {
      name: 'a parity proof in a library whose entry points have no source to read',
      path: WORKSPACE.file('opaque/src/isomorphic-types.spec.ts'),
      root: WORKSPACE.root,
      text: 'export {}\n',
      errors: [{ message: UNUSED_PARITY, line: 1, column: 1 }],
    },
  ],
})

describe('lib-isomorphic-exports workspace', () => {
  it('removes the disposable workspace', () => {
    WORKSPACE.remove()
    LONE.remove()
    expect(WORKSPACE.root).toBeDefined()
  })
})
