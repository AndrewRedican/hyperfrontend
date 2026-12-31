import type { ExpectedError } from '@hyperfrontend/linter/testing'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import rule from './project-publication.ts'

const PROJECTS = createTempDir({
  prefix: 'lint-project-publication-',
  tree: {
    'published/package.json': JSON.stringify({ name: '@hyperfrontend/logging', version: '1.0.0' }),
    'private/package.json': JSON.stringify({ name: '@hyperfrontend/web-worker', version: '0.0.0', private: true }),
    'bare/README.md': '# bare\n',
  },
})
const PUBLISHED = join(PROJECTS.path, 'published', 'project.json')
const PRIVATE = join(PROJECTS.path, 'private', 'project.json')

const UNTAGGED =
  "This project's package.json is not private, so its package publishes to npm: tag the project 'scope:public', or set \"private\": true in the package.json."
const UNBUILT =
  'A package.json that is not private publishes, and only a library with build and publish targets publishes: add them, or set "private": true in the package.json.'
const PRIVATE_PUBLIC =
  "'scope:public' marks a package npm serves, but this project's package.json is private: tag it 'scope:reserved' when it holds the name for a later release, or 'scope:internal' when it never leaves the repository."
const PRIVATE_PUBLISH = 'A private package cannot publish: remove the publish target, or drop "private": true from the package.json.'
const RESERVED_KIND =
  "'scope:reserved' holds a package name for a later release, which only a library does: tag this project by what it is."

const LIBRARY = '"projectType": "library"'
const PUBLISH_TARGETS = '"targets": { "build": {}, "publish": {} }'

/**
 * The error on the one property of a one-line project file.
 *
 * @param text - The file's text
 * @param key - The key the property is written under
 * @param value - The property's value, as written
 * @param message - The message expected
 * @returns The error, spanning the property
 */
function onProperty(text: string, key: string, value: string, message: string): ExpectedError {
  const start = text.indexOf(`"${key}"`)
  const end = text.indexOf(value, start) + value.length
  return { message, line: 1, column: start + 1, endLine: 1, endColumn: end + 1 }
}

/**
 * The error on the whole of a one-line project file.
 *
 * @param text - The file's text
 * @param message - The message expected
 * @returns The error, spanning the document
 */
function onDocument(text: string, message: string): ExpectedError {
  return { message, line: 1, column: 1, endLine: 1, endColumn: text.length + 1 }
}

const UNTAGGED_TEXT = `{ ${LIBRARY}, ${PUBLISH_TARGETS}, "tags": ["type:util", "scope:internal"] }`
const NOTHING = '{}'
const PRIVATE_PUBLIC_TEXT = `{ ${LIBRARY}, "targets": { "build": {}, "publish": {} }, "tags": ["scope:public"] }`
const RESERVED_APP = '{ "projectType": "application", "targets": {}, "tags": ["scope:reserved"] }'
const PUBLIC_APP = '{ "projectType": "application", "targets": { "build": {} }, "tags": ["scope:public"] }'
const TARGETS_ARRAY = `{ ${LIBRARY}, "targets": [], "tags": "scope:public" }`

testRule(rule, {
  valid: [
    {
      name: 'a published library tagged public',
      path: PUBLISHED,
      text: `{ ${LIBRARY}, ${PUBLISH_TARGETS}, "tags": ["type:util", "scope:public"] }`,
    },
    {
      name: 'a reserved library',
      path: PRIVATE,
      text: `{ ${LIBRARY}, "targets": { "test": {} }, "tags": ["type:util", "scope:reserved"] }`,
    },
    {
      name: 'an internal application',
      path: PRIVATE,
      text: '{ "projectType": "application", "targets": { "build": {} }, "tags": ["scope:internal"] }',
    },
    { name: 'a private project without tags', path: PRIVATE, text: NOTHING },
    { name: 'a project without a package.json', path: join(PROJECTS.path, 'bare', 'project.json'), text: '{ "tags": ["scope:public"] }' },
    { name: 'another file beside a published package', path: join(PROJECTS.path, 'published', 'tsconfig.json'), text: NOTHING },
    { name: 'a project file that is not an object', path: PUBLISHED, text: '[]' },
  ],
  invalid: [
    {
      name: 'a published library tagged internal',
      path: PUBLISHED,
      text: UNTAGGED_TEXT,
      errors: [onProperty(UNTAGGED_TEXT, 'tags', ']', UNTAGGED)],
    },
    {
      name: 'a published package with neither tags, kind nor targets',
      path: PUBLISHED,
      text: NOTHING,
      errors: [onDocument(NOTHING, UNTAGGED), onDocument(NOTHING, UNBUILT)],
    },
    {
      name: 'a published application',
      path: PUBLISHED,
      text: PUBLIC_APP,
      errors: [onProperty(PUBLIC_APP, 'targets', '{} }', UNBUILT)],
    },
    {
      name: 'a published library whose targets and tags are not written as their shapes',
      path: PUBLISHED,
      text: TARGETS_ARRAY,
      errors: [onProperty(TARGETS_ARRAY, 'targets', '[]', UNBUILT), onProperty(TARGETS_ARRAY, 'tags', '"scope:public"', UNTAGGED)],
    },
    {
      name: 'a private library tagged public with a publish target',
      path: PRIVATE,
      text: PRIVATE_PUBLIC_TEXT,
      errors: [
        onProperty(PRIVATE_PUBLIC_TEXT, 'targets', '{} }', PRIVATE_PUBLISH),
        onProperty(PRIVATE_PUBLIC_TEXT, 'tags', ']', PRIVATE_PUBLIC),
      ],
    },
    {
      name: 'an application tagged reserved',
      path: PRIVATE,
      text: RESERVED_APP,
      errors: [onProperty(RESERVED_APP, 'tags', ']', RESERVED_KIND)],
    },
  ],
})

describe('the disposable projects', () => {
  it('are removed at the end', () => {
    PROJECTS.remove()
    expect(existsSync(PROJECTS.path)).toBe(false)
  })
})
