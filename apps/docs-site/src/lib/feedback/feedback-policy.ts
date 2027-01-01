/**
 * Reads the feedback service's published policy from its own configuration at build time, so the privacy page never types a figure.
 *
 * @module lib/feedback/feedback-policy
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The service's configuration, relative to the workspace root. */
export const FEEDBACK_CONFIG_PATH = 'apps/feedback/service.config.ts'

/** How long the service keeps each kind of record, in days. */
export interface FeedbackRetention {
  /** A rating */
  ratingsDays: number
  /** A report */
  reportsDays: number
  /** A report's contact address, removed before the report itself */
  contactDays: number
}

/** The parts of the service's configuration the site publishes or depends on. */
export interface FeedbackPolicy {
  /** The sections of the site the service takes feedback about */
  surfaces: readonly string[]
  /** How long each kind of record is kept */
  retention: FeedbackRetention
}

/**
 * The text of one bracketed member of the configuration's object literal.
 *
 * @param source - The configuration's source
 * @param member - The member's name
 * @param open - Its opening bracket
 * @param close - Its closing bracket
 * @returns What lies between the brackets
 * @throws {Error} When the member is not written as a literal, so a change of shape fails the build rather than publishing a stale figure
 */
function literal(source: string, member: string, open: string, close: string): string {
  const start = source.indexOf(`${member}: ${open}`)
  const end = start === -1 ? -1 : source.indexOf(close, start)
  if (end === -1) throw createError(`${FEEDBACK_CONFIG_PATH} no longer writes ${member} as a literal the docs site can read.`)
  return source.slice(start + member.length + 3, end)
}

/**
 * One whole number of days from the retention literal.
 *
 * @param retention - The retention literal's text
 * @param member - The member's name
 * @returns The number of days, as written
 * @throws {Error} When the member is missing or not a whole number
 */
function days(retention: string, member: keyof FeedbackRetention): number {
  const written = retention
    .split(',')
    .map((pair) => pair.split(':').map((part) => part.trim()))
    .find(([name]) => name === member)?.[1]
  if (written === undefined || !/^\d{1,6}$/.test(written))
    throw createError(`${FEEDBACK_CONFIG_PATH} gives no whole number of days for retention.${member}.`)
  return parseInt(written, 10)
}

/**
 * Reads the policy from the configuration's source. The configuration is a
 * TypeScript module of another project, so its text is read rather than
 * imported; it is written as plain literals, and a change to that shape fails
 * here, loudly, instead of the site publishing a figure the service no
 * longer applies.
 *
 * @param source - The configuration's source
 * @returns The sections and the retention the source declares
 *
 * @example
 * ```typescript
 * parseFeedbackPolicy("surfaces: ['/', '/docs'],\n retention: { ratingsDays: 730, reportsDays: 180, contactDays: 90 },")
 * // { surfaces: ['/', '/docs'], retention: { ratingsDays: 730, reportsDays: 180, contactDays: 90 } }
 * ```
 */
export function parseFeedbackPolicy(source: string): FeedbackPolicy {
  const retention = literal(source, 'retention', '{', '}')
  return freeze({
    surfaces: freeze([...literal(source, 'surfaces', '[', ']').matchAll(/'([^']*)'/g)].map((match) => match[1] as string)),
    retention: freeze({
      ratingsDays: days(retention, 'ratingsDays'),
      reportsDays: days(retention, 'reportsDays'),
      contactDays: days(retention, 'contactDays'),
    }),
  })
}

/**
 * Reads the policy the feedback service is built with. Called while the site
 * is built, from the docs-site directory.
 *
 * @param workspaceRoot - The workspace root; two levels above the docs site by default
 * @returns The sections and the retention the service applies
 */
export function readFeedbackPolicy(workspaceRoot: string = resolve(process.cwd(), '../..')): FeedbackPolicy {
  return parseFeedbackPolicy(readFileSync(resolve(workspaceRoot, FEEDBACK_CONFIG_PATH), 'utf-8'))
}
