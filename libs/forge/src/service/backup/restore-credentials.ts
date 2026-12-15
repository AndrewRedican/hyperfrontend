/* lint-disable workspace/lib-require-jsdoc-example */
import type { JsonValue } from '@hyperfrontend/server'
import type { KeyRing } from '@hyperfrontend/server/identity'
import type { Collection, MetadataDocument } from '@hyperfrontend/server/store'
import type { ForgeStores } from '../runtime'
import { randomBytes } from 'node:crypto'
import { asKeyRing, createSessions } from '@hyperfrontend/server/identity'
import { tenantTextStore } from '@hyperfrontend/server/store'
import { unheard } from '../open-stores'
import { registryCollections } from '../registry/documents'

/**
 * Lists every document of a collection, a store page of 200 at a time.
 *
 * @param collection - One of the registry's collections.
 * @param tenant - Whose documents are listed.
 * @returns The documents, in id order.
 */
async function everyDocument<Value extends JsonValue>(
  collection: Collection<Value>,
  tenant: string
): Promise<readonly MetadataDocument<Value>[]> {
  const documents: MetadataDocument<Value>[] = []
  let after: string | undefined
  do {
    const page = await collection.list(tenant, { limit: 200, ...(after === undefined ? {} : { after }) })
    documents.push(...page.data)
    after = page.after
  } while (after !== undefined)
  return documents
}

/**
 * Ends every session of every person a restored database has a profile of. A session lives in its cookie and the stores hold only what
 * was revoked, so a database of the past has forgotten each sign-out since: without this, a cookie signed out of after the backup would
 * open the restored instance. Each person gets a fresh marker, which no cookie sealed before it carries. A person whose first sign-in
 * came after the backup has no profile to find them by, and only a new session key ends their sessions.
 *
 * @param stores - The restored stores.
 * @param tenant - The tenant of the instance the set came from.
 */
export async function endSessions(stores: ForgeStores, tenant: string): Promise<void> {
  // why: a revocation is written without opening or sealing a cookie, so the ring is one that no cookie was sealed under
  const keys = asKeyRing().read(`restore:${randomBytes(32).toString('base64url')}`) as KeyRing
  const sessions = createSessions({ keys, store: tenantTextStore(stores.keyValue, tenant), storePrefix: 'session' })
  const context = { signal: new AbortController().signal, annotate: unheard, report: unheard }
  for (const { value } of await everyDocument(registryCollections(stores.metadata).profiles, tenant)) {
    await sessions.revoke({ issuer: value.issuer, subject: value.subject }, context)
  }
}

/**
 * Deletes every token a restored database holds, with the index that finds a person's.
 *
 * @param stores - The restored stores.
 * @param tenant - The tenant of the instance the set came from.
 */
export async function dropTokens(stores: ForgeStores, tenant: string): Promise<void> {
  const { tokens, tokenOwners } = registryCollections(stores.metadata)
  for (const { id, version } of await everyDocument(tokens, tenant)) await tokens.delete(tenant, id, version)
  for (const { id, version } of await everyDocument(tokenOwners, tenant)) await tokenOwners.delete(tenant, id, version)
}
