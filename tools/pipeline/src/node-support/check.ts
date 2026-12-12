/**
 * The rules of the Node.js support check: which packages run on Node.js, and whether every
 * floor they declare, and the release the workspace pins, sits on a Long Term Support line
 * Node.js still maintains. A line within thirty days of its end of life is a warning, and from
 * the day it ends an error.
 *
 * @module node-support/check
 */

import type { Binding, Finding, SupportedApplication, SupportedPackage, SupportLine, SupportPolicy, WorkspacePins } from './models'
import { declaredFloor, majorOf } from '../pipeline/commands'
import { Severity } from './models'
import { POLICY_FILE } from './policy'
import { compareReleases, daysBetween, isRelease } from './releases'

/** How many days before a line's end of life the check starts to warn. */
export const WARNING_DAYS = 30

/** The file that pins the release every environment of the workspace runs, workspace-relative. */
export const PIN_FILE = '.nvmrc'

/** The root manifest, workspace-relative. */
export const ROOT_MANIFEST = 'package.json'

/** The development container's definition, workspace-relative. */
export const CONTAINER_FILE = '.devcontainer/devcontainer.json'

/** The source that holds the floor the generators give a package that declares none, workspace-relative. */
export const GENERATOR_FILE = 'libs/workspace/src/generators/shared/node-floor.ts'

/** What the check is held against. */
export interface SupportInput {
  /** The policy file, read. */
  readonly policy: SupportPolicy
  /** The publishable libraries. */
  readonly packages: readonly SupportedPackage[]
  /** The applications whose manifest declares a Node.js range. */
  readonly applications: readonly SupportedApplication[]
  /** The releases the workspace itself declares. */
  readonly pins: WorkspacePins
  /** The day the check runs, `YYYY-MM-DD`. */
  readonly today: string
}

/** What the policy says about one declared release. */
interface Verdict {
  /** Whether it fails the check. */
  readonly severity: Severity
  /** What is wrong, as a clause. */
  readonly problem: string
  /** The release to move to, or null when the policy lists no line to move to. */
  readonly move: string | null
}

/**
 * Says which packages run on Node.js and why: one that declares a command, one whose sources
 * import a Node.js built-in, and one that depends on either, however far down.
 *
 * @param packages - The publishable libraries
 * @returns One binding per package, in the order given
 */
export function bindingsOf(packages: readonly SupportedPackage[]): Binding[] {
  const reasons: Record<string, string> = {}
  const throughs: Record<string, string> = {}
  for (const pkg of packages) {
    if (pkg.command) reasons[pkg.name] = 'it declares a command'
    else if (pkg.builtin !== null) reasons[pkg.name] = `${pkg.builtin.file} imports ${pkg.builtin.module}`
  }
  let grew = true
  while (grew) {
    grew = false
    for (const pkg of packages) {
      const through = reasons[pkg.name] === undefined ? pkg.dependencies.find((dependency) => reasons[dependency] !== undefined) : undefined
      if (through !== undefined) {
        reasons[pkg.name] = `it depends on ${through}, which runs on Node.js`
        throughs[pkg.name] = through
        grew = true
      }
    }
  }
  return packages.map((pkg) => ({ name: pkg.name, reason: reasons[pkg.name] ?? null, through: throughs[pkg.name] ?? null }))
}

/**
 * The lowest release of the oldest line still maintained, past a given line when one is named.
 *
 * @param policy - The lines the workspace accepts
 * @param today - The day the check runs
 * @param past - The line to look past, or null to start from the oldest
 * @returns The release to move to, or null when the policy lists no such line
 */
function moveOf(policy: SupportPolicy, today: string, past: SupportLine | null): string | null {
  const next = policy.lines.find((line) => line.end > today && (past === null || Number(line.major) > Number(past.major)))
  return next === undefined ? null : next.floor
}

/**
 * Holds one declared release against the policy.
 *
 * @param release - The release a floor or a pin names
 * @param policy - The lines the workspace accepts
 * @param today - The day the check runs
 * @returns What is wrong with it, or null when nothing is
 */
function judge(release: string, policy: SupportPolicy, today: string): Verdict | null {
  const major = majorOf(release)
  const line = policy.lines.find((candidate) => candidate.major === major)
  if (line === undefined) {
    return {
      severity: Severity.Error,
      problem: `Node.js ${major} is not a Long Term Support line ${POLICY_FILE} lists`,
      move: moveOf(policy, today, null),
    }
  }
  if (line.end <= today) {
    return { severity: Severity.Error, problem: `Node.js ${major} reached end of life on ${line.end}`, move: moveOf(policy, today, null) }
  }
  if (compareReleases(release, line.floor) < 0) {
    return {
      severity: Severity.Error,
      problem: `that is below ${line.floor}, the lowest release of Node.js ${major} this workspace accepts`,
      move: line.floor,
    }
  }
  if (daysBetween(today, line.end) <= WARNING_DAYS) {
    return {
      severity: Severity.Warning,
      problem: `Node.js ${major} reaches end of life on ${line.end}, and from that day this is an error`,
      move: moveOf(policy, today, line),
    }
  }
  return null
}

/**
 * The remedy for a verdict.
 *
 * @param verdict - What the policy said of a release
 * @param advise - Words the release to move to into an instruction
 * @returns One sentence
 */
function adviceOf(verdict: Verdict, advise: (release: string) => string): string {
  return verdict.move === null
    ? `${POLICY_FILE} lists no line to move to: copy the next Long Term Support line from Node's schedule into it first.`
    : advise(verdict.move)
}

/**
 * Checks the floor of every package that runs on Node.js, and that no package declares a floor
 * below one of its dependencies.
 *
 * @param input - The policy, the packages and the day
 * @returns The findings, in package order
 */
function packageFindings(input: SupportInput): Finding[] {
  const findings: Finding[] = []
  const floors: Record<string, string | null> = {}
  for (const pkg of input.packages) floors[pkg.name] = declaredFloor(pkg.engine ?? undefined)
  for (const { name, reason } of bindingsOf(input.packages)) {
    if (reason === null) continue
    const floor = floors[name]
    if (floor === null) {
      findings.push({
        severity: Severity.Error,
        subject: name,
        message: `runs on Node.js (${reason}) and declares no floor the check can read. Its engines.node must be >=major.minor.patch.`,
      })
      continue
    }
    const verdict = judge(floor, input.policy, input.today)
    if (verdict !== null) {
      findings.push({
        severity: verdict.severity,
        subject: name,
        message: `runs on Node.js (${reason}) and declares >=${floor}: ${verdict.problem}. ${adviceOf(verdict, (release) => `Declare >=${release}.`)}`,
      })
    }
  }
  for (const pkg of input.packages) {
    const floor = floors[pkg.name]
    if (floor === null) continue
    for (const dependency of pkg.dependencies) {
      const theirs = floors[dependency] ?? null
      if (theirs !== null && compareReleases(floor, theirs) < 0) {
        findings.push({
          severity: Severity.Error,
          subject: pkg.name,
          message: `declares >=${floor}, below the >=${theirs} of ${dependency}, which it depends on. A floor is never below a dependency's.`,
        })
      }
    }
  }
  return findings
}

/**
 * The release an alternative of a range starts at.
 *
 * @param alternative - One alternative of an `engines.node` range, such as `^22.24.0` or `>=24.24.0`
 * @returns The release, or null when the alternative is spelled any other way
 */
function startOf(alternative: string): string | null {
  const release = alternative.startsWith('^') ? alternative.slice(1) : alternative.startsWith('>=') ? alternative.slice(2) : ''
  return isRelease(release) ? release : null
}

/**
 * Checks every alternative of the range each application declares, as the floor of a package
 * that runs on Node.js is checked: an application is deployed on the release the workspace pins,
 * and its range is what it tells the people who run it themselves.
 *
 * @param input - The policy, the applications and the day
 * @returns An error or a warning per alternative the policy does not accept, in manifest order
 */
function applicationFindings(input: SupportInput): Finding[] {
  const findings: Finding[] = []
  for (const { manifest, engine } of input.applications) {
    for (const alternative of engine.split('||').map((part) => part.trim())) {
      const release = startOf(alternative)
      if (release === null) {
        findings.push({
          severity: Severity.Error,
          subject: manifest,
          message: `declares engines.node ${engine}, which the check cannot read. Spell each alternative ^major.minor.patch or >=major.minor.patch.`,
        })
        continue
      }
      const verdict = judge(release, input.policy, input.today)
      if (verdict !== null) {
        findings.push({
          severity: verdict.severity,
          subject: manifest,
          message: `names ${alternative} in its engines.node: ${verdict.problem}. ${adviceOf(verdict, (move) => `Drop the alternative, or name ${move} or a later release of its line in its place.`)}`,
        })
      }
    }
  }
  return findings
}

/**
 * Checks the floor the generators give a package that declares none, which a new package ships
 * with, as the floor of a package that runs on Node.js is checked.
 *
 * @param input - The policy, the pins and the day
 * @returns An error or a warning for the default, or nothing
 */
function generatorFindings(input: SupportInput): Finding[] {
  const floor = declaredFloor(input.pins.generated ?? undefined)
  if (floor === null) {
    return [{ severity: Severity.Error, subject: GENERATOR_FILE, message: 'must hold the default engines.node as >=major.minor.patch.' }]
  }
  const verdict = judge(floor, input.policy, input.today)
  if (verdict === null) return []
  return [
    {
      severity: verdict.severity,
      subject: GENERATOR_FILE,
      message: `gives a new package >=${floor}: ${verdict.problem}. ${adviceOf(verdict, (release) => `Make the default >=${release}.`)}`,
    },
  ]
}

/**
 * Checks the release the workspace pins, and that the root manifest and the development
 * container name the same one.
 *
 * @param input - The policy, the pins and the day
 * @returns An error or a warning for the pin, and an error for each file that names another release
 */
function pinFindings(input: SupportInput): Finding[] {
  const { pin, engine, container } = input.pins
  if (pin === null || !isRelease(pin)) {
    return [{ severity: Severity.Error, subject: PIN_FILE, message: 'must name one release of Node.js, major.minor.patch.' }]
  }
  const findings: Finding[] = []
  const verdict = judge(pin, input.policy, input.today)
  if (verdict !== null) {
    findings.push({
      severity: verdict.severity,
      subject: PIN_FILE,
      message: `pins Node.js ${pin}: ${verdict.problem}. ${adviceOf(verdict, (release) => `Pin ${release} or a later release of its line.`)}`,
    })
  }
  if (engine !== `>=${pin}`) {
    findings.push({
      severity: Severity.Error,
      subject: ROOT_MANIFEST,
      message: `declares engines.node ${engine ?? 'nowhere'}; it must be >=${pin}, the release ${PIN_FILE} pins.`,
    })
  }
  if (container !== pin) {
    findings.push({
      severity: Severity.Error,
      subject: CONTAINER_FILE,
      message: `installs Node.js ${container ?? 'without naming a release'}; it must install ${pin}, the release ${PIN_FILE} pins.`,
    })
  }
  return findings
}

/**
 * Runs every rule that needs nothing but the workspace's own files and the day.
 *
 * @param input - The policy, the packages, the pins and the day
 * @returns The findings: the packages' first, then the applications', the generators' default and the workspace's own
 */
export function checkSupport(input: SupportInput): Finding[] {
  return [...packageFindings(input), ...applicationFindings(input), ...generatorFindings(input), ...pinFindings(input)]
}
