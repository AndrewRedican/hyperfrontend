/* lint-disable workspace/lib-require-jsdoc-example */
import type { AuditActor } from '@hyperfrontend/server/store'
import type { RefsWithin, RefUpdate } from '../git/refs'
import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { EventPusher } from './event'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { AUDIT } from '../audit'
import { repositoryDirectory } from '../data-dir'
import { diffRefs, objectIdBytes, readRefs } from '../git/refs'
import { hookRetryPolicy } from '../hooks/worker'
import { mirrorPushRetryPolicy } from '../mirror/push'
import { writePushEvent } from './event'

/** What recorded the change: a push, a reconciliation or a mirror's pull. */
export type RecordKind = 'push' | 'reconcile' | 'mirror'

/** Who made the change, for the audit and for the events. */
export interface Changer {
  /** The audit's actor, or `null`. */
  readonly actor: AuditActor | null
  /** The events' pusher. */
  readonly pusher: EventPusher
}

// note: The most bytes of a refs document's JSON, half the 4 MiB the store takes in one document; the most events one push enqueues; the most bytes of an event's body.
const DOCUMENT_BYTES = 2097152
const MOST_EVENTS = 100
const EVENT_BYTES = 8192

/**
 * Builds the recording of a repository's refs: read them, diff them against the document, audit the change, enqueue each hook's events and
 * the push mirror's job, then write the document last, so a crash repeats the jobs rather than losing them. Past 10,000 refs or 2 MiB of
 * document the record overflows: no event, the count kept. The push mirror is woken all the same, since its run has bounds of its own and
 * leaves the reason in the mirror's state when the repository is past them.
 *
 * @param runtime - The running instance.
 * @param registry - The registry whose documents and queues it writes.
 * @returns The function that records one repository, called under its lock and its slot.
 */
export function refsRecorder(
  runtime: ForgeRuntime,
  registry: Registry
): (record: RepositoryRecord, kind: RecordKind, changer: Changer) => Promise<void> {
  const { tenant, git, layout } = runtime
  const { collections, jobs } = registry
  const encoder = createTextEncoder()
  // why: a queue keeps the policy a job was enqueued under, so the deliveries' policy is given here and not where they are sent
  const retry = hookRetryPolicy(runtime.values.time.FORGE_HOOK_RETRY_BASE)
  const report = (code: string): void => runtime.report({ type: 'failure', code, name: 'Error', method: null, route: null, path: null })
  const audit = (kind: RecordKind, changer: Changer, record: RepositoryRecord, changes: Parameters<typeof AUDIT.push>[3]) => {
    const path = `${record.namespace}/${record.name}`
    const entry =
      kind === 'push'
        ? AUDIT.push(changer.actor, record.id, path, changes)
        : kind === 'reconcile'
          ? AUDIT.reconciled(record.id, path, changes)
          : AUDIT.mirrorPull(record.id, path, changes)
    return runtime.stores.audit.append(tenant, entry)
  }
  const wakeMirror = async (record: RepositoryRecord): Promise<void> => {
    if (record.mirror?.direction !== 'push') return
    if (await runtime.stores.keyValue.compareAndSet(tenant, `mirror-pending:${record.id}`, null, encoder.encode('1'))) {
      // why: the queue keeps the policy a job was enqueued under, so the mirror's is given here as the deliveries' is
      const policy = { retry: mirrorPushRetryPolicy() }
      await jobs.enqueue('mirror-push', { repository: record.id, path: `${record.namespace}/${record.name}` }, policy)
    }
  }
  const enqueueEvents = async (record: RepositoryRecord, updates: readonly RefUpdate[], pusher: EventPusher): Promise<number> => {
    const hooks = (await collections.hooks.list(tenant, { prefix: `${record.id}/`, limit: 200 })).data
    const path = `${record.namespace}/${record.name}`
    let oversize = 0
    for (const update of updates.slice(0, MOST_EVENTS)) {
      const event = update.ref.startsWith('refs/heads/') ? 'push' : update.ref.startsWith('refs/tags/') ? 'tag' : null
      if (event === null) continue
      for (const hook of hooks.filter((entry) => entry.value.events.includes(event))) {
        const written = writePushEvent({
          event,
          id: record.id,
          path,
          url: `${runtime.values.http.FORGE_ORIGIN}/${path}`,
          ...update,
          pusher,
          at: runtime.now(),
        })
        if (encoder.encode(written.body).length > EVENT_BYTES) {
          oversize += 1
          continue
        }
        await jobs.enqueue(
          'webhooks',
          {
            hook: hook.id.slice(record.id.length + 1),
            repository: record.id,
            path,
            delivery: written.delivery,
            event,
            body: written.body,
          },
          { retry }
        )
      }
    }
    if (oversize > 0) report('event-too-large')
    return oversize
  }
  return async (record, kind, changer) => {
    const directory = repositoryDirectory(layout, record.id)
    const zeros = '0'.repeat(objectIdBytes(directory) * 2)
    const read = await readRefs(git, record.id, directory)
    const document = await collections.refs.get(tenant, record.id)
    const recorded = document?.value
    if (git.closing(record.id)) return
    const write = (value: Parameters<typeof collections.refs.put>[2]) =>
      collections.refs.put(tenant, record.id, value, document?.version ?? null)
    const refs = read.overflow === false ? fromEntries(read.refs) : null
    const count =
      read.overflow === true
        ? read.count
        : encoder.encode(stringify(refs)).length > DOCUMENT_BYTES
          ? keys(refs as Readonly<Record<string, string>>).length
          : null
    if (read.overflow === true || count !== null) {
      if (kind === 'reconcile' && recorded?.overflow === true && recorded.count === count) return
      await audit(kind, changer, record, null)
      if (recorded?.overflow !== true || recorded.count !== count) report('too-many-refs')
      await wakeMirror(record)
      await write({ schema: 1, refs: null, overflow: true, count, recordedAt: runtime.now() })
      return
    }
    const now = refs as Readonly<Record<string, string>>
    if (recorded?.overflow === true) {
      await wakeMirror(record)
      await write({ schema: 1, refs: now, overflow: false, count: null, recordedAt: runtime.now() })
      return
    }
    const updates = diffRefs(recorded?.refs ?? {}, (read as RefsWithin).refs, zeros)
    if (updates.length > 0) {
      const oversize = await enqueueEvents(record, updates, changer.pusher)
      await audit(kind, changer, record, {
        created: updates.filter((update) => update.before === zeros).length,
        deleted: updates.filter((update) => update.after === zeros).length,
        updated: updates.filter((update) => update.before !== zeros && update.after !== zeros).length,
        refs: updates.map((update) => update.ref),
        truncated: updates.length > MOST_EVENTS,
        oversize,
      })
      await wakeMirror(record)
    }
    await write({ schema: 1, refs: now, overflow: false, count: null, recordedAt: runtime.now() })
  }
}
