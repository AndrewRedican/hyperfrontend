import type { JsonValue } from '../../service/run-contract'
import type { MetadataDocument, MetadataPage, MetadataStore } from '../contract'
import type { ConformanceApi, MetadataHarness, Opened } from './conformance-api'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isInteger, NUMBER_NaN } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { withStore } from './conformance-api'
import { metadataMemberCases } from './conformance-members'
import { codeOf } from './harness'

/** One case of the run, given a store of its own. */
type Case = (opened: Opened<MetadataStore>) => Promise<void>

const INVALID = 'store-argument-invalid'

const BAD_COLLECTIONS: readonly string[] = ['', 'Releases', '1releases', 'rel_eases', 'r'.repeat(64)]

const BAD_IDS: readonly string[] = ['', 'a b', 'a%1', 'clé', 'i'.repeat(257)]

/**
 * Writes a document that must be written, and answers it.
 *
 * @param store - The store under test.
 * @param id - The id in the collection `releases` of the tenant `acme`.
 * @param value - The value to write.
 * @param expectedVersion - The version expected, or `null` to create.
 * @returns The document as stored.
 * @throws {Error} When the expectation did not hold, which fails the case.
 */
async function written(
  store: MetadataStore,
  id: string,
  value: JsonValue,
  expectedVersion: number | null = null
): Promise<MetadataDocument> {
  const document = await store.put('acme', 'releases', id, value, expectedVersion)
  if (document === null) {
    throw createError(`The store wrote nothing under "${id}".`)
  }
  return document
}

/**
 * Lists the ids of a page.
 *
 * @param page - A page a listing returned.
 * @returns The ids in the order of the page.
 */
function idsOf(page: MetadataPage): string[] {
  return page.data.map((document) => document.id)
}

/**
 * Measures how far apart the versions of two documents of the tenant `acme` are, written one after the other.
 *
 * @param store - The store under test.
 * @param between - Runs between the two writes.
 * @returns The second version minus the first.
 */
async function versionSpread(store: MetadataStore, between: () => Promise<void>): Promise<number> {
  const first = await written(store, 'clock', { step: 1 })
  await between()
  return (await written(store, 'koi', { step: 1 })).version - first.version
}

/**
 * Registers the cases of `get`, `put` and `delete`: M-1 to M-15 and M-26.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function versionCases(api: ConformanceApi, harness: MetadataHarness): void {
  const { unitMs: unit } = harness
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))

  run('M-1 get of an unknown id is null', async ({ store }) => {
    api.expect(await store.get('acme', 'releases', 'missing')).toEqual(null)
  })
  if (harness.exact) {
    run('M-2 a creating put resolves with the document, its two times equal to the clock', async ({ store, pass }) => {
      const first = await written(store, 'first', { name: 'first' })
      await pass(7)
      const second = await written(store, 'second', { name: 'second' })
      api
        .expect({
          tenant: second.tenant,
          collection: second.collection,
          id: second.id,
          value: second.value,
          created: second.createdAt - first.createdAt,
          updated: second.updatedAt - first.createdAt,
        })
        .toEqual({ tenant: 'acme', collection: 'releases', id: 'second', value: { name: 'second' }, created: 7, updated: 7 })
    })
  } else {
    run('M-2r the two times of a new document are equal and a positive integer', async ({ store }) => {
      const document = await written(store, 'first', { name: 'first' })
      api
        .expect({ equal: document.createdAt === document.updatedAt, whole: isInteger(document.createdAt) && document.createdAt > 0 })
        .toEqual({ equal: true, whole: true })
    })
  }
  run('M-3 get returns the value', async ({ store }) => {
    await written(store, 'clock@1.4.0', { name: 'clock', files: [1, 2], nested: { visible: true, note: null } })
    api
      .expect((await store.get('acme', 'releases', 'clock@1.4.0'))?.value)
      .toEqual({ name: 'clock', files: [1, 2], nested: { visible: true, note: null } })
  })
  run('M-4 a creating put over a document is null and the document is unchanged', async ({ store }) => {
    const first = await written(store, 'clock', { step: 1 })
    const second = await store.put('acme', 'releases', 'clock', { step: 2 }, null)
    api.expect({ second, held: await store.get('acme', 'releases', 'clock') }).toEqual({ second: null, held: first })
  })
  run(
    'M-5 a replacing put with the right version resolves with a greater version, the same createdAt and a new updatedAt',
    async ({ store, pass }) => {
      const first = await written(store, 'clock', { step: 1 })
      await pass(10 * unit)
      const second = await written(store, 'clock', { step: 2 }, first.version)
      api
        .expect({
          greater: second.version > first.version,
          created: second.createdAt === first.createdAt,
          later: second.updatedAt > first.updatedAt,
          value: second.value,
        })
        .toEqual({ greater: true, created: true, later: true, value: { step: 2 } })
    }
  )
  run('M-6 a replacing put with another version is null', async ({ store }) => {
    const first = await written(store, 'clock', { step: 1 })
    const second = await store.put('acme', 'releases', 'clock', { step: 2 }, first.version + 1)
    api.expect({ second, held: (await store.get('acme', 'releases', 'clock'))?.value }).toEqual({ second: null, held: { step: 1 } })
  })
  run('M-7 a replacing put of an absent document is null', async ({ store }) => {
    const answer = await store.put('acme', 'releases', 'missing', { step: 1 }, 1)
    api.expect({ answer, held: await store.get('acme', 'releases', 'missing') }).toEqual({ answer: null, held: null })
  })
  run('M-8 delete is true with the right version', async ({ store }) => {
    const first = await written(store, 'clock', { step: 1 })
    api
      .expect([await store.delete('acme', 'releases', 'clock', first.version), await store.get('acme', 'releases', 'clock')])
      .toEqual([true, null])
  })
  run('M-9 delete is false with another version', async ({ store }) => {
    const first = await written(store, 'clock', { step: 1 })
    api
      .expect([await store.delete('acme', 'releases', 'clock', first.version + 1), (await store.get('acme', 'releases', 'clock'))?.version])
      .toEqual([false, first.version])
  })
  run('M-10 delete is false for an absent document', async ({ store }) => {
    api.expect(await store.delete('acme', 'releases', 'missing', 1)).toEqual(false)
  })
  run('M-11 a document deleted and created again has a version greater than any it had', async ({ store }) => {
    const first = await written(store, 'clock', { step: 1 })
    const second = await written(store, 'clock', { step: 2 }, first.version)
    await store.delete('acme', 'releases', 'clock', second.version)
    api.expect((await written(store, 'clock', { step: 3 })).version > second.version).toEqual(true)
  })
  run('M-12 a put with a version read before that delete is null', async ({ store }) => {
    const first = await written(store, 'clock', { step: 1 })
    await store.delete('acme', 'releases', 'clock', first.version)
    await written(store, 'clock', { step: 2 })
    api.expect(await store.put('acme', 'releases', 'clock', { step: 3 }, first.version)).toEqual(null)
  })
  run('M-13 of two replacing puts with one version started together, exactly one resolves with a document', async ({ store }) => {
    const first = await written(store, 'clock', { step: 1 })
    const answers = await promiseAll([
      store.put('acme', 'releases', 'clock', { by: 'left' }, first.version),
      store.put('acme', 'releases', 'clock', { by: 'right' }, first.version),
    ])
    api.expect(answers.filter((answer) => answer !== null).length).toEqual(1)
  })
  run('M-13 of two creating puts started together, exactly one resolves with a document', async ({ store }) => {
    const answers = await promiseAll([
      store.put('acme', 'releases', 'clock', { by: 'left' }, null),
      store.put('acme', 'releases', 'clock', { by: 'right' }, null),
    ])
    api.expect(answers.filter((answer) => answer !== null).length).toEqual(1)
  })
  run('M-14 one id in two tenants holds two documents', async ({ store }) => {
    await store.put('acme', 'releases', 'clock', { of: 'acme' }, null)
    await store.put('globex', 'releases', 'clock', { of: 'globex' }, null)
    api
      .expect([(await store.get('acme', 'releases', 'clock'))?.value, (await store.get('globex', 'releases', 'clock'))?.value])
      .toEqual([{ of: 'acme' }, { of: 'globex' }])
  })
  run('M-15 one id in two collections holds two documents', async ({ store }) => {
    await store.put('acme', 'releases', 'clock', { in: 'releases' }, null)
    await store.put('acme', 'runs', 'clock', { in: 'runs' }, null)
    api
      .expect([
        (await store.get('acme', 'releases', 'clock'))?.value,
        (await store.get('acme', 'runs', 'clock'))?.value,
        idsOf(await store.list('acme', 'runs')),
      ])
      .toEqual([{ in: 'releases' }, { in: 'runs' }, ['clock']])
  })
  run('M-26 the versions of one tenant do not move when another tenant writes', async ({ store }) => {
    let alone = 0
    await withStore(harness, async (control) => {
      alone = await versionSpread(control.store, async () => undefined)
    })
    const beside = await versionSpread(store, async () => {
      for (const id of ['a', 'b', 'c']) {
        await store.put('globex', 'releases', id, { busy: true }, null)
      }
    })
    api.expect(beside).toEqual(alone)
  })
  run('a returned document is frozen and its value is a copy the caller owns', async ({ store }) => {
    const document = await written(store, 'clock', { step: 1 })
    api.expect([isFrozen(document), isFrozen(document.value)]).toEqual([true, false])
  })
}

/**
 * Registers the cases of `list`, of what is stored and of refused arguments: M-16 to M-25.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 */
function listCases(api: ConformanceApi, harness: MetadataHarness): void {
  const { maxDocumentBytes } = harness
  const run = (name: string, body: Case): void => api.it(name, () => withStore(harness, body))
  const createAll = async (store: MetadataStore, ids: readonly string[]): Promise<void> => {
    for (const id of ids) {
      await written(store, id, { id })
    }
  }

  run('M-16 list is in ascending order of id', async ({ store }) => {
    await createAll(store, ['b', 'a/2', 'B', 'a/10', '~', '0'])
    api.expect(idsOf(await store.list('acme', 'releases'))).toEqual(['0', 'B', 'a/10', 'a/2', 'b', '~'])
  })
  run('M-17 the prefix a/ matches a/1 and none of A/1, a_1 and b', async ({ store }) => {
    await createAll(store, ['a/1', 'A/1', 'a_1', 'b'])
    api.expect(idsOf(await store.list('acme', 'releases', { prefix: 'a/' }))).toEqual(['a/1'])
  })
  run('M-18 walking by after visits every document once, and the last page has no after', async ({ store }) => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    await createAll(store, ids)
    const visited: string[] = []
    const cursors: (string | undefined)[] = []
    for (let after: string | undefined, walking = true; walking; walking = after !== undefined) {
      const page: MetadataPage = await store.list('acme', 'releases', { limit: 3, after })
      visited.push(...idsOf(page))
      cursors.push(page.after)
      after = page.after
    }
    api.expect({ visited, cursors }).toEqual({ visited: ids, cursors: ['c', 'f', undefined] })
  })
  run('M-18 a page that ends at the last document has no after', async ({ store }) => {
    await createAll(store, ['a', 'b', 'c', 'd'])
    const page = await store.list('acme', 'releases', { limit: 2, after: 'b' })
    api.expect({ ids: idsOf(page), after: page.after }).toEqual({ ids: ['c', 'd'], after: undefined })
  })
  run('M-18 the default limit is 50', async ({ store }) => {
    const ids: string[] = []
    for (let place = 100; place < 160; place += 1) {
      ids.push(`r-${place}`)
    }
    await createAll(store, ids)
    const page = await store.list('acme', 'releases')
    api.expect({ listed: page.data.length, after: page.after }).toEqual({ listed: 50, after: 'r-149' })
  })
  run('M-19 a document created behind the cursor during a walk is not visited, and none is visited twice', async ({ store }) => {
    await createAll(store, ['b', 'd', 'f', 'h'])
    const first = await store.list('acme', 'releases', { limit: 2 })
    await createAll(store, ['a', 'c', 'g'])
    const rest = await store.list('acme', 'releases', { limit: 10, after: first.after })
    api.expect([...idsOf(first), ...idsOf(rest)]).toEqual(['b', 'd', 'f', 'g', 'h'])
  })
  run('M-20 a cursor outside the prefix is store-cursor-invalid', async ({ store }) => {
    await createAll(store, ['a/1', 'b/1'])
    api
      .expect([
        await codeOf(store.list('acme', 'releases', { prefix: 'a/', after: 'b/1' })),
        await codeOf(store.list('acme', 'releases', { after: 'not an id' })),
      ])
      .toEqual(['store-cursor-invalid', 'store-cursor-invalid'])
  })
  run('M-21 a value with an undefined member and a NaN is stored and read as its JSON text gives it', async ({ store }) => {
    const value = { kept: 1, gone: undefined, size: NUMBER_NaN, list: [undefined, 2] } as unknown as JsonValue
    const stored = await written(store, 'clock', value)
    api.expect([stored.value, (await store.get('acme', 'releases', 'clock'))?.value]).toEqual([
      { kept: 1, size: null, list: [null, 2] },
      { kept: 1, size: null, list: [null, 2] },
    ])
  })
  run('M-21 a lone surrogate in a document is read back equal', async ({ store }) => {
    await written(store, 'clock', { broken: 'half \uD83D', whole: 'déjà \u{1F41F}' })
    api.expect((await store.get('acme', 'releases', 'clock'))?.value).toEqual({ broken: 'half \uD83D', whole: 'déjà \u{1F41F}' })
  })
  run('M-22 changing the value after put, or a value that was read, does not change what is stored', async ({ store }) => {
    const value = { steps: [1, 2], name: 'first' }
    const stored = await written(store, 'clock', value)
    value.steps.push(3)
    value.name = 'changed'
    ;(stored.value as Record<string, JsonValue>)['name'] = 'changed'
    const read = await store.get('acme', 'releases', 'clock')
    ;(read?.value as Record<string, JsonValue>)['name'] = 'changed'
    api.expect((await store.get('acme', 'releases', 'clock'))?.value).toEqual({ steps: [1, 2], name: 'first' })
  })
  run('M-23 a document over the bound is store-value-too-large', async ({ store }) => {
    // note: a string of n characters is n + 2 bytes of JSON text
    api
      .expect([
        await codeOf(store.put('acme', 'releases', 'largest', 'x'.repeat(maxDocumentBytes - 2), null)),
        await codeOf(store.put('acme', 'releases', 'larger', 'x'.repeat(maxDocumentBytes - 1), null)),
        await codeOf(store.put('acme', 'releases', 'wide', '€'.repeat(maxDocumentBytes / 2), null)),
      ])
      .toEqual(['resolved', 'store-value-too-large', 'store-value-too-large'])
  })
  run('M-24 a BigInt and a cycle are store-argument-invalid', async ({ store }) => {
    const cycle: Record<string, unknown> = {}
    cycle['self'] = cycle
    api
      .expect([
        await codeOf(store.put('acme', 'releases', 'big', { count: BigInt(1) } as unknown as JsonValue, null)),
        await codeOf(store.put('acme', 'releases', 'cycle', cycle as JsonValue, null)),
        await codeOf(store.put('acme', 'releases', 'nothing', undefined as unknown as JsonValue, null)),
      ])
      .toEqual([INVALID, INVALID, INVALID])
  })
  for (const collection of BAD_COLLECTIONS) {
    run(
      `M-25 the collection "${collection.slice(0, 12)}" of ${collection.length} characters is store-argument-invalid`,
      async ({ store }) => {
        api
          .expect([
            await codeOf(store.get('acme', collection, 'id')),
            await codeOf(store.put('acme', collection, 'id', {}, null)),
            await codeOf(store.delete('acme', collection, 'id', 1)),
            await codeOf(store.list('acme', collection)),
          ])
          .toEqual([INVALID, INVALID, INVALID, INVALID])
      }
    )
  }
  for (const id of BAD_IDS) {
    run(`M-25 the id "${id.slice(0, 12)}" of ${id.length} characters is store-argument-invalid`, async ({ store }) => {
      api
        .expect([
          await codeOf(store.get('acme', 'releases', id)),
          await codeOf(store.put('acme', 'releases', id, {}, null)),
          await codeOf(store.delete('acme', 'releases', id, 1)),
        ])
        .toEqual([INVALID, INVALID, INVALID])
    })
  }
  for (const expectedVersion of [0, -1, 1.5, undefined]) {
    run(`M-25 an expectedVersion of ${expectedVersion} is store-argument-invalid`, async ({ store }) => {
      api
        .expect([
          await codeOf(store.put('acme', 'releases', 'id', {}, expectedVersion as number)),
          await codeOf(store.delete('acme', 'releases', 'id', expectedVersion as number)),
        ])
        .toEqual([INVALID, INVALID])
    })
  }
  run('M-25 a null expectedVersion of delete, a bad tenant, a bad prefix and a bad limit are store-argument-invalid', async ({ store }) => {
    api
      .expect([
        await codeOf(store.delete('acme', 'releases', 'id', null as unknown as number)),
        await codeOf(store.get('', 'releases', 'id')),
        await codeOf(store.list('acme', 'releases', { prefix: 'a b' })),
        await codeOf(store.list('acme', 'releases', { limit: 201 })),
      ])
      .toEqual([INVALID, INVALID, INVALID, INVALID])
  })
  run('a returned page and its list are frozen', async ({ store }) => {
    await createAll(store, ['a'])
    const page = await store.list('acme', 'releases')
    api.expect([isFrozen(page), isFrozen(page.data), isFrozen(page.data[0])]).toEqual([true, true, true])
  })
}

/**
 * Registers the conformance run of a metadata store: one group named `MetadataStore (<label>)` and one case per behaviour the interface promises.
 * It imports no test runner and never touches a clock, so an adapter in another repository runs it as a built-in does.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Running it against a built-in from a spec file
 * ```typescript
 * import { describe, expect, it } from '@hyperfrontend/testing'
 *
 * metadataConformance({ describe, it, expect }, harness)
 * ```
 */
export function metadataConformance(api: ConformanceApi, harness: MetadataHarness): void {
  api.describe(`MetadataStore (${harness.label})`, () => {
    versionCases(api, harness)
    listCases(api, harness)
    metadataMemberCases(api, harness)
  })
}
