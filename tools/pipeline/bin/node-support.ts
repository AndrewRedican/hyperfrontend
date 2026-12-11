/**
 * The Node.js support check: every package that runs on Node.js declares a floor on a Long Term
 * Support line Node.js still maintains, and the workspace pins a release of one. A line within
 * thirty days of its end of life is a warning; from the day it ends, an error. Usage, from the
 * workspace root: `node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/node-support.ts [--upstream] [--write] [--today=<YYYY-MM-DD>]`.
 * `--upstream` also reads what Node.js publishes, to hold the policy file against Node's release
 * schedule and the pinned release against the security releases of its line. `--write` regenerates
 * the published statement of the policy before it is checked. `--today` rehearses the check on
 * another day. Exits 0 when nothing is an error, 1 when something is, and 2 when
 * the check could not be made.
 *
 * @module bin/node-support
 */

import type { Finding, IndexedRelease } from '../src/node-support/models'
import type { ReleaseSchedule } from '../src/node-support/upstream'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { findUpwardWhere, readFileIfExists, readJsonFileIfExists, writeFileContent } from '@hyperfrontend/project-scope/core'
import { githubActions } from '../src/host/github/actions'
import { bindingsOf, checkSupport } from '../src/node-support/check'
import { collectApplications, collectPackages, readPins } from '../src/node-support/collect'
import { Severity } from '../src/node-support/models'
import { POLICY_FILE, readPolicy } from '../src/node-support/policy'
import { isDay, isRelease } from '../src/node-support/releases'
import { DOCUMENT_FILE, documentFindings, renderSupportDocument } from '../src/node-support/render'
import { reportLines } from '../src/node-support/report'
import { releaseFindings, scheduleFindings } from '../src/node-support/upstream'

/** The heading an annotation of the check carries on the CI host. */
const TITLE = 'Node.js support'

const { values } = parseArgs({
  options: { upstream: { type: 'boolean', default: false }, write: { type: 'boolean', default: false }, today: { type: 'string' } },
})
const root = findUpwardWhere(process.cwd(), (directory) => existsSync(join(directory, 'hf.json')))
if (root === null) throw createError('run from inside the workspace: no hf.json above the working directory')
// context: the composition root: the CI host the process runs on, or null on a developer's machine
const { value: host } = githubActions(process.env, fetch)

/**
 * Writes a line to standard output.
 *
 * @param line - The text, without its newline
 */
function say(line: string): void {
  process.stdout.write(`${line}\n`)
}

/**
 * Reads a document Node.js publishes.
 *
 * @param address - Where it is published
 * @returns The parsed document
 */
async function published(address: string): Promise<unknown> {
  const response = await fetch(address)
  if (!response.ok) throw createError(`${address} answered ${response.status}`)
  return response.json()
}

/**
 * Makes the check and writes its report.
 *
 * @param workspace - The workspace root, absolute
 * @returns The exit code
 */
async function main(workspace: string): Promise<number> {
  const today = values.today ?? createDate().toISOString().slice(0, 10)
  if (!isDay(today)) {
    process.stderr.write(`error: --today takes a day, YYYY-MM-DD, and ${today} is not one\n`)
    return 2
  }
  const { policy, problems } = readPolicy(readJsonFileIfExists(join(workspace, POLICY_FILE)))
  if (policy === null) {
    process.stderr.write(
      `error: ${POLICY_FILE} could not be read as the policy:\n${problems.map((problem) => `  ${problem}`).join('\n')}\n`
    )
    return 2
  }
  const packages = collectPackages(workspace)
  const applications = collectApplications(workspace)
  const pins = readPins(workspace)
  const rendered = renderSupportDocument({ policy, packages })
  if (values.write) writeFileContent(join(workspace, DOCUMENT_FILE), rendered)
  const findings: Finding[] = [
    ...checkSupport({ policy, packages, applications, pins, today }),
    ...documentFindings(readFileIfExists(join(workspace, DOCUMENT_FILE)), rendered),
  ]
  if (values.upstream) {
    try {
      const [schedule, releases] = [await published(policy.schedule), await published(policy.releases)]
      if (typeof schedule !== 'object' || schedule === null || !isArray(releases))
        throw createError('what Node.js publishes has changed shape')
      findings.push(...scheduleFindings(policy, schedule as ReleaseSchedule, today))
      if (pins.pin !== null && isRelease(pins.pin)) findings.push(...releaseFindings(pins.pin, releases as IndexedRelease[], today))
    } catch (error) {
      process.stderr.write(`error: what Node.js publishes could not be read: ${error instanceof Error ? error.message : String(error)}\n`)
      return 2
    }
  }
  for (const line of reportLines({ policy, packages, bindings: bindingsOf(packages), applications, findings, today })) say(line)
  for (const finding of findings) {
    const raised = host?.log.annotation?.(finding.severity, `${finding.subject} ${finding.message}`, TITLE)
    if (raised !== undefined) say(raised)
  }
  const errors = findings.filter((finding) => finding.severity === Severity.Error).length
  if (errors > 0) {
    process.stderr.write(`node support failed: ${errors} of ${findings.length} findings are errors.\n`)
    return 1
  }
  say(findings.length === 0 ? '  nothing to report' : `  ${findings.length} warnings, no error`)
  return 0
}

// why: tools/pipeline compiles as CommonJS (its tsconfig.json), which rules out a top-level await; the promise sets the exit code when it settles.
void main(root).then((code) => {
  process.exitCode = code
})
