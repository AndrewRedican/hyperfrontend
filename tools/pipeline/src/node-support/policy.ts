/**
 * Reads the policy file: the Long Term Support lines of Node.js this workspace accepts a floor
 * or a pin on, each with the day it ends and the lowest release of it that may be declared.
 *
 * @module node-support/policy
 */

import type { PolicyReading, SupportLine } from './models'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { majorOf } from '../pipeline/commands'
import { isDay, isRelease } from './releases'

/** The policy file, workspace-relative. */
export const POLICY_FILE = 'node-support.json'

/**
 * Whether a value is an object with named members.
 *
 * @param value - Any value
 * @returns True for an object that is neither null nor a list
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Whether a value is a text a predicate accepts.
 *
 * @param value - Any value
 * @param accepts - What the text must be
 * @returns True for an accepted text
 */
function isTextThat(value: unknown, accepts: (text: string) => boolean): value is string {
  return typeof value === 'string' && accepts(value)
}

/**
 * Reads one line of the policy file.
 *
 * @param major - The key the line is filed under
 * @param value - What the file holds under it
 * @returns The line, or what keeps the value from being one
 */
function readLine(major: string, value: unknown): SupportLine | string[] {
  if (!isRecord(value)) return [`line ${major} must be an object holding "lts", "end" and "floor"`]
  const { lts, end, floor } = value
  const problems: string[] = []
  if (!isTextThat(lts, isDay)) problems.push(`line ${major} needs "lts" as a day, YYYY-MM-DD`)
  if (!isTextThat(end, isDay)) problems.push(`line ${major} needs "end" as a day, YYYY-MM-DD`)
  if (!isTextThat(floor, (text) => isRelease(text) && majorOf(text) === major)) {
    problems.push(`line ${major} needs "floor" as a release of that line, ${major}.minor.patch`)
  }
  return problems.length > 0 ? problems : { major, lts: lts as string, end: end as string, floor: floor as string }
}

/**
 * Reads the policy file's content.
 *
 * @param value - The parsed file
 * @returns The policy with its lines lowest major first, or what keeps the content from being a policy
 */
export function readPolicy(value: unknown): PolicyReading {
  if (!isRecord(value)) return { policy: null, problems: ['the file must hold an object'] }
  const { schedule, releases, lines } = value
  const problems: string[] = []
  const read: SupportLine[] = []
  if (!isTextThat(schedule, (text) => text !== '')) problems.push('"schedule" must name where Node.js publishes its release schedule')
  if (!isTextThat(releases, (text) => text !== '')) problems.push('"releases" must name where Node.js publishes the index of its releases')
  if (!isRecord(lines) || keys(lines).length === 0) {
    problems.push('"lines" must hold at least one release line, keyed by its major')
  } else {
    for (const major of keys(lines)) {
      const line = readLine(major, lines[major])
      if (isArray(line)) problems.push(...line)
      else read.push(line)
    }
  }
  if (problems.length > 0) return { policy: null, problems }
  return {
    policy: {
      schedule: schedule as string,
      releases: releases as string,
      lines: read.sort((left, right) => Number(left.major) - Number(right.major)),
    },
    problems: [],
  }
}
