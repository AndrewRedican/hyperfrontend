/**
 * Words the outcome of the Node.js support check: the lines the policy accepts, which packages
 * run on Node.js and which run anywhere, and every finding.
 *
 * @module node-support/report
 */

import type { Binding, Finding, SupportedApplication, SupportedPackage, SupportPolicy } from './models'
import { Severity } from './models'

/** What a report is written from. */
export interface ReportInput {
  /** The policy file, read. */
  readonly policy: SupportPolicy
  /** The publishable libraries. */
  readonly packages: readonly SupportedPackage[]
  /** Why each package runs on Node.js, or that it does not. */
  readonly bindings: readonly Binding[]
  /** The applications whose manifest declares a Node.js range. */
  readonly applications: readonly SupportedApplication[]
  /** What the check found. */
  readonly findings: readonly Finding[]
  /** The day the check ran, `YYYY-MM-DD`. */
  readonly today: string
}

/**
 * The line of the report one finding is written as.
 *
 * @param finding - What the check found
 * @returns The subject and the message behind a mark for its severity
 */
export function findingLine(finding: Finding): string {
  return `${finding.severity === Severity.Error ? '✖' : '⚠'} ${finding.subject} ${finding.message}`
}

/**
 * Writes the report of a check.
 *
 * @param input - The policy, the packages with their bindings, the findings and the day
 * @returns The report, one entry per line
 */
export function reportLines(input: ReportInput): string[] {
  const engines: Record<string, string> = {}
  for (const pkg of input.packages) engines[pkg.name] = pkg.engine ?? 'no floor'
  const bound = input.bindings.filter((binding) => binding.reason !== null)
  const free = input.bindings.filter((binding) => binding.reason === null)
  return [
    `node support on ${input.today}`,
    ...input.policy.lines.map(
      (line) =>
        `  Node.js ${line.major}: Long Term Support since ${line.lts}, end of life on ${line.end}, lowest release accepted ${line.floor}`
    ),
    `  ${bound.length} of ${input.bindings.length} packages run on Node.js, so their floor follows the lines above`,
    ...bound.map((binding) => `    ${binding.name} ${engines[binding.name]}: ${binding.reason}`),
    `  ${free.length} of ${input.bindings.length} packages import nothing of Node.js, so their floor is theirs to keep`,
    ...free.map((binding) => `    ${binding.name} ${engines[binding.name]}`),
    `  ${input.applications.length} applications declare a Node.js range, each alternative of which follows the lines above`,
    ...input.applications.map((application) => `    ${application.manifest} ${application.engine}`),
    ...input.findings.map((finding) => `  ${findingLine(finding)}`),
  ]
}
