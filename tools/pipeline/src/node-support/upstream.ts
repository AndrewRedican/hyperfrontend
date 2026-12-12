/**
 * The rules of the Node.js support check that need what Node.js publishes: that the policy
 * file still agrees with Node's release schedule, and that the release the workspace pins
 * lacks no security release of its line for longer than two weeks.
 *
 * @module node-support/upstream
 */

import type { Finding, IndexedRelease, SupportPolicy } from './models'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { majorOf } from '../pipeline/commands'
import { PIN_FILE } from './check'
import { Severity } from './models'
import { POLICY_FILE } from './policy'
import { compareReleases, daysBetween } from './releases'

/** How many days the pinned release may lack a security release of its line before the check fails. */
export const SECURITY_GRACE_DAYS = 14

/** One line of Node's release schedule, restricted to what the check reads. */
export interface ScheduledLine {
  /** The day the line became Long Term Support; absent for a line that never does. */
  readonly lts?: string
  /** The day the line reaches end of life. */
  readonly end?: string
}

/** Node's release schedule: its lines keyed `v<major>`. */
export type ReleaseSchedule = Readonly<Record<string, ScheduledLine>>

/**
 * Holds the policy file against Node's release schedule.
 *
 * @param policy - The lines the workspace accepts
 * @param schedule - Node's release schedule
 * @param today - The day the check runs, `YYYY-MM-DD`
 * @returns An error per line whose dates differ, and per maintained Long Term Support line the policy leaves out
 */
export function scheduleFindings(policy: SupportPolicy, schedule: ReleaseSchedule, today: string): Finding[] {
  const findings: Finding[] = []
  for (const line of policy.lines) {
    const theirs = schedule[`v${line.major}`] ?? {}
    if (theirs.lts !== line.lts || theirs.end !== line.end) {
      findings.push({
        severity: Severity.Error,
        subject: POLICY_FILE,
        message: `holds Node.js ${line.major} as Long Term Support from ${line.lts} to ${line.end}, and Node's schedule says ${theirs.lts ?? 'no day'} to ${theirs.end ?? 'no day'}. Copy the schedule's days.`,
      })
    }
  }
  for (const key of keys(schedule)) {
    const { lts, end } = schedule[key]
    const major = key.slice(1)
    if (lts !== undefined && end !== undefined && lts <= today && end > today && !policy.lines.some((line) => line.major === major)) {
      findings.push({
        severity: Severity.Error,
        subject: POLICY_FILE,
        message: `leaves out Node.js ${major}, which Node's schedule holds as Long Term Support from ${lts} to ${end}. Add the line with those days and a floor.`,
      })
    }
  }
  return findings
}

/**
 * Holds the release the workspace pins against the security releases of its line.
 *
 * @param pin - The pinned release
 * @param releases - Node's release index
 * @param today - The day the check runs, `YYYY-MM-DD`
 * @returns Nothing when the pin lacks no security release; else a warning for two weeks from the oldest one it lacks, and an error after
 */
export function releaseFindings(pin: string, releases: readonly IndexedRelease[], today: string): Finding[] {
  const missing = releases
    .filter((release) => release.security && majorOf(release.version.slice(1)) === majorOf(pin))
    .map((release) => ({ version: release.version.slice(1), date: release.date }))
    .filter((release) => compareReleases(release.version, pin) > 0)
    .sort((left, right) => compareReleases(left.version, right.version))
  if (missing.length === 0) return []
  const oldest = missing[0]
  const overdue = daysBetween(oldest.date, today) > SECURITY_GRACE_DAYS
  return [
    {
      severity: overdue ? Severity.Error : Severity.Warning,
      subject: PIN_FILE,
      message: `pins Node.js ${pin}, which lacks ${missing.length} security ${missing.length === 1 ? 'release' : 'releases'} of its line, the oldest being ${oldest.version} of ${oldest.date}. Pin ${missing[missing.length - 1].version}${overdue ? `: a pin may lack a security release for ${SECURITY_GRACE_DAYS} days, and those are over.` : ` within ${SECURITY_GRACE_DAYS} days of that day.`}`,
    },
  ]
}
