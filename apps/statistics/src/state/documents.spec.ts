import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { readCollection, TENANT, writeDocument } from './documents'

describe('readCollection', () => {
  it('reads every document of a collection past one page', async () => {
    const metadata = memoryMetadataStore()
    for (let index = 0; index < 201; index += 1) await metadata.put(TENANT, 'facts', `p${index}`, index, null)
    expect((await readCollection(metadata, 'facts')).length).toBe(201)
  })
})

describe('writeDocument', () => {
  it('replaces the version the store holds', async () => {
    const metadata = memoryMetadataStore()
    await writeDocument(metadata, 'facts', '@acme/a', { version: '1.0.0' })
    await writeDocument(metadata, 'facts', '@acme/a', { version: '1.0.1' })
    expect((await metadata.get(TENANT, 'facts', '@acme/a'))?.value).toEqual({ version: '1.0.1' })
  })

  it('throws where the store kept another version than the one it read', async () => {
    const metadata = { ...memoryMetadataStore(), put: () => promiseResolve(null) }
    await expect(writeDocument(metadata, 'facts', '@acme/a', 1)).rejects.toThrow('the document facts/@acme/a changed while it was written')
  })
})
