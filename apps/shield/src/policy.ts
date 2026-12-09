import type { Actor } from '@hyperfrontend/server/identity'
import type { Exclusion, ExclusionCause, ExclusionReason, OffenceEvidence, ReasonCatalog } from '@hyperfrontend/server/shield'
import type { AuditLog } from '@hyperfrontend/server/store'
import type { Kin } from './kin'
import type { Allowance, Ledger } from './state/ledger'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { exclusionUntil, isPublicAddress, keepableText, subjectRange } from '@hyperfrontend/server/shield'

/** One offence as a consumer sends it, its evidence already read. */
export interface Offence {
  /** The client's address. */
  readonly address: string
  /** The reason code. */
  readonly code: string
  /** What the consumer saw. */
  readonly evidence: OffenceEvidence
}

/** What became of one offence. */
export type OffenceOutcome = 'excluded' | 'extended' | 'standing' | 'counted' | 'ignored' | 'unknown'

/** What the policy works with. */
export interface PolicyOptions {
  /** The exclusions and allowances. */
  readonly ledger: Ledger
  /** The reasons. */
  readonly catalog: ReasonCatalog
  /** The kin ranges. */
  readonly kin: Kin
  /** Where every decision is recorded. */
  readonly audit: AuditLog
  /** The tenant the records are kept under. */
  readonly tenant: string
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

/** What the operator asks for an exclusion. */
export interface ExcludeOrder {
  /** The canonical range. */
  readonly range: string
  /** The reasons: codes of exclusions the catalog holds, one or more. */
  readonly codes: readonly string[]
  /** How long it holds, in milliseconds, `null` for indefinitely, or `undefined` for as long as the policy gives the codes. */
  readonly forMs: number | null | undefined
  /** The operator's note, or `null`. */
  readonly note: string | null
}

/** What the operator asks to lift or to allow. */
export interface RangeOrder {
  /** The canonical range. */
  readonly range: string
  /** The reasons: one `lift.*` code to lift, `allow.*` codes to allow. */
  readonly codes: readonly string[]
  /** The operator's note, or `null`. */
  readonly note: string | null
}

/** The decisions of the shield, made one at a time. */
export interface Policy {
  /**
   * Decides on an offence a consumer reported.
   *
   * @param offence - What a consumer saw, recorded under the consumer's name.
   * @returns What became of it.
   */
  offence(offence: Offence): Promise<OffenceOutcome>
  /**
   * Excludes a range by the operator's order.
   *
   * @param order - The range, the codes, the length and the note.
   * @param actor - The operator.
   * @returns The exclusion as it now stands.
   */
  exclude(order: ExcludeOrder, actor: Actor): Promise<Exclusion>
  /**
   * Lifts an exclusion by the operator's order.
   *
   * @param order - The range and the `lift.*` code.
   * @param actor - The operator.
   * @returns `true` when an exclusion was lifted.
   */
  lift(order: RangeOrder, actor: Actor): Promise<boolean>
  /**
   * Allows a range by the operator's order.
   *
   * @param order - The range and the `allow.*` codes.
   * @param actor - The operator.
   * @returns The allowance.
   */
  allow(order: RangeOrder, actor: Actor): Promise<Allowance>
  /**
   * Withdraws an allowance by the operator's order.
   *
   * @param order - The range and the `lift.*` code.
   * @param actor - The operator.
   * @returns `true` when an allowance was withdrawn.
   */
  disallow(order: RangeOrder, actor: Actor): Promise<boolean>
  /**
   * Removes every exclusion whose window has ended, recording each under `lift.expired`.
   *
   * @returns How many were removed.
   */
  expire(): Promise<number>
}

// note: The most offences of a counted reason remembered per client; a count needs no more than its threshold.
const MOST_REMEMBERED = 10000

/**
 * Builds a cause.
 *
 * @param code - The reason code.
 * @param at - When it was found.
 * @param evidence - What was seen, or `null`.
 * @param note - The operator's note, or `null`.
 * @returns The frozen cause.
 */
function causeOf(code: string, at: number, evidence: OffenceEvidence | null, note: string | null): ExclusionCause {
  return freeze({ code, at, evidence, note: note === null ? null : keepableText(note, 200) })
}

/**
 * Replaces the cause of one code among the causes of an entry, keeping the order of the others.
 *
 * @param causes - The causes as they stand.
 * @param cause - The new cause.
 * @returns The causes with the new one last.
 */
function withCause(causes: readonly ExclusionCause[], cause: ExclusionCause): readonly ExclusionCause[] {
  return freeze([...causes.filter((kept) => kept.code !== cause.code), cause])
}

/**
 * Writes an end time for a record.
 *
 * @param until - The end, or `null`.
 * @returns The milliseconds, or `never`.
 */
function untilText(until: number | null): string | number {
  return until === null ? 'never' : until
}

/**
 * Builds the shield's policy. Every decision runs after the one before it has been written, so two offences of one client never race.
 *
 * @param options - The ledger, the reasons, the kin ranges, the audit log and the clock.
 * @returns The decisions, made one at a time.
 *
 * @example Deciding on a scanner's probe
 * ```typescript
 * const policy = createPolicy({ ledger, catalog: defineReasons(), kin, audit, tenant: 'hyperfrontend', now: Date.now })
 * await policy.offence({ address: '203.0.113.7', code: 'scan.wordpress', evidence: { method: 'GET', path: '/wp-login.php', service: 'statistics' } })
 * // => 'excluded', indefinitely, unless a kin range holds the address
 * ```
 */
export function createPolicy(options: PolicyOptions): Policy {
  const { ledger, catalog, kin, audit, tenant, now } = options
  const counts = createMap<string, number[]>()
  let line: Promise<unknown> = promiseResolve()
  const serial = <Result>(work: () => Promise<Result>): Promise<Result> => {
    const turn = line.then(work, work)
    line = turn.catch(() => undefined)
    return turn
  }

  const counted = (key: string, withinMs: number, at: number): number => {
    const recent = [...(counts.get(key) ?? []).filter((seen) => seen > at - withinMs), at]
    counts.delete(key)
    if (counts.size >= MOST_REMEMBERED) {
      counts.clear()
    }
    counts.set(key, recent)
    return recent.length
  }

  const offence = async (reported: Offence): Promise<OffenceOutcome> => {
    const reason = catalog.find(reported.code)
    const subject = subjectRange(reported.address)
    if (reason?.kind !== 'exclude' || subject === null) {
      return 'unknown'
    }
    const at = now()
    const target = subject.text
    if (!isPublicAddress(reported.address)) {
      await audit.append(tenant, {
        action: 'offence.ignored',
        actor: null,
        target,
        detail: { code: reported.code, because: 'ignored.infrastructure', service: reported.evidence.service },
      })
      return 'ignored'
    }
    const allowance = ledger.allowanceOf(reported.address)
    if (allowance !== null) {
      await audit.append(tenant, {
        action: 'offence.ignored',
        actor: null,
        target,
        detail: { code: reported.code, because: 'ignored.allowed', allowance: allowance.range, service: reported.evidence.service },
      })
      return 'ignored'
    }
    if (reason.after !== null && counted(`${reason.code} ${target}`, reason.after.withinMs, at) < reason.after.count) {
      return 'counted'
    }
    const standing = ledger.exclusion(target)
    const inForce = standing !== null && (standing.until === null || standing.until > at) ? standing : null
    const until = exclusionUntil(reason, kin.holds(reported.address), inForce, at)
    if (inForce !== null && inForce.until === until && inForce.reasons.some((cause) => cause.code === reason.code)) {
      return 'standing'
    }
    const cause = causeOf(reason.code, at, reported.evidence, null)
    await ledger.putExclusion(
      freeze({ range: target, reasons: withCause(inForce?.reasons ?? [], cause), since: inForce?.since ?? at, until })
    )
    await audit.append(tenant, {
      action: inForce === null ? 'exclusion.added' : 'exclusion.extended',
      actor: null,
      target,
      detail: {
        code: reason.code,
        until: untilText(until),
        service: reported.evidence.service,
        method: reported.evidence.method,
        path: reported.evidence.path,
      },
    })
    return inForce === null ? 'excluded' : 'extended'
  }

  const exclude = async (order: ExcludeOrder, actor: Actor): Promise<Exclusion> => {
    const at = now()
    const standing = ledger.exclusion(order.range)
    const inForce = standing !== null && (standing.until === null || standing.until > at) ? standing : null
    // how: the route admits only codes of exclusions the catalog holds
    const byPolicy = order.codes.map((code) => exclusionUntil(catalog.find(code) as ExclusionReason, false, inForce, at))
    const until =
      order.forMs === undefined
        ? byPolicy.includes(null)
          ? null
          : max(...(byPolicy as number[]))
        : order.forMs === null
          ? null
          : at + order.forMs
    const reasons = order.codes.reduce((causes, code) => withCause(causes, causeOf(code, at, null, order.note)), inForce?.reasons ?? [])
    const exclusion: Exclusion = freeze({ range: order.range, reasons, since: inForce?.since ?? at, until })
    await ledger.putExclusion(exclusion)
    await audit.append(tenant, {
      action: 'exclusion.ordered',
      actor,
      target: order.range,
      detail: {
        codes: order.codes.join(' '),
        until: untilText(until),
        ...(order.note === null ? {} : { note: keepableText(order.note, 200) }),
      },
    })
    return exclusion
  }

  const lift = async (order: RangeOrder, actor: Actor): Promise<boolean> => {
    if (ledger.exclusion(order.range) === null) {
      return false
    }
    await ledger.removeExclusion(order.range)
    await audit.append(tenant, {
      action: 'exclusion.lifted',
      actor,
      target: order.range,
      detail: { code: order.codes.join(' '), ...(order.note === null ? {} : { note: keepableText(order.note, 200) }) },
    })
    return true
  }

  const allow = async (order: RangeOrder, actor: Actor): Promise<Allowance> => {
    const at = now()
    const standing = ledger.allowance(order.range)
    const reasons = order.codes.reduce((causes, code) => withCause(causes, causeOf(code, at, null, order.note)), standing?.reasons ?? [])
    const allowance: Allowance = freeze({ range: order.range, reasons, since: standing?.since ?? at })
    await ledger.putAllowance(allowance)
    await audit.append(tenant, {
      action: 'allowance.granted',
      actor,
      target: order.range,
      detail: { codes: order.codes.join(' '), ...(order.note === null ? {} : { note: keepableText(order.note, 200) }) },
    })
    return allowance
  }

  const disallow = async (order: RangeOrder, actor: Actor): Promise<boolean> => {
    if (ledger.allowance(order.range) === null) {
      return false
    }
    await ledger.removeAllowance(order.range)
    await audit.append(tenant, {
      action: 'allowance.withdrawn',
      actor,
      target: order.range,
      detail: { code: order.codes.join(' '), ...(order.note === null ? {} : { note: keepableText(order.note, 200) }) },
    })
    return true
  }

  const expire = async (): Promise<number> => {
    const at = now()
    const ended = ledger.exclusions().filter((exclusion) => exclusion.until !== null && exclusion.until <= at)
    for (const exclusion of ended) {
      await ledger.removeExclusion(exclusion.range)
      await audit.append(tenant, {
        action: 'exclusion.lifted',
        actor: null,
        target: exclusion.range,
        detail: { code: 'lift.expired', codes: exclusion.reasons.map((cause) => cause.code).join(' ') },
      })
    }
    return ended.length
  }

  return freeze({
    offence: (reported: Offence) => serial(() => offence(reported)),
    exclude: (order: ExcludeOrder, actor: Actor) => serial(() => exclude(order, actor)),
    lift: (order: RangeOrder, actor: Actor) => serial(() => lift(order, actor)),
    allow: (order: RangeOrder, actor: Actor) => serial(() => allow(order, actor)),
    disallow: (order: RangeOrder, actor: Actor) => serial(() => disallow(order, actor)),
    expire: () => serial(expire),
  })
}
