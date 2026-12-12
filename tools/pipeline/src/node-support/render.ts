/**
 * Writes the published statement of the Node.js support policy from the policy file and the
 * packages, and says when the committed copy has fallen out of step with them.
 *
 * @module node-support/render
 */

import type { Binding, Finding, SupportedPackage, SupportLine, SupportPolicy } from './models'
import { declaredFloor, majorOf } from '../pipeline/commands'
import { bindingsOf } from './check'
import { Severity } from './models'
import { POLICY_FILE } from './policy'
import { compareReleases } from './releases'

/** The published statement of the policy, workspace-relative. */
export const DOCUMENT_FILE = 'NODE_SUPPORT.md'

/** What the document is written from. */
export interface DocumentInput {
  /** The policy file, read. */
  readonly policy: SupportPolicy
  /** The publishable libraries. */
  readonly packages: readonly SupportedPackage[]
}

/** A package with the floor it declares and why it runs on Node.js. */
interface Row {
  /** The package. */
  readonly pkg: SupportedPackage
  /** The lowest release it declares, or null when its range is not `>=major.minor.patch`. */
  readonly floor: string | null
  /** Why it runs on Node.js, in the words the document uses, or null when it does not. */
  readonly reason: string | null
}

/**
 * Draws a Markdown table.
 *
 * @param headings - The column headings
 * @param rows - The cells, row by row
 * @returns The table, without a trailing newline
 */
function table(headings: readonly string[], rows: readonly (readonly string[])[]): string {
  return [headings, headings.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n')
}

/**
 * Why a package runs on Node.js, without a detail a later change of its sources would move.
 *
 * @param pkg - The package
 * @param binding - What the check says of it
 * @returns The reason, or null for a package that imports nothing of Node.js
 */
function reasonOf(pkg: SupportedPackage, binding: Binding): string | null {
  if (pkg.command) return 'Declares a command'
  if (pkg.builtin !== null) return 'Imports Node.js built-ins'
  return binding.through === null ? null : `Depends on \`${binding.through}\``
}

/**
 * Says where the floor sits today and where it moves when its line ends.
 *
 * @param lines - The lines of the policy
 * @param bound - The packages that run on Node.js
 * @returns One paragraph
 */
function nextRise(lines: readonly SupportLine[], bound: readonly Row[]): string {
  const floors = bound.flatMap((row) => (row.floor === null ? [] : [row.floor])).sort(compareReleases)
  const line = lines.find((candidate) => floors.length > 0 && candidate.major === majorOf(floors[0]))
  if (line === undefined) return `No package that runs on Node.js declares a floor on a line of \`${POLICY_FILE}\`.`
  const next = lines.find((candidate) => Number(candidate.major) > Number(line.major))
  const move =
    next === undefined
      ? 'move to the next Long Term Support line'
      : `move to Node.js ${next.major}, at the newest release that line has on that day`
  return `The floor is \`>=${floors[0]}\`, on Node.js ${line.major}, which reaches end of life on ${line.end}. From that day the packages that declare it ${move}.`
}

/**
 * Writes the statement of the policy.
 *
 * @param input - The policy and the packages
 * @returns The whole document, ending in a newline
 */
export function renderSupportDocument(input: DocumentInput): string {
  const bindings = bindingsOf(input.packages)
  const rows: Row[] = input.packages.map((pkg, index) => ({
    pkg,
    floor: declaredFloor(pkg.engine ?? undefined),
    reason: reasonOf(pkg, bindings[index]),
  }))
  const bound = rows.filter((row) => row.reason !== null)
  const free = rows.filter((row) => row.reason === null)
  const engineOf = (row: Row): string => (row.pkg.engine === null ? 'none' : `\`${row.pkg.engine}\``)
  return `${[
    '# Node.js Support',
    `<!-- Generated from ${POLICY_FILE} and each package's manifest. Regenerate it with "npx hf run tool-pipeline:node-support --write" rather than editing it by hand. -->`,
    'hyperfrontend supports the Long Term Support lines of Node.js that the Node.js project still maintains, and no others. A line that has reached end of life gets no more security releases, so a package that still promised to run there would be asking the people who install it to stay on a runtime with known vulnerabilities that nobody patches.',
    '## The Policy',
    [
      '- A package that runs on Node.js declares its floor, the `engines.node` of its manifest, on the oldest line Node.js still maintains, at the newest release that line had on the day the floor was set.',
      '- A package that needs a newer line declares that line instead, by the same rule.',
      '- A package that imports nothing of Node.js keeps the floor it was first published with. No Node.js release patches anything in it, so its floor says only which JavaScript engine its output needs, and every pull request still loads it on that release.',
      '- A package never declares a floor below the floor of a hyperfrontend package it depends on.',
      '- The floor rises once a year, when the oldest line reaches end of life. The rise is a breaking change: a major version of every package it reaches, and a minor version of one that is still below 1.0.',
    ].join('\n'),
    'The floor is the lowest release a package is tested on, not the release to stay on. Run the newest release of your line, which carries its latest security fixes.',
    '## Supported Lines',
    table(
      ['Line', 'Long Term Support since', 'End of life', 'Lowest release accepted'],
      input.policy.lines.map((line) => [`Node.js ${line.major}`, line.lts, line.end, `\`${line.floor}\``])
    ),
    "The days are the Node.js project's own, copied from its [release schedule](https://github.com/nodejs/Release#release-schedule).",
    '## The Next Rise',
    nextRise(input.policy.lines, bound),
    '## Packages That Run on Node.js',
    table(
      ['Package', 'Floor', 'Why it runs on Node.js'],
      bound.map((row) => [`\`${row.pkg.name}\``, engineOf(row), row.reason as string])
    ),
    '## Packages That Run Anywhere JavaScript Does',
    table(
      ['Package', 'Floor'],
      free.map((row) => [`\`${row.pkg.name}\``, engineOf(row)])
    ),
    '## How the Policy Is Held',
    [
      '- Every pull request, every push to `main` and a weekly run hold each floor above against the supported lines. A line within thirty days of its end of life raises a warning, and from the day it ends the run fails until the floor has moved.',
      '- The same runs compare the days on this page with the Node.js release schedule, so a day the Node.js project moves does not go unnoticed.',
      '- Every entry point of every package is loaded on the exact release its floor names, on every pull request that reaches the package.',
      '- Every application of this repository that declares a Node.js range, its demonstrations included, is held to the same lines and the same lowest releases, and is deployed on the pinned release.',
      '- The services and sites of this repository, its continuous integration and its development container all run one pinned release of Node.js. The pin may lack a security release of its line for at most fourteen days.',
    ].join('\n'),
  ].join('\n\n')}\n`
}

/**
 * Says whether the committed document is the one the policy file and the manifests give.
 *
 * @param committed - The document on disk, or null when there is none
 * @param rendered - The document as it should read
 * @returns Nothing when the two are the same, else one error
 */
export function documentFindings(committed: string | null, rendered: string): Finding[] {
  if (committed === rendered) return []
  return [
    {
      severity: Severity.Error,
      subject: DOCUMENT_FILE,
      message: `${committed === null ? 'is missing' : `is not what ${POLICY_FILE} and the manifests give`}. Regenerate it with \`npx hf run tool-pipeline:node-support --write\`.`,
    },
  ]
}
