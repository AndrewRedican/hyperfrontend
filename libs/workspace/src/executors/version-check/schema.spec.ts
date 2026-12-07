import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { KNOWN_HOSTS } from '@hyperfrontend/forge/hosts'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'

/** The part of the schema these cases read: the object form of the `repository` setting. */
interface RepositorySchema {
  readonly properties: {
    readonly repository: {
      readonly oneOf: readonly [
        unknown,
        {
          readonly properties: {
            readonly platform: { readonly enum: readonly string[] }
            readonly hosts: {
              readonly additionalProperties: { readonly properties: { readonly kind: { readonly enum: readonly string[] } } }
            }
          }
        },
      ]
    }
  }
}

const repository = (parse(readFileSync(join(import.meta.dirname, 'schema.json'), 'utf8')) as RepositorySchema).properties.repository
  .oneOf[1].properties

describe('version-check schema', () => {
  it('lists every known host, then custom and unknown, as a platform', () => {
    expect(repository.platform.enum).toEqual([...KNOWN_HOSTS, 'custom', 'unknown'])
  })

  it('lists every known host as the kind of a declared host', () => {
    expect(repository.hosts.additionalProperties.properties.kind.enum).toEqual([...KNOWN_HOSTS])
  })
})
