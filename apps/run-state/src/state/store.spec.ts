import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runRunState, TENANT } from '../__test-utils__/run'
import { faultyMetadata } from '../__test-utils__/stores'
import { stateStore } from './store'

describe('stateStore', () => {
  it('creates a document only where there is none', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    expect([await state.create('planned', 'a', { run: '1' }), await state.create('planned', 'a', { run: '2' })]).toEqual([true, false])
  })

  it('lists the documents after the id given', async () => {
    const state = stateStore(memoryMetadataStore(), TENANT)
    for (const id of ['a/1', 'a/2', 'a/3', 'b/1']) {
      await state.create('by-time', id, {})
    }
    const page = await state.list('by-time', 'a/', 1, 'a/1')
    expect({ ids: page.data.map(({ id }) => id), more: page.more }).toEqual({ ids: ['a/2'], more: true })
  })
})

describe('a write against a store where another write always comes first', () => {
  let service: Running

  before(async () => {
    const metadata = faultyMetadata(memoryMetadataStore(), { put: (collection) => (collection === 'runs' ? 'lose' : undefined) })
    service = await runRunState({ stores: { metadata } })
  })

  after(async () => {
    await service.stop()
  })

  it('answers 503 with the time to wait after sixteen tries', async () => {
    const answer = await service.session({ kind: 'main', run: '1' }).open()
    expect({ status: answer.status, wait: answer.headers.get('retry-after') }).toEqual({ status: 503, wait: '1' })
  })
})
