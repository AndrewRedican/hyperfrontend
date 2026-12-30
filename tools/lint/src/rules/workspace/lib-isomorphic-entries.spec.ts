import type { ExpectedError } from '@hyperfrontend/linter/testing'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createIsomorphicWorkspace } from './__test-utils__/isomorphic-workspace.ts'
import rule, {
  NOT_AN_ARRAY,
  NOT_A_GROUP,
  NOT_A_ROOT,
  NOT_SIBLINGS,
  emptyRoot,
  missingMirror,
  missingParityFile,
  overlappingRoot,
  takenSharedSubpath,
  unknownRuntime,
} from './lib-isomorphic-entries.ts'

// why: the rule reads the library's other manifest and its parity file, so each case lints a library of a disposable workspace.
const WORKSPACE = createIsomorphicWorkspace()

/**
 * An expected error at the first occurrence of a needle in a text.
 *
 * @param text - The text linted
 * @param needle - What the error starts at
 * @param message - The message expected
 * @param from - The offset the search starts at
 * @returns The expected error
 */
function at(text: string, needle: string, message: string, from = 0): ExpectedError {
  const before = text.slice(0, text.indexOf(needle, from)).split(/\r?\n/)
  return { message, line: before.length, column: (before[before.length - 1] as string).length + 1 }
}

/**
 * A declaration project.json of the library with no group on disk, holding a given value.
 *
 * @param isomorphic - The value of metadata.isomorphic
 * @returns The project file's text
 */
function declaring(isomorphic: unknown): string {
  return JSON.stringify({ projectType: 'library', targets: { build: {}, publish: {} }, metadata: { isomorphic } }, null, 2)
}

const decl = WORKSPACE.file('decl/project.json')
const overlapping = declaring([
  { browser: './browser', node: './node' },
  { browser: './browser', webWorker: './wasm' },
])
const missingProject = WORKSPACE.texts['missing/project.json'] as string
const missingManifest = JSON.stringify(JSON.parse(WORKSPACE.texts['missing/package.json'] as string), null, 2)

testRule(rule, {
  valid: [
    {
      name: 'a conforming library',
      path: WORKSPACE.file('iso/project.json'),
      root: WORKSPACE.root,
      text: WORKSPACE.texts['iso/project.json'] as string,
    },
    {
      name: "a conforming library's manifest",
      path: WORKSPACE.file('iso/package.json'),
      root: WORKSPACE.root,
      text: WORKSPACE.texts['iso/package.json'] as string,
    },
    { name: 'a library declaring no group', path: decl, root: WORKSPACE.root, text: '{ "projectType": "library", "metadata": {} }' },
    { name: 'a project file with no metadata', path: decl, root: WORKSPACE.root, text: '{}' },
    { name: 'metadata that is not an object', path: decl, root: WORKSPACE.root, text: '{ "metadata": 1 }' },
    { name: 'a project file with no object at its root', path: decl, root: WORKSPACE.root, text: '[]' },
    {
      name: 'a manifest with no exports object',
      path: WORKSPACE.file('decl/package.json'),
      root: WORKSPACE.root,
      text: '{ "exports": "./x.js" }',
    },
    { name: 'a library that is not publishable', path: WORKSPACE.file('internal/project.json'), root: WORKSPACE.root, text: declaring(1) },
    { name: 'another JSON file', path: WORKSPACE.file('iso/tsconfig.json'), root: WORKSPACE.root, text: declaring(1) },
    {
      name: 'a declaration whose library has no exports map',
      path: WORKSPACE.file('unexported/project.json'),
      root: WORKSPACE.root,
      text: declaring([]),
    },
  ],
  invalid: [
    {
      name: 'a declaration that is not an array',
      path: decl,
      root: WORKSPACE.root,
      text: declaring({}),
      errors: [at(declaring({}), '"isomorphic"', NOT_AN_ARRAY)],
    },
    {
      name: 'groups that are not objects of two platforms',
      path: decl,
      root: WORKSPACE.root,
      text: declaring([1, { browser: './browser' }]),
      errors: [
        at(declaring([1, { browser: './browser' }]), '1', NOT_A_GROUP),
        at(declaring([1, { browser: './browser' }]), '{\n        "browser"', NOT_A_GROUP),
      ],
    },
    {
      name: 'a runtime no group can name',
      path: decl,
      root: WORKSPACE.root,
      text: declaring([{ deno: './browser', node: './node' }]),
      errors: [at(declaring([{ deno: './browser', node: './node' }]), '"deno"', unknownRuntime('deno'))],
    },
    {
      name: 'roots that are not export keys below the package root',
      path: decl,
      root: WORKSPACE.root,
      text: declaring([{ browser: 'browser', node: './node/', webWorker: 4 }]),
      errors: [
        at(declaring([{ browser: 'browser', node: './node/', webWorker: 4 }]), '"browser",', NOT_A_ROOT),
        at(declaring([{ browser: 'browser', node: './node/', webWorker: 4 }]), '"./node/"', NOT_A_ROOT),
        at(declaring([{ browser: 'browser', node: './node/', webWorker: 4 }]), '4', NOT_A_ROOT),
      ],
    },
    {
      name: 'roots that are not siblings',
      path: decl,
      root: WORKSPACE.root,
      text: declaring([{ browser: './browser', node: './v2/node' }]),
      errors: [at(declaring([{ browser: './browser', node: './v2/node' }]), '{\n        "browser"', NOT_SIBLINGS)],
    },
    {
      name: 'a root given twice',
      path: decl,
      root: WORKSPACE.root,
      text: declaring([{ browser: './browser', node: './browser' }]),
      errors: [at(declaring([{ browser: './browser', node: './browser' }]), '{\n        "browser"', NOT_SIBLINGS)],
    },
    {
      name: "a root inside another group's root, and a root with no entry point",
      path: decl,
      root: WORKSPACE.root,
      text: overlapping,
      errors: [
        at(overlapping, '"./browser"', overlappingRoot('./browser', './browser'), overlapping.indexOf('"./node"')),
        at(overlapping, '"./wasm"', emptyRoot('./wasm')),
      ],
    },
    {
      name: 'a library with groups and no parity file',
      path: WORKSPACE.file('missing/project.json'),
      root: WORKSPACE.root,
      text: missingProject,
      errors: [at(missingProject, '"isomorphic"', missingParityFile())],
    },
    {
      name: 'an entry point with no mirror, and a shared subpath taken by an entry point',
      path: WORKSPACE.file('missing/package.json'),
      root: WORKSPACE.root,
      text: missingManifest,
      errors: [
        at(missingManifest, '"./browser/extra"', missingMirror('./browser/extra', ['./browser', './node'], './node/extra', 'node')),
        at(missingManifest, '"./x"', takenSharedSubpath('./x', ['./browser/x', './node/x'])),
      ],
    },
  ],
})

describe('lib-isomorphic-entries workspace', () => {
  it('removes the disposable workspace', () => {
    WORKSPACE.remove()
    expect(WORKSPACE.root).toBeDefined()
  })
})
