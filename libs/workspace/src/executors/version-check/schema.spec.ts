import type { ExecutorSchema } from '../../runner/executors'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KNOWN_HOSTS } from '@hyperfrontend/forge/hosts'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { withDefaults } from '../../runner/executors'

/** One shape the `repository` setting takes, as far as these cases read it. */
interface RepositoryBranch {
  readonly properties?: {
    readonly hosts?: {
      readonly additionalProperties: { readonly properties: { readonly kind: { readonly enum: readonly string[] } } }
    }
  }
}

/** The parts of the schema these cases read: the shapes of the `repository` setting and the explicit repository they name. */
interface RepositorySchema {
  readonly properties: { readonly repository: { readonly oneOf: readonly RepositoryBranch[] } }
  readonly definitions: { readonly RepositoryConfig: { readonly properties: { readonly platform: { readonly enum: readonly string[] } } } }
}

const schema = parse(readFileSync(join(import.meta.dirname, 'schema.json'), 'utf8')) as RepositorySchema & ExecutorSchema
const hosts = schema.properties.repository.oneOf.find((branch) => branch.properties?.hosts !== undefined)?.properties?.hosts

describe('version-check schema', () => {
  it('lists every known host, and custom and unknown, as a platform', () => {
    expect([...schema.definitions.RepositoryConfig.properties.platform.enum].sort()).toEqual([...KNOWN_HOSTS, 'custom', 'unknown'].sort())
  })

  it('lists every known host as the kind of a declared host', () => {
    expect([...(hosts?.additionalProperties.properties.kind.enum ?? [])].sort()).toEqual([...KNOWN_HOSTS].sort())
  })

  it('leaves the repository unset, so the check reads the root manifest as the version executor does', () => {
    expect(withDefaults({}, schema)['repository']).toBeUndefined()
  })
})
