import type { SupportedPackage, SupportPolicy, WorkspacePins } from '../models'

/** A policy of two lines: Node.js 22, which ends on 2027-04-30, and Node.js 24, a year after. */
export const POLICY: SupportPolicy = {
  schedule: 'https://schedule.example/schedule.json',
  releases: 'https://releases.example/index.json',
  lines: [
    { major: '22', lts: '2024-10-29', end: '2027-04-30', floor: '22.24.0' },
    { major: '24', lts: '2025-10-28', end: '2028-04-30', floor: '24.24.0' },
  ],
}

/** A day on which neither line of the policy is near its end. */
export const TODAY = '2026-12-11'

/** Pins the policy accepts and that agree with one another. */
export const PINS: WorkspacePins = { pin: '24.24.0', engine: '>=24.24.0', container: '24.24.0', generated: '>=22.24.0' }

/**
 * A package that imports nothing of Node.js and depends on nothing, with what a test says of it.
 *
 * @param name - The package's short name
 * @param stated - What the test states about it
 * @returns The package
 */
export function pkg(name: string, stated: Partial<SupportedPackage> = {}): SupportedPackage {
  return {
    name: `@hyperfrontend/${name}`,
    manifest: `libs/${name}/package.json`,
    engine: '>=18.0.0',
    command: false,
    builtin: null,
    dependencies: [],
    ...stated,
  }
}
