import type { AttemptRef } from '@hyperfrontend/forge/runs'
import type { RunStateFetch } from '@hyperfrontend/forge/runs/client'
import type { Running } from './__test-utils__/run'
import { after, before } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { clientOf } from './__test-utils__/client'
import { CHANGE_HEADER, END, ended, endedTask, MAIN_HEADER, PLAN, running } from './__test-utils__/documents'
import { runRunState, SETTINGS } from './__test-utils__/run'

/**
 * Reads the writer of a client that must have one.
 *
 * @param write - The client's writer, or null.
 * @returns The same writer, known not to be null.
 */
function writerOf<Writer>(write: Writer | null): Writer {
  if (write === null) {
    throw createError('the client holds no writer')
  }
  return write
}

describe('the published client, writing runs', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
  })

  after(async () => {
    await service.stop()
  })

  it('writes a change run with a change token', async () => {
    const ref: AttemptRef = { host: 'ci', run: '10', attempt: 1 }
    const write = writerOf(clientOf(service, { proof: { kind: 'change', run: '10' } }).client.write)
    await write.open(ref, CHANGE_HEADER)
    await write.plan(ref, PLAN)
    await write.leg(ref, running('linux'))
    await write.tasks(ref, 'linux', [endedTask('forge:test')])
    await write.close(ref, END)
    const undelivered = await write.settle()
    const attempt = await clientOf(service).client.attempt(ref)
    expect({ undelivered, kind: attempt?.kind, status: attempt?.status, tasks: attempt?.tasks['linux']?.length }).toEqual({
      undelivered: [],
      kind: 'change',
      status: 'ended',
      tasks: 1,
    })
  })

  it('writes a change run with the service key', async () => {
    const ref: AttemptRef = { host: 'keyed', run: '11', attempt: 1 }
    const write = writerOf(clientOf(service, { proof: 'key' }).client.write)
    await write.open(ref, CHANGE_HEADER)
    await write.plan(ref, PLAN)
    const undelivered = await write.settle()
    expect({ undelivered, status: (await clientOf(service).client.attempt(ref))?.status }).toEqual({ undelivered: [], status: 'planned' })
  })

  it('stops writing a run whose path its token does not reach, and lists every write it did not send', async () => {
    const ref: AttemptRef = { host: 'ci', run: '13', attempt: 1 }
    const { client, notices } = clientOf(service, { proof: { kind: 'main', run: '12' } })
    const write = writerOf(client.write)
    await write.open(ref, MAIN_HEADER)
    await write.plan(ref, PLAN)
    const undelivered = await write.settle()
    expect({ undelivered: undelivered.map(({ write: which, why, detail }) => [which, why, detail]), notices: notices.length }).toEqual({
      undelivered: [
        ['open', 'stopped', 'scope'],
        ['plan', 'stopped', 'scope'],
      ],
      notices: 1,
    })
  })

  it('loses a write whose prerequisite it was never given, once the service still lacks it', async () => {
    const ref: AttemptRef = { host: 'ci', run: '14', attempt: 1 }
    const write = writerOf(clientOf(service, { proof: { kind: 'main', run: '14' } }).client.write)
    await write.leg(ref, running('linux'))
    expect(await write.settle()).toEqual([
      { write: 'leg', ref, name: 'linux', tasks: [], ends: false, why: 'refused', detail: 'attempt-unknown' },
    ])
  })

  it('refuses, before it sends, a write for another host than its own', async () => {
    const ref: AttemptRef = { host: 'loose', run: '15', attempt: 1 }
    const write = writerOf(clientOf(service, { proof: { kind: 'main', run: '15' } }).client.write)
    await write.open(ref, MAIN_HEADER)
    expect((await write.settle()).map(({ why, detail }) => [why, detail])).toEqual([['refused', 'host']])
  })

  it('reads as a failure a leg two writers ended differently', async () => {
    const ref: AttemptRef = { host: 'ci', run: '16', attempt: 1 }
    const first = writerOf(clientOf(service, { proof: { kind: 'main', run: '16' } }).client.write)
    const second = writerOf(clientOf(service, { proof: { kind: 'main', run: '16' } }).client.write)
    await first.open(ref, MAIN_HEADER)
    await first.plan(ref, PLAN)
    await first.leg(ref, ended('linux'))
    await first.settle()
    await second.leg(ref, { ...ended('linux'), complete: false })
    const undelivered = await second.settle()
    const legs = await clientOf(service).client.legs(ref)
    expect({ undelivered, legs: legs.map(({ leg, outcome, conflict }) => [leg, outcome, conflict]) }).toEqual({
      undelivered: [],
      legs: [['linux', 'failure', true]],
    })
  })

  it('asks for a fresh token once the one it holds nears its end', async () => {
    const ref: AttemptRef = { host: 'ci', run: '17', attempt: 1 }
    const { client, asked } = clientOf(service, { proof: { kind: 'main', run: '17' } })
    const write = writerOf(client.write)
    await write.open(ref, MAIN_HEADER)
    await write.settle()
    service.clock.now += 250000
    await write.plan(ref, PLAN)
    expect({ undelivered: await write.settle(), asked }).toEqual({ undelivered: [], asked: ['run-state', 'run-state'] })
  })
})

describe('the published client, reading a list of runs', () => {
  let service: Running

  before(async () => {
    service = await runRunState()
    for (const run of ['1', '2', '3', '4', '5']) {
      service.clock.now += 1000
      await service.session({ kind: 'main', run }).open()
    }
  })

  after(async () => {
    await service.stop()
  })

  it('pages through the runs, newest first', async () => {
    const { client } = clientOf(service)
    const runs: string[] = []
    let cursor: string | undefined
    do {
      const page = await client.runs({ limit: 2, ...(cursor === undefined ? {} : { after: cursor }) })
      runs.push(...page.runs.map(({ ref }) => ref.run))
      cursor = page.next ?? undefined
    } while (cursor !== undefined)
    expect(runs).toEqual(['5', '4', '3', '2', '1'])
  })
})

describe('the published client, against a service that asks it to wait', () => {
  let service: Running

  before(async () => {
    service = await runRunState({
      settings: { ...SETTINGS, writeLimits: { perCredential: { limit: 2, perMs: 60000 }, perRun: SETTINGS.writeLimits.perRun } },
    })
  })

  after(async () => {
    await service.stop()
  })

  it('sends a write again once the time the service asked it to wait has passed', async () => {
    const ref: AttemptRef = { host: 'ci', run: '20', attempt: 1 }
    const { client, waits } = clientOf(service, { proof: { kind: 'main', run: '20' } })
    const write = writerOf(client.write)
    await write.open(ref, MAIN_HEADER)
    await write.plan(ref, PLAN)
    await write.leg(ref, running('linux'))
    const undelivered = await write.settle()
    expect({ undelivered, waits, leg: (await clientOf(service).client.legs(ref)).map(({ leg }) => leg) }).toEqual({
      undelivered: [],
      waits: [30000],
      leg: ['linux'],
    })
  })
})

describe('the published client, against a service that lost what it was sent', () => {
  let first: Running
  let second: Running
  let target = ''

  before(async () => {
    first = await runRunState()
    second = await runRunState()
  })

  after(async () => {
    await first.stop()
    await second.stop()
  })

  it('sends the header and the plan again, then the write the service refused for lack of them', async () => {
    const ref: AttemptRef = { host: 'keyed', run: '30', attempt: 1 }
    target = first.origin
    const redirected: RunStateFetch = (address, init) => fetch(address.replace(first.origin, target), init)
    const write = writerOf(clientOf(first, { proof: 'key', fetch: redirected }).client.write)
    await write.open(ref, CHANGE_HEADER)
    await write.plan(ref, PLAN)
    await write.settle()
    target = second.origin
    await write.leg(ref, running('linux'))
    const undelivered = await write.settle()
    const attempt = await clientOf(second).client.attempt(ref)
    expect({ undelivered, status: attempt?.status, legs: attempt?.legs.map(({ leg }) => leg) }).toEqual({
      undelivered: [],
      status: 'running',
      legs: ['linux'],
    })
  })
})
