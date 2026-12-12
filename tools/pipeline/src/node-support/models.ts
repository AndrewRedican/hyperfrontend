/**
 * What the Node.js support check reads and what it reports: the policy file, the packages and
 * pins it is held against, and a finding.
 *
 * @module node-support/models
 */

import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** One Long Term Support line of Node.js, as the policy file copies it from Node's own release schedule. */
export interface SupportLine {
  /** The major of the line, such as `22`. */
  readonly major: string
  /** The day the line became Long Term Support, `YYYY-MM-DD`. */
  readonly lts: string
  /** The day the line reaches end of life, `YYYY-MM-DD`: from that day Node.js ships it no security release. */
  readonly end: string
  /** The lowest release of the line a package or the workspace may declare, `major.minor.patch`. */
  readonly floor: string
}

/** The policy file, read. */
export interface SupportPolicy {
  /** Where Node.js publishes the schedule the lines are copied from. */
  readonly schedule: string
  /** Where Node.js publishes the index of its releases. */
  readonly releases: string
  /** The lines, lowest major first. */
  readonly lines: readonly SupportLine[]
}

/** What reading the policy file gave. */
export interface PolicyReading {
  /** The policy, or null when the file does not hold one. */
  readonly policy: SupportPolicy | null
  /** What keeps the file from being a policy, each as one sentence. */
  readonly problems: readonly string[]
}

/** A Node.js built-in a source file imports. */
export interface BuiltinImport {
  /** The file, workspace-relative with forward slashes. */
  readonly file: string
  /** The built-in, such as `node:fs`. */
  readonly module: string
}

/** A publishable library, as the check reads it. */
export interface SupportedPackage {
  /** The package's name. */
  readonly name: string
  /** Its manifest, workspace-relative with forward slashes. */
  readonly manifest: string
  /** Its `engines.node`, or null when the manifest declares none. */
  readonly engine: string | null
  /** Whether its manifest declares a command. */
  readonly command: boolean
  /** The first of its sources that imports a Node.js built-in, or null when none does. */
  readonly builtin: BuiltinImport | null
  /** The first-party packages its manifest depends on, peer dependencies included. */
  readonly dependencies: readonly string[]
}

/** An application of the workspace whose manifest declares a Node.js range. */
export interface SupportedApplication {
  /** Its manifest, workspace-relative with forward slashes. */
  readonly manifest: string
  /** Its `engines.node`. */
  readonly engine: string
}

/** The Node.js releases the workspace itself declares. */
export interface WorkspacePins {
  /** The release the version file names, or null when the file is missing or empty. */
  readonly pin: string | null
  /** The `engines.node` of the root manifest, or null when it declares none. */
  readonly engine: string | null
  /** The release the development container installs, or null when it names none. */
  readonly container: string | null
  /** The `engines.node` the generators give a package that declares none, or null when their source names none. */
  readonly generated: string | null
}

/** Why a package runs on Node.js, or that it does not. */
export interface Binding {
  /** The package's name. */
  readonly name: string
  /** Why the package runs on Node.js, as the end of a sentence, or null when nothing in it does. */
  readonly reason: string | null
  /** The dependency it runs on Node.js through, or null when it does so by itself or not at all. */
  readonly through: string | null
}

/** How much a finding weighs. */
export const Severity = freeze({
  /** The check fails. */
  Error: 'error',
  /** The check passes and says so out loud. */
  Warning: 'warning',
} as const)

/** How much a finding weighs. */
export type Severity = (typeof Severity)[keyof typeof Severity]

/** One thing the check found. */
export interface Finding {
  /** Whether it fails the check. */
  readonly severity: Severity
  /** What it is about: a package's name or a file. */
  readonly subject: string
  /** What is wrong, and the remedy. */
  readonly message: string
}

/** A release of Node.js, as its release index lists it. */
export interface IndexedRelease {
  /** The release, such as `v24.24.0`. */
  readonly version: string
  /** The day it was published, `YYYY-MM-DD`. */
  readonly date: string
  /** Whether it is a security release. */
  readonly security: boolean
}
