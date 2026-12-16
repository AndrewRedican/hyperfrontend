import type { ServiceEvent } from '@hyperfrontend/server'
import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import { memoryAuditLog, memoryJobQueue, memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { createJobs } from '../jobs'
import { registryCollections } from '../registry/documents'
import { refsRecorder } from './record'

const ID = 'a'.repeat(32)
const ONE = '1'.repeat(40)
const TWO = '2'.repeat(40)
const ZEROS = '0'.repeat(40)
const RECORD = {
  id: ID,
  namespace: 'acme',
  name: 'widgets',
  mirror: { direction: 'push', url: 'https://x.example/a.git', credential: null },
} as RepositoryRecord
const PERSON = { actor: null, pusher: { kind: 'person', profile: 'b'.repeat(32), name: 'Owner' } } as const

describe('refsRecorder', () => {
  const temp = useTempDir()

  /**
   * Builds a recorder whose Git answers the refs a spec gives.
   *
   * @param format - What the repository's configuration says of its object format.
   * @returns The recorder, the refs it will read, and what it touched.
   */
  const build = (format = '') => {
    temp.write(`repositories/${ID}.git/config`, `[core]\n${format}`)
    const answer: { lines: string; fail: Error | null; closing: boolean } = { lines: '', fail: null, closing: false }
    const events: ServiceEvent[] = []
    const queue = memoryJobQueue({ maxPayloadBytes: 1048576 })
    const keyValue = memoryKeyValueStore()
    const audit = memoryAuditLog()
    const collections = registryCollections(memoryMetadataStore({ maxDocumentBytes: 4194304 }))
    const runtime = {
      tenant: 'forge',
      layout: { repositories: temp.resolve('repositories') },
      git: {
        run: async () => {
          if (answer.fail !== null) throw answer.fail
          return { code: 0, stdout: Buffer.from(answer.lines), truncated: false, stderr: '' }
        },
        closing: () => answer.closing,
      },
      stores: { audit, keyValue },
      values: { http: { FORGE_ORIGIN: 'https://git.acme.example' }, time: { FORGE_HOOK_RETRY_BASE: 30000 } },
      report: (event: ServiceEvent) => events.push(event),
      now: () => 1000,
    } as unknown as ForgeRuntime
    const registry = { collections, jobs: createJobs(queue, 'forge') } as unknown as Registry
    const record = refsRecorder(runtime, registry)
    const jobsOf = async (kind: string) => {
      const payloads: Record<string, unknown>[] = []
      for (
        let page = await queue.lease(`forge-${kind}`, { limit: 100, leaseMs: 60000 });
        page.length > 0;
        page = await queue.lease(`forge-${kind}`, { limit: 100, leaseMs: 60000 })
      ) {
        payloads.push(...page.map((job) => job.payload as Record<string, unknown>))
      }
      return payloads
    }
    const actions = async () => (await audit.read('forge')).data.map((entry) => [entry.action, entry.detail])
    const codes = () => events.map((event) => event.type === 'failure' && event.code)
    return { answer, record, collections, jobsOf, actions, codes, keyValue, queue }
  }

  /**
   * Writes the lines `for-each-ref` prints for refs.
   *
   * @param refs - Each ref's name and object id.
   * @returns One line per ref, as Git prints it.
   */
  const lines = (refs: Readonly<Record<string, string>>): string =>
    Object.entries(refs)
      .map(([ref, id]) => `${id} ${ref}\n`)
      .join('')

  it("audits a push, enqueues each hook's events and wakes the push mirror once", async () => {
    const built = build()
    await built.collections.hooks.put(
      'forge',
      `${ID}/${'c'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.example', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    await built.collections.hooks.put(
      'forge',
      `${ID}/${'d'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.example', events: ['tag'], secret: 'ci', createdAt: 0 },
      null
    )
    built.answer.lines = lines({ 'refs/heads/main': ONE, 'refs/tags/v1': ONE, 'refs/notes/x': ONE })
    await built.record(RECORD, 'push', PERSON)
    built.answer.lines = lines({ 'refs/heads/main': TWO, 'refs/tags/v1': ONE })
    await built.record(RECORD, 'push', PERSON)
    const hooks = (await built.jobsOf('webhooks')).map((job) => [job['hook'], job['event'], JSON.parse(job['body'] as string).after])
    expect({ hooks, mirror: await built.jobsOf('mirror-push'), actions: await built.actions() }).toEqual({
      hooks: [
        ['c'.repeat(32), 'push', ONE],
        ['d'.repeat(32), 'tag', ONE],
        ['c'.repeat(32), 'push', TWO],
      ],
      mirror: [{ repository: ID, path: 'acme/widgets' }],
      actions: [
        ['push', { path: 'acme/widgets', created: 0, updated: 1, deleted: 1, refs: 'refs/heads/main,refs/notes/x' }],
        ['push', { path: 'acme/widgets', created: 3, updated: 0, deleted: 0, refs: 'refs/heads/main,refs/notes/x,refs/tags/v1' }],
      ],
    })
  })

  it('enqueues each event for eight attempts in all, the policy a delivery is tried again by', async () => {
    const built = build()
    await built.collections.hooks.put(
      'forge',
      `${ID}/${'c'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.example', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    built.answer.lines = lines({ 'refs/heads/main': ONE })
    await built.record(RECORD, 'push', PERSON)
    expect((await built.queue.lease('forge-webhooks', { leaseMs: 60000 }))[0]?.maxAttempts).toBe(8)
  })

  it("enqueues the push mirror's run for ten attempts in all, the policy a run is tried again by", async () => {
    const built = build()
    built.answer.lines = lines({ 'refs/heads/main': ONE })
    await built.record(RECORD, 'push', PERSON)
    expect((await built.queue.lease('forge-mirror-push', { leaseMs: 60000 }))[0]?.maxAttempts).toBe(10)
  })

  it('writes the refs document last, as read', async () => {
    const built = build()
    built.answer.lines = lines({ 'refs/heads/main': ONE })
    await built.record(RECORD, 'reconcile', { actor: null, pusher: { kind: 'unknown' } })
    expect((await built.collections.refs.get('forge', ID))?.value).toEqual({
      schema: 1,
      refs: { 'refs/heads/main': ONE },
      overflow: false,
      count: null,
      recordedAt: 1000,
    })
  })

  it('records nothing when nothing changed', async () => {
    const built = build()
    built.answer.lines = lines({ 'refs/heads/main': ONE })
    await built.record(RECORD, 'mirror', { actor: null, pusher: { kind: 'mirror', name: 'pull' } })
    await built.record(RECORD, 'mirror', { actor: null, pusher: { kind: 'mirror', name: 'pull' } })
    expect((await built.actions()).map(([action]) => action)).toEqual(['mirror.pull'])
  })

  it('enqueues events for the first 100 updates only and marks the record truncated', async () => {
    const built = build()
    await built.collections.hooks.put(
      'forge',
      `${ID}/${'c'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.example', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    built.answer.lines = lines(
      Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`refs/heads/b${String(index).padStart(3, '0')}`, ONE]))
    )
    await built.record(RECORD, 'push', PERSON)
    expect({ events: (await built.jobsOf('webhooks')).length, truncated: (await built.actions())[0]?.[1] }).toEqual({
      events: 100,
      truncated: expect.objectContaining({ truncated: true }),
    })
  })

  it('counts an event over 8,192 bytes in oversize and reports it once', async () => {
    const built = build()
    await built.collections.hooks.put(
      'forge',
      `${ID}/${'c'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.example', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    built.answer.lines = lines({ [`refs/heads/${'x'.repeat(8200)}`]: ONE, [`refs/heads/${'y'.repeat(8200)}`]: ONE })
    await built.record(RECORD, 'push', PERSON)
    expect({ oversize: (await built.actions())[0]?.[1], codes: built.codes() }).toEqual({
      oversize: expect.objectContaining({ oversize: 2 }),
      codes: ['event-too-large'],
    })
  })

  it('overflows past 10,000 refs, waking the mirror, and reports it once and a reconciliation of the same count nothing', async () => {
    const built = build()
    built.answer.lines = lines(Object.fromEntries(Array.from({ length: 10001 }, (_, index) => [`refs/heads/b${index}`, ONE])))
    await built.record(RECORD, 'push', PERSON)
    await built.record(RECORD, 'reconcile', { actor: null, pusher: { kind: 'unknown' } })
    expect({
      document: (await built.collections.refs.get('forge', ID))?.value,
      codes: built.codes(),
      actions: await built.actions(),
      events: await built.jobsOf('webhooks'),
      mirror: (await built.jobsOf('mirror-push')).length,
    }).toEqual({
      document: { schema: 1, refs: null, overflow: true, count: 10001, recordedAt: 1000 },
      codes: ['too-many-refs'],
      actions: [['push', { path: 'acme/widgets', truncated: true }]],
      events: [],
      mirror: 1,
    })
  })

  it('overflows by bytes with 600 refs of 4,000-byte names', async () => {
    const built = build()
    built.answer.lines = lines(
      Object.fromEntries(
        Array.from({ length: 600 }, (_, index) => [`refs/heads/${String(index).padStart(4, '0')}${'n'.repeat(3990)}`, ONE])
      )
    )
    await built.record(RECORD, 'push', PERSON)
    expect((await built.collections.refs.get('forge', ID))?.value).toEqual({
      schema: 1,
      refs: null,
      overflow: true,
      count: 600,
      recordedAt: 1000,
    })
  })

  it('overflows with no count past the read cap', async () => {
    const built = build()
    built.answer.fail = new Error('git-output-too-large')
    await built.record(RECORD, 'push', PERSON)
    expect((await built.collections.refs.get('forge', ID))?.value).toEqual(expect.objectContaining({ overflow: true, count: null }))
  })

  it('overflows with no count past 100,000 refs', async () => {
    const built = build()
    built.answer.lines = `${ONE} refs/heads/x\n`.repeat(100001)
    await built.record(RECORD, 'push', PERSON)
    expect((await built.collections.refs.get('forge', ID))?.value).toEqual(expect.objectContaining({ overflow: true, count: null }))
  })

  it('writes the document whole once back under the bound, waking the mirror and sending no event', async () => {
    const built = build()
    await built.collections.refs.put('forge', ID, { schema: 1, refs: null, overflow: true, count: 10001, recordedAt: 0 }, null)
    built.answer.lines = lines({ 'refs/heads/main': ONE })
    await built.record(RECORD, 'push', PERSON)
    expect({
      document: (await built.collections.refs.get('forge', ID))?.value.overflow,
      mirror: (await built.jobsOf('mirror-push')).length,
      actions: await built.actions(),
    }).toEqual({
      document: false,
      mirror: 1,
      actions: [],
    })
  })

  it('writes nothing for a repository that is closing', async () => {
    const built = build()
    built.answer.lines = lines({ 'refs/heads/main': ONE })
    built.answer.closing = true
    await built.record(RECORD, 'push', PERSON)
    expect(await built.collections.refs.get('forge', ID)).toBeNull()
  })

  it('passes any other failure of the read on', async () => {
    const built = build()
    built.answer.fail = new Error('git-timed-out')
    await expect(built.record(RECORD, 'push', PERSON)).rejects.toThrow('git-timed-out')
  })

  it('writes the zeros of a SHA-256 repository', async () => {
    const built = build('\tobjectformat = sha256\n')
    await built.collections.hooks.put(
      'forge',
      `${ID}/${'c'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.example', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    built.answer.lines = lines({ 'refs/heads/main': '3'.repeat(64) })
    await built.record({ ...RECORD, mirror: null }, 'push', PERSON)
    expect(JSON.parse((await built.jobsOf('webhooks'))[0]?.['body'] as string).before).toBe('0'.repeat(64))
  })

  it('keeps a person as the pusher of the event, by profile and name', async () => {
    const built = build()
    await built.collections.hooks.put(
      'forge',
      `${ID}/${'c'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.example', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    built.answer.lines = lines({ 'refs/heads/main': ONE })
    await built.record(RECORD, 'push', PERSON)
    const body = JSON.parse((await built.jobsOf('webhooks'))[0]?.['body'] as string)
    expect(body).toEqual({
      schema: 1,
      event: 'push',
      delivery: expect.stringMatching(/^[0-9a-f-]{36}$/),
      repository: { id: ID, path: 'acme/widgets', url: 'https://git.acme.example/acme/widgets' },
      ref: 'refs/heads/main',
      before: ZEROS,
      after: ONE,
      pusher: { kind: 'person', profile: 'b'.repeat(32), name: 'Owner' },
      at: 1000,
    })
  })
})
