import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createOptionsSchemaWorkspace } from '../__test-utils__/options-schema-workspace'
import { impliedSchema } from './options-schema'

const workspace = createOptionsSchemaWorkspace()
const module = (path: string): string => join(workspace.tooling, 'src', path)
const MODULES = [
  'executors/every/index.ts',
  'executors/faulty/index.ts',
  'executors/small/index.ts',
  'executors/tagged/index.ts',
  'executors/script/index.ts',
  'executors/bare/index.ts',
  'generators/make/index.ts',
  'generators/gap/index.ts',
  'generators/onearg/index.ts',
  'generators/javascript/index.mjs',
].map(module)
const executor = (path: string, description?: string) => impliedSchema(workspace.tooling, MODULES, module(path), 'executors', description)
const generator = (path: string) => impliedSchema(workspace.tooling, MODULES, module(path), 'generators', undefined)

/**
 * The schema of a box holding a value of one type.
 *
 * @param type - The JSON type of the value
 * @returns The schema, written in place of the `$ref`, since each box is used once
 */
const box = (type: string): Record<string, unknown> => ({
  description: 'A box of something.',
  type: 'object',
  properties: { value: { description: 'The content.', type } },
  required: ['value'],
  additionalProperties: false,
})

describe('impliedSchema', () => {
  it('writes each type an option is declared with as the schema that holds its values', () => {
    expect(executor('executors/every/index.ts')).toEqual({
      schema: {
        $schema: 'http://json-schema.org/schema',
        type: 'object',
        properties: {
          strict: { type: 'boolean' },
          text: {
            description:
              'Wrapped over two lines.\n\n- a list item continued\n- another\n\n```\ncode line\ncode line\n```\nSee Tree and the tree.',
            type: 'string',
          },
          anything: { default: { any: [1] } },
          whatever: {},
          count: { type: 'number' },
          offset: { type: 'number', default: -1 },
          flag: { type: 'boolean', default: true },
          mode: { type: 'string', enum: ['fast', 'slow'], default: 'fast' },
          level: { type: 'number', enum: [1, 2, 3], default: 3 },
          single: { type: 'string', enum: ['only'] },
          seven: { type: 'number', enum: [7] },
          yes: { type: 'boolean', enum: [true] },
          no: { type: 'boolean', enum: [false] },
          mixed: {
            oneOf: [
              { type: 'boolean', enum: [true] },
              { type: 'string', enum: ['auto'] },
            ],
          },
          either: { oneOf: [{ type: 'array', items: { type: 'string' } }, { type: 'null' }, { type: 'string' }], default: null },
          names: { type: 'array', items: { type: 'string' }, default: ['a', 'b'] },
          template: { type: 'string' },
          big: {},
          pair: { type: 'array', items: { oneOf: [{ type: 'number' }, { type: 'string' }] } },
          solo: { type: 'array', items: { type: 'string', enum: ['only'] } },
          tree: { $ref: '#/definitions/Tree', default: { name: 'root', children: [{ name: 'leaf' }] } },
          list: { type: 'array', items: { $ref: '#/definitions/Tree' } },
          boxed: box('string'),
          counted: box('number'),
          first: { $ref: '#/definitions/Plain' },
          second: { $ref: '#/definitions/Plain' },
          dictionary: { type: 'object', additionalProperties: { type: 'string' }, default: { key: 'value' } },
          handlers: { type: 'object', additionalProperties: {} },
          both: {
            type: 'object',
            properties: { a: { type: 'string' }, b: { type: 'number' } },
            required: ['a'],
            additionalProperties: false,
          },
          when: { type: 'object', additionalProperties: false, default: {} },
          callable: {
            type: 'object',
            properties: { label: { description: 'What it is called.', type: 'string' } },
            required: ['label'],
            additionalProperties: false,
          },
          $ref: { type: 'string' },
        },
        required: ['strict', 'text'],
        additionalProperties: false,
        definitions: {
          Plain: { type: 'object', properties: { flag: { type: 'boolean' } }, additionalProperties: false },
          Tree: {
            description: 'A tree of names.',
            type: 'object',
            properties: {
              name: { description: 'The name.', type: 'string' },
              children: { description: 'The branches.', type: 'array', items: { $ref: '#/definitions/Tree' } },
            },
            required: ['name'],
            additionalProperties: false,
          },
        },
      },
      problems: [],
    })
  })

  it('writes the description the manifest gives at the top', () => {
    expect(executor('executors/small/index.ts', 'Lint a project.').schema).toEqual({
      $schema: 'http://json-schema.org/schema',
      description: 'Lint a project.',
      type: 'object',
      properties: {
        fix: { description: 'Write the fixes.', type: 'boolean', default: false },
        files: { description: 'The files linted.', type: 'array', items: { type: 'string' } },
      },
      required: ['files'],
      additionalProperties: false,
    })
  })

  it("points a generator's positional options at the command line", () => {
    expect(generator('generators/make/index.ts')).toEqual({
      schema: {
        $schema: 'http://json-schema.org/schema',
        type: 'object',
        properties: {
          name: { description: 'The project made.', type: 'string', $default: { $source: 'argv', index: 0 } },
          directory: { description: 'Where it is made.', type: 'string', default: 'libs', $default: { $source: 'argv', index: 1 } },
        },
        required: ['name'],
        additionalProperties: false,
      },
      problems: [],
    })
  })

  it('names each default that is no literal or does not fit, and a position an executor cannot take', () => {
    expect(executor('executors/faulty/index.ts').problems).toEqual([
      'The @default of identifier is not a literal: nope',
      "The @default of negated is not a literal: -'x'",
      'The @default of plus is not a literal: +1',
      'The @default of listed is not a literal: [1, nope]',
      'The @default of shorthand is not a literal: { a }',
      "The @default of computed is not a literal: { [key]: 'x' }",
      'The @default of valued is not a literal: { a: nope }',
      'The @default of trailing is not a literal: 1) // trailing',
      'The @default of arrow is not a literal: a) => (1',
      'The @default of statements is not a literal: 1; 2',
      "positioned carries @positional, which only a generator's own options take.",
      'The @default of mistyped does not fit its type: "x"',
      'The @default of mode does not fit its type: "other"',
      'The @default of strings does not fit its type: [1]',
      'The @default of incomplete does not fit its type: {"b":1}',
      'The @default of extra does not fit its type: {"a":"x","c":1}',
    ])
  })

  it('names each position that clashes, is no number, sits below the top or cannot be reached', () => {
    expect(generator('generators/gap/index.ts').problems).toEqual([
      'b and a both take position 2.',
      'The @positional of c is not a position counted from 1: x',
      "nested.e carries @positional, which only a generator's own options take.",
      'Position 1 is taken by no option, so position 2 cannot be reached.',
      'Position 2 is taken by no option, so position 4 cannot be reached.',
    ])
  })

  it('finds no options in a module that exports nothing', () => {
    expect(executor('executors/script/index.ts')).toEqual({ problems: ['The module has no default export.'] })
  })

  it('finds no options in a module the compiler does not read', () => {
    expect(generator('generators/javascript/index.mjs')).toEqual({ problems: ['The module has no default export.'] })
  })

  it('finds no options in an executor that takes no parameter', () => {
    expect(executor('executors/bare/index.ts')).toEqual({
      problems: ["The module's default export takes no options as its first parameter."],
    })
  })

  it('finds no options in a generator that takes only the tree', () => {
    expect(generator('generators/onearg/index.ts')).toEqual({
      problems: ["The module's default export takes no options as its second parameter."],
    })
  })

  it("compiles with the project's tsconfig.json where it has no tsconfig.lib.json", () => {
    const only = join(workspace.plain, 'src', 'only.ts')
    expect(impliedSchema(workspace.plain, [only], only, 'executors', undefined).schema?.['properties']).toEqual({
      only: { description: 'The one option.', type: 'string' },
    })
  })

  it('compiles strictly where the project has no configuration', () => {
    const loose = join(workspace.bare, 'src', 'loose.ts')
    expect(impliedSchema(workspace.bare, [loose], loose, 'generators', undefined).schema?.['properties']).toEqual({
      name: { type: 'string' },
    })
  })
})
