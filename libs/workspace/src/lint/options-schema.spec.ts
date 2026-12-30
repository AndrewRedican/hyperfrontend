import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { testRule } from '@hyperfrontend/linter/testing'
import { createOptionsSchemaWorkspace } from './__test-utils__/options-schema-workspace'
import rule from './options-schema'

const workspace = createOptionsSchemaWorkspace()
const SMALL = join(workspace.tooling, 'src', 'executors', 'small', 'schema.json')

/** The schema the small executor's options imply. */
const SCHEMA = {
  $schema: 'http://json-schema.org/schema',
  description: 'The small executor.',
  type: 'object',
  properties: {
    fix: { description: 'Write the fixes.', type: 'boolean', default: false },
    files: { description: 'The files linted.', type: 'array', items: { type: 'string' } },
  },
  required: ['files'],
  additionalProperties: false,
}

/** The schema as the fix writes it. */
const WRITTEN = `${stringify(SCHEMA, null, 2)}\n`

/** The fix's advice, which ends every message about a difference. */
const ADVICE = 'The schema is generated from the options of index.ts: run the fix to write it anew.'

/**
 * The schema written with one change.
 *
 * @param change - Changes a copy of the schema in place
 * @returns The changed schema's text
 */
function changed(change: (schema: typeof SCHEMA & Record<string, unknown>) => void): string {
  const copy = structuredClone(SCHEMA) as typeof SCHEMA & Record<string, unknown>
  change(copy)
  return `${stringify(copy, null, 2)}\n`
}

testRule(rule, {
  valid: [
    { name: 'the schema the options imply', path: SMALL, text: WRITTEN },
    { name: 'the same schema written on one line', path: SMALL, text: stringify(SCHEMA) },
    {
      name: 'the schema of an entry that gives no description',
      path: join(workspace.plain, 'src', 'schema.json'),
      text: stringify({
        $schema: 'http://json-schema.org/schema',
        type: 'object',
        properties: { only: { description: 'The one option.', type: 'string' } },
        additionalProperties: false,
      }),
    },
    { name: 'a file no manifest entry names as its schema', path: join(workspace.tooling, 'src', 'other.json'), text: '{}' },
    { name: 'a file of a project whose generators manifest is missing', path: join(workspace.bare, 'src', 'schema.json'), text: '{}' },
    { name: 'a file of a project that names no manifest', path: join(workspace.root, 'libs', 'lib', 'schema.json'), text: '{}' },
    { name: 'a file no project holds', path: join(workspace.root, 'stray', 'schema.json'), text: '{}' },
    { name: 'a file outside any workspace', path: join(workspace.root, '..', 'schema.json'), text: '{}' },
  ],
  invalid: [
    {
      name: 'a default the options imply and the schema lacks',
      path: SMALL,
      text: changed((schema) => {
        schema.properties.fix = { description: 'Write the fixes.', type: 'boolean' } as typeof schema.properties.fix
      }),
      errors: [{ message: `/properties/fix/default is missing, where the options imply false. ${ADVICE}`, line: 6, column: 12 }],
      output: WRITTEN,
    },
    {
      name: 'a keyword the options do not imply',
      path: SMALL,
      text: changed((schema) => {
        schema['title'] = 'Small'
      }),
      errors: [{ message: `/title is not implied by the options. ${ADVICE}`, line: 23, column: 12 }],
      output: WRITTEN,
    },
    {
      name: 'a type other than the one declared',
      path: SMALL,
      text: changed((schema) => {
        schema.properties.fix.type = 'string'
      }),
      errors: [{ message: `/properties/fix/type is "string", where the options imply "boolean". ${ADVICE}`, line: 8, column: 15 }],
      output: WRITTEN,
    },
    {
      name: 'a required option the type leaves optional',
      path: SMALL,
      text: changed((schema) => {
        schema.required = ['files', 'fix']
      }),
      errors: [{ message: `/required/1 is not implied by the options. ${ADVICE}`, line: 21, column: 5 }],
      output: WRITTEN,
    },
    {
      name: 'a required option left out',
      path: SMALL,
      text: changed((schema) => {
        schema.required = []
      }),
      errors: [{ message: `/required/0 is missing, where the options imply "files". ${ADVICE}`, line: 19, column: 15 }],
      output: WRITTEN,
    },
    {
      name: 'a required option misspelled',
      path: SMALL,
      text: changed((schema) => {
        schema.required = ['fils']
      }),
      errors: [{ message: `/required/0 is "fils", where the options imply "files". ${ADVICE}`, line: 20, column: 5 }],
      output: WRITTEN,
    },
    {
      name: 'options in another order than declared',
      path: SMALL,
      text: changed((schema) => {
        const { fix, files } = schema.properties
        schema.properties = { files, fix } as typeof schema.properties
      }),
      errors: [{ message: `/properties lists its keys in another order than the options. ${ADVICE}`, line: 5, column: 17 }],
      output: WRITTEN,
    },
    {
      name: 'a document that is no object, quoted short',
      path: SMALL,
      text: '[]\n',
      errors: [
        {
          message: `The schema is [], where the options imply {"$schema":"http://json-schema.org/schema","description":"T…. ${ADVICE}`,
          line: 1,
          column: 1,
        },
      ],
      output: WRITTEN,
    },
    {
      name: 'a tag the options cannot carry, with no fix',
      path: join(workspace.tooling, 'src', 'executors', 'tagged', 'schema.json'),
      text: '{}\n',
      errors: [
        {
          message:
            "name carries @positional, which only a generator's own options take. The schema is generated from the options of index.ts.",
          line: 1,
          column: 1,
        },
      ],
    },
    {
      name: 'a module whose default export takes no options, with no fix',
      path: join(workspace.tooling, 'src', 'generators', 'onearg', 'schema.json'),
      text: '{}\n',
      errors: [
        {
          message:
            "The module's default export takes no options as its second parameter. The schema is generated from the options of index.ts.",
          line: 1,
          column: 1,
        },
      ],
    },
  ],
})
