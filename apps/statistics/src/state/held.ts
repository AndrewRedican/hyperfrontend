import type { MetadataStore } from '@hyperfrontend/server/store'
import type { History } from '../collector/collect'
import type { FactsDocument } from '../facts/facts'
import type { RepositoryDocument } from '../repository/turn'
import type { SizeEntry } from '../sizes/model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { FACTS } from '../facts/facts'
import { REPOSITORY, REPOSITORY_ID } from '../repository/turn'
import { SIZES } from '../sizes/model'
import { readCollection, TENANT } from './documents'
import { readHistory } from './history'

/** Everything the service draws and answers from, held in memory and replaced as each schedule writes. */
export interface Held {
  /** The download history, or null before any collection. */
  history: History | null
  /** The JSON text of each package's history document as last written or read. */
  readonly stored: Map<string, string>
  /** Each package's facts, by full name. */
  readonly facts: Map<string, FactsDocument>
  /** The repository's document, or null before its first reading. */
  repository: RepositoryDocument | null
  /** Each package's size entries, by full name and then by version. */
  readonly sizes: Map<string, Map<string, SizeEntry>>
}

/**
 * Reads every document the store holds into memory: the history, each tracked package's facts and size entries, and the repository's. A
 * document of a package no longer tracked is left out.
 *
 * @param metadata - Where the documents are kept.
 * @param packages - The tracked packages, in order.
 * @returns What the service holds at boot.
 *
 * @example Booting on a volume an earlier deployment filled
 * ```typescript
 * declare const metadata: MetadataStore
 *
 * const held = await readHeld(metadata, config.immutable.packages)
 * held.facts.get('@hyperfrontend/nexus')?.version // => '3.0.6'
 * ```
 */
export async function readHeld(metadata: MetadataStore, packages: readonly string[]): Promise<Held> {
  const stored = createMap<string, string>()
  const history = await readHistory(metadata, packages, stored)
  const facts = createMap<string, FactsDocument>()
  for (const document of await readCollection(metadata, FACTS)) {
    if (packages.includes(document.id)) facts.set(document.id, document.value as FactsDocument)
  }
  const sizes = createMap<string, Map<string, SizeEntry>>()
  for (const document of await readCollection(metadata, SIZES)) {
    // why: an entry's id is `<package>/<version>`, and a version holds no slash
    const at = document.id.lastIndexOf('/')
    const name = document.id.slice(0, at)
    if (!packages.includes(name)) continue
    const versions = sizes.get(name) ?? createMap<string, SizeEntry>()
    versions.set(document.id.slice(at + 1), document.value as unknown as SizeEntry)
    sizes.set(name, versions)
  }
  const repository = await metadata.get(TENANT, REPOSITORY, REPOSITORY_ID)
  return { history, stored, facts, repository: repository === null ? null : (repository.value as RepositoryDocument), sizes }
}
