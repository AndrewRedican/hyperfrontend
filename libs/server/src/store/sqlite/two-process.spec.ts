import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { bytesOf, codeOf } from '../__test-utils__/harness'
import { APPEND_RECORDS, CLAIM_ENTRY, HOLD_WRITE_LOCK, LEASE_JOB, startChild, TAKE_ENTRY } from './__test-utils__/child-process'
import { engine, openTempStores, withHandle } from './__test-utils__/temp-stores'

const directory = useTempDir({ prefix: 'hf-sqlite-two-' })

// note: How many times a race is run in one test: each round is a new instant on which both processes are released.
const ROUNDS = 5

const HELD_ROW = "INSERT INTO kv (tenant, key, value, created_at, expires_at) VALUES ('acme', 'from-child', x'07', 1, NULL)"

/**
 * Names the file whose appearance releases the child of a round.
 *
 * @param round - Which of the races of a test the file releases, from 0.
 * @returns The path below the directory of the running test.
 */
const goFile = (round: number): string => join(directory.path, `go-${round}`)

describe('two processes on one SQLite file', () => {
  it('runs on a Node.js that provides node:sqlite', () => {
    expect(engine()).toBeDefined()
  })

  it('SQ-21 rejects a write with store-busy after the busy timeout while a second process holds the write lock, and writes once it has committed', async () => {
    const { stores, path } = openTempStores(directory.path, { busyTimeoutMs: 100 })
    const child = startChild(HOLD_WRITE_LOCK, [path, '', HELD_ROW])
    await child.line()
    const started = performance.now()
    const held = await codeOf(stores.keyValue.set('acme', 'mine', bytesOf('value')))
    const waitedMs = performance.now() - started
    child.send('commit')
    await child.line()
    const exit = await child.ended
    const after = await codeOf(stores.keyValue.set('acme', 'mine', bytesOf('value')))
    await stores.close()
    expect({ held, waited: waitedMs >= 90, exit, after }).toEqual({ held: 'store-busy', waited: true, exit: 0, after: 'resolved' })
  })

  it('reads while a second process holds the write lock, and sees its row the moment it has committed', async () => {
    const { stores, path } = openTempStores(directory.path, { busyTimeoutMs: 100 })
    await stores.keyValue.set('acme', 'mine', bytesOf('value'))
    const child = startChild(HOLD_WRITE_LOCK, [path, '', HELD_ROW])
    await child.line()
    const during = [(await stores.keyValue.get('acme', 'mine'))?.key, await stores.keyValue.get('acme', 'from-child')]
    child.send('commit')
    await child.line()
    await child.ended
    const after = [...((await stores.keyValue.get('acme', 'from-child'))?.value ?? [])]
    await stores.close()
    expect({ during, after }).toEqual({ during: ['mine', null], after: [7] })
  })

  it('SQ-22 gives an entry to exactly one of two processes that take it on one instant', async () => {
    const { stores, path } = openTempStores(directory.path, { busyTimeoutMs: 5000 })
    const winners: number[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      await stores.keyValue.set('acme', 'code', bytesOf('sealed'))
      const child = startChild(TAKE_ENTRY, [path, goFile(round)])
      await child.line()
      writeFileSync(goFile(round), '')
      const mine = (await stores.keyValue.take('acme', 'code')) !== null
      const theirs = JSON.parse(await child.line()) as boolean
      await child.ended
      winners.push(Number(mine) + Number(theirs))
    }
    await stores.close()
    expect(winners).toEqual([1, 1, 1, 1, 1])
  })

  it('lets exactly one of two processes write a key from absent on one instant', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { busyTimeoutMs: 5000 })
    const winners: number[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      await stores.keyValue.delete('acme', 'claim')
      const child = startChild(CLAIM_ENTRY, [path, goFile(round), `${clock.now()}`])
      await child.line()
      writeFileSync(goFile(round), '')
      const mine = await stores.keyValue.compareAndSet('acme', 'claim', null, bytesOf('parent'))
      const theirs = JSON.parse(await child.line()) as boolean
      await child.ended
      winners.push(Number(mine) + Number(theirs))
    }
    await stores.close()
    expect(winners).toEqual([1, 1, 1, 1, 1])
  })

  it('leases a job to exactly one of two processes that ask on one instant', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { busyTimeoutMs: 5000 })
    const leased: number[] = []
    for (let round = 0; round < ROUNDS; round += 1) {
      await stores.jobs.enqueue('acme', 'webhooks', { round })
      const child = startChild(LEASE_JOB, [path, goFile(round), `${clock.now()}`])
      await child.line()
      writeFileSync(goFile(round), '')
      const mine = (await stores.jobs.lease('webhooks', { leaseMs: 30000 })).length
      const theirs = JSON.parse(await child.line()) as number
      await child.ended
      leased.push(mine + theirs)
    }
    await stores.close()
    expect(leased).toEqual([1, 1, 1, 1, 1])
  })

  it('counts for a tenant without a gap and without a repeat while two processes append to its log', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { busyTimeoutMs: 5000 })
    const child = startChild(APPEND_RECORDS, [path, goFile(0), '200', `${clock.now()}`])
    await child.line()
    writeFileSync(goFile(0), '')
    const mine: string[] = []
    for (let count = 0; count < 200; count += 1) {
      mine.push((await stores.audit.append('acme', { action: 'push', actor: null, target: 'parent' })).id)
    }
    const theirs = JSON.parse(await child.line()) as number
    await child.ended
    const places = withHandle(path, (handle) => handle.prepare("SELECT seq FROM audit WHERE tenant = 'acme' ORDER BY seq").all())
    await stores.close()
    expect({ mine: new Set(mine).size, theirs, places: places.map((row) => row['seq']) }).toEqual({
      mine: 200,
      theirs: 200,
      places: Array.from({ length: 400 }, (_, index) => index + 1),
    })
  })

  it('reads through a cursor the records a second process appended meanwhile, each once', async () => {
    const { stores, clock, path } = openTempStores(directory.path, { busyTimeoutMs: 5000 })
    await stores.audit.append('acme', { action: 'push', actor: null, target: 'parent' })
    const cursor = (await stores.audit.read('acme')).before
    const child = startChild(APPEND_RECORDS, [path, goFile(0), '3', `${clock.now()}`])
    await child.line()
    writeFileSync(goFile(0), '')
    await child.line()
    await child.ended
    const page = await stores.audit.read('acme', { before: cursor })
    await stores.close()
    expect(page.data.map((record) => `${record.id}:${record.target}`)).toEqual(['4:child', '3:child', '2:child'])
  })
})
