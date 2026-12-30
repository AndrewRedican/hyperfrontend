/**
 * A TypeDoc bundle for the specs of the reference's models and components, holding every case
 * they tell apart: a parent entry re-exporting its children, a default export beside its named
 * twin, a renamed re-export, a second name for one declaration, a value and a type sharing a
 * name, a function a factory makes, an interface extending an external type, and twins
 * declared once per platform.
 *
 * @module components/api-reference/__test-utils__/bundle
 */

import type { TypeDocNode, TypeDocOutput } from '../types'

/** The package the bundle documents. */
export const PACKAGE = '@hyperfrontend/pkg'

/**
 * A declaration node.
 *
 * @param id - Its reflection id, unique in the bundle
 * @param name - The name it is declared under
 * @param kind - Its reflection kind
 * @param extra - Further fields
 * @returns A declaration reflection with no flags set
 */
function node(id: number, name: string, kind: number, extra: Partial<TypeDocNode> = {}): TypeDocNode {
  return { id, name, variant: 'declaration', kind, flags: {}, ...extra }
}

/**
 * A re-export of a declaration under a name.
 *
 * @param id - The reference's id
 * @param name - The name it exports
 * @param target - The declaration's id
 * @returns The reference node
 */
function ref(id: number, name: string, target: number): TypeDocNode {
  return { id, name, variant: 'reference', kind: 4194304, flags: {}, target }
}

/**
 * A function with one signature taking one parameter.
 *
 * @param id - Its reflection id, unique in the bundle
 * @param name - Its name
 * @param parameter - Its parameter's name
 * @returns The node
 */
function fn(id: number, name: string, parameter: string): TypeDocNode {
  return node(id, name, 64, {
    signatures: [
      {
        id: id + 1000,
        name,
        variant: 'signature',
        kind: 4096,
        flags: {},
        comment: { summary: [{ kind: 'text', text: `Runs ${name}.` }] },
        parameters: [
          {
            id: id + 2000,
            name: parameter,
            variant: 'param',
            kind: 32768,
            flags: {},
            type: { type: 'reference', name: 'Options', target: 20 },
          },
        ],
        type: { type: 'intrinsic', name: 'void' },
      },
    ],
  })
}

const run = fn(10, 'run', 'config')
const runExecutor = fn(11, 'runExecutor', 'options')
const rootOnly = fn(70, 'rootOnly', 'input')
const browserTwin = fn(80, 'twin', 'value')
const nodeTwin = fn(81, 'twin', 'value')

const options = node(20, 'Options', 256, {
  comment: { summary: [{ kind: 'text', text: 'Options of a run.' }] },
  extendedTypes: [{ type: 'reference', name: 'Window', package: 'typescript', target: -1 }],
  children: [
    node(21, 'name', 1024, { type: { type: 'intrinsic', name: 'string' } }),
    node(22, 'alert', 2048, {
      flags: { isInherited: true, isExternal: true },
      signatures: [{ id: 1022, name: 'alert', variant: 'signature', kind: 4096, flags: {}, type: { type: 'intrinsic', name: 'void' } }],
    }),
  ],
})

const encrypt = node(30, 'encrypt', 32, {
  comment: {
    summary: [{ kind: 'text', text: 'Encrypts a payload.' }],
    blockTags: [{ tag: '@param', name: 'data', content: [{ kind: 'text', text: 'The payload' }] }],
  },
  type: {
    type: 'reflection',
    declaration: node(31, '__type', 65536, {
      signatures: [
        {
          id: 1031,
          name: '__type',
          variant: 'signature',
          kind: 4096,
          flags: {},
          parameters: [{ id: 2031, name: 'data', variant: 'param', kind: 32768, flags: {}, type: { type: 'intrinsic', name: 'string' } }],
          type: { type: 'intrinsic', name: 'string' },
        },
      ],
    }),
  },
})

const modeValue = node(40, 'Mode', 32, { type: { type: 'intrinsic', name: 'object' }, defaultValue: '...' })
const modeType = node(41, 'Mode', 2097152, {
  type: {
    type: 'union',
    types: [
      { type: 'literal', value: 'a' },
      { type: 'literal', value: 'b' },
    ],
  },
})
const safeThing = node(50, 'SafeThing', 2097152, { type: { type: 'intrinsic', name: 'object' } })
const validation = node(60, 'CommitValidationResult', 2097152, { type: { type: 'intrinsic', name: 'boolean' } })

/**
 * A module node.
 *
 * @param id - Its reflection id, unique in the bundle
 * @param name - Its name, the import specifier
 * @param description - Its `@module` description
 * @param children - What it exports
 * @returns The node
 */
function module(id: number, name: string, description: string, children: TypeDocNode[]): TypeDocNode {
  return node(id, name, 2, {
    comment: { summary: [], blockTags: [{ tag: '@module', content: [{ kind: 'text', text: description }] }] },
    children,
  })
}

/** The bundle: a root, a parent entry with a child, and a pair of twins. */
export const BUNDLE: TypeDocOutput = {
  schemaVersion: '2.0',
  id: 0,
  name: PACKAGE,
  variant: 'project',
  kind: 1,
  flags: {},
  children: [
    module(1, PACKAGE, 'The root.', [ref(101, 'run', 10), ref(102, 'Options', 20), validation, rootOnly]),
    module(2, `${PACKAGE}/bundle`, 'Bundles a library.', [
      run,
      options,
      ref(201, 'runExecutor', 11),
      ref(202, 'encrypt', 30),
      modeType,
      modeValue,
      safeThing,
      ref(203, 'Thing', 50),
    ]),
    module(3, `${PACKAGE}/bundle/worker`, 'Runs one bundle.', [
      runExecutor,
      ref(301, 'default', 11),
      encrypt,
      ref(302, 'ValidationResult', 60),
    ]),
    module(4, `${PACKAGE}/browser/twin`, 'The browser twin.', [browserTwin]),
    module(5, `${PACKAGE}/node/twin`, 'The node twin.', [nodeTwin]),
  ],
}
