/* lint-disable workspace/lib-require-jsdoc-example */
import type { Handler, Route, ServiceResponse } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { ForgeLimits } from '../limits'
import type { Changer, RecordKind } from '../pushes/record'
import type { RepositoryRecord } from '../registry/documents'
import type { Ticket, TransportDeps, TransportRoute } from './judge'
import type { PackRefusal } from './pack-check'
import { chain, guard, route } from '@hyperfrontend/server'
import { actorOf, AUDIT } from '../audit'
import { objectIdBytes } from '../git/refs'
import { profileIdOf } from '../registry/profiles'
import { refuseBrowser } from './browser'
import { feed } from './feed'
import { isVersionTwo, judgeTransfer } from './judge'
import { createPackCheck } from './pack-check'
import { explainedRefusal } from './refusal'
import { pkt, refusalReport } from './report'
import { openSession } from './session'

/** What the transport's routes are built from, beside the judge's. */
export interface TransportRoutesDeps extends TransportDeps {
  /** The rate limits. */
  readonly limits: ForgeLimits
  /** Records a repository's refs after a push, under its lock and slot. */
  readonly record: (record: RepositoryRecord, kind: RecordKind, changer: Changer) => Promise<void>
}

// note: The cache headers git http-backend sends on every smart answer.
const NO_CACHE = { 'Cache-Control': 'no-cache, max-age=0, must-revalidate', Pragma: 'no-cache', Expires: 'Fri, 01 Jan 1980 00:00:00 GMT' }

/**
 * Runs one transfer the checks let through: spawns its child, feeds it the body (through the pack check for a push), streams its output,
 * records a push once its child closes, and gives back the slot, the lock and the counts.
 *
 * @param deps - What the transport works with.
 * @param ticket - The judged request.
 * @returns The answer, whose body is the child's output.
 */
async function transfer(deps: TransportRoutesDeps, ticket: Ticket): Promise<ServiceResponse> {
  const { runtime, registry, egress } = deps
  const { record, service, advertise, principal, held } = ticket
  const push = service === 'git-receive-pack' && !advertise
  const bound = runtime.values.limits.FORGE_MAX_OBJECT_BYTES
  let refused: PackRefusal | null = null
  const giveBack = (): void => {
    held.slot()
    held.lock?.()
  }
  const recordPush = async (): Promise<void> => {
    const caller = principal as NonNullable<typeof principal>
    const profile = await registry.collections.profiles.get(runtime.tenant, profileIdOf(caller.issuer, caller.subject))
    await deps.record(record, 'push', {
      actor: actorOf(caller),
      pusher: { kind: 'person', profile: profileIdOf(caller.issuer, caller.subject), name: profile?.value.name ?? null },
    })
  }
  const prefix =
    advertise && !isVersionTwo(ticket.protocol)
      ? Buffer.concat([pkt(Buffer.from(`# service=${service}\n`)), Buffer.from('0000')])
      : Buffer.alloc(0)
  const session = openSession(
    { git: runtime.git, clock: runtime.clock, ceilingMs: runtime.values.time.FORGE_TRANSFER_CEILING },
    {
      args: [service.slice('git-'.length), '--stateless-rpc', ...(advertise ? ['--advertise-refs'] : []), ticket.directory],
      repository: record.id,
      protocol: ticket.protocol,
      input: !advertise,
      prefix,
    },
    {
      bodyClosed: (bytes) => {
        held.transfer()
        held.address?.()
        if (principal === null) void egress.charge(ticket.subject, bytes)
      },
      childClosed: () => {
        if (!push || refused !== null) return giveBack()
        void recordPush()
          .catch(() =>
            runtime.report({ type: 'failure', code: 'push-record-failed', name: 'Error', method: null, route: null, path: null })
          )
          .finally(giveBack)
      },
    }
  )
  if (ticket.source !== null) {
    const check = push ? createPackCheck(bound, objectIdBytes(ticket.directory)) : null
    feed({
      source: ticket.source,
      gzip: ticket.gzip,
      inflatedLimit: ticket.inflatedLimit,
      input: session.child.stdin as NonNullable<typeof session.child.stdin>,
      check,
      refused: (refusal) => {
        refused = refusal
        session.detach()
        runtime.git.end(session.child)
        const object = refusal.reason === 'object-too-large' ? { index: refusal.index, size: refusal.size, part: refusal.part } : null
        void runtime.stores.audit.append(
          runtime.tenant,
          AUDIT.pushRefused(
            actorOf(principal as NonNullable<typeof principal>),
            record.id,
            `${record.namespace}/${record.name}`,
            refusal.reason,
            bound,
            object
          )
        )
      },
      done: (error) => {
        if (refused !== null && check !== null) {
          session.write(refusalReport(refused, check.commands(), check.capabilities(), bound))
          session.body.end()
          return
        }
        if (error !== null) session.body.destroy(error)
      },
    })
  }
  return {
    status: 200,
    headers: { 'Content-Type': `application/x-${service}-${advertise ? 'advertisement' : 'result'}`, ...NO_CACHE },
    body: session.body,
  }
}

/**
 * Builds the transport's three routes: each behind the browser's refusal, the transport's identity and the caller limit, then judged and
 * run.
 *
 * @param deps - What the transport works with.
 * @returns The routes, by name.
 */
export function transportRoutes(deps: TransportRoutesDeps): Readonly<Record<string, Route>> {
  const front = chain(chain(refuseBrowser(), deps.identity.step), deps.limits.caller)
  const handler =
    (which: TransportRoute): Handler<MaybeIdentified, Readonly<Record<string, string>>> =>
    async (request, context) => {
      const judged = await judgeTransfer(deps, request, context, which).catch((error: unknown) => explainedRefusal(error, context))
      return 'held' in judged ? transfer(deps, judged) : judged
    }
  const idle = { readIdleTimeoutMs: 30000, streamIdleTimeoutMs: 30000 }
  return {
    'git.info-refs': route('GET', '/:ns/:repo/info/refs', guard(front, handler('info-refs')), {
      requestTimeoutMs: 30000,
      streamIdleTimeoutMs: 30000,
    }),
    'git.upload-pack': route('POST', '/:ns/:repo/git-upload-pack', guard(front, handler('upload-pack')), {
      requestTimeoutMs: 30000,
      ...idle,
    }),
    'git.receive-pack': route('POST', '/:ns/:repo/git-receive-pack', guard(front, handler('receive-pack')), {
      requestTimeoutMs: deps.runtime.values.time.FORGE_PUSH_TIMEOUT,
      ...idle,
    }),
  }
}
