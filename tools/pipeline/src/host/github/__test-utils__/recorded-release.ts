/**
 * A main run recorded on 2026-12-08, the merge of pull request 220 (commit 2212c3043): the projects whose publish task succeeded on
 * its Linux leg, each with its root and the version its manifest held, and the one tag the run pushed; and the changelog of the one
 * project it tagged, with the release page the run cut for that tag as the host still serves it.
 *
 * @module host/github/__test-utils__/recorded-release
 */

/** A published project of the run: its name, root and version. */
export interface RecordedProject {
  /** The project. */
  readonly name: string
  /** Its root. */
  readonly root: string
  /** The version its manifest held. */
  readonly version: string
}

/** The projects whose publish task succeeded in the run, in the order the leg ran them. */
export const PUBLISHED: readonly RecordedProject[] = [
  { name: 'lib-features', root: 'libs/features', version: '0.14.3' },
  { name: 'lib-workspace', root: 'libs/workspace', version: '0.9.0' },
  { name: 'lib-builder', root: 'libs/builder', version: '0.7.5' },
  { name: 'lib-linter', root: 'libs/linter', version: '0.3.5' },
  { name: 'lib-nexus', root: 'libs/nexus', version: '3.0.6' },
  { name: 'lib-network-protocol', root: 'libs/network-protocol', version: '2.0.6' },
  { name: 'lib-server', root: 'libs/server', version: '0.5.0' },
  { name: 'lib-versioning', root: 'libs/versioning', version: '0.12.0' },
  { name: 'lib-cryptography', root: 'libs/cryptography', version: '1.1.7' },
  { name: 'lib-project-scope', root: 'libs/project-scope', version: '0.6.1' },
  { name: 'lib-ui-utils', root: 'libs/utils/ui', version: '0.0.12' },
  { name: 'lib-logging', root: 'libs/logging', version: '1.0.4' },
  { name: 'lib-random-generator-utils', root: 'libs/utils/random-generator', version: '0.2.4' },
  { name: 'lib-state-machine', root: 'libs/state-machine', version: '0.2.4' },
  { name: 'lib-data-utils', root: 'libs/utils/data', version: '1.0.4' },
  { name: 'lib-forge', root: 'libs/forge', version: '0.2.0' },
  { name: 'lib-json-utils', root: 'libs/utils/json', version: '1.1.5' },
  { name: 'lib-list-utils', root: 'libs/utils/list', version: '0.1.4' },
  { name: 'lib-questions', root: 'libs/questions', version: '0.3.4' },
  { name: 'lib-string-utils', root: 'libs/utils/string', version: '1.0.5' },
  { name: 'lib-time-utils', root: 'libs/utils/time', version: '1.1.1' },
  { name: 'lib-function-utils', root: 'libs/utils/function', version: '1.0.4' },
  { name: 'lib-immutable-api-utils', root: 'libs/utils/immutable-api', version: '1.0.6' },
  { name: 'lib-testing', root: 'libs/testing', version: '0.5.3' },
]

/** The tags the run pushed. */
export const PUSHED: readonly string[] = ['lib-forge@0.2.0']

/** The changelog of lib-forge at the commit. */
export const FORGE_CHANGELOG =
  "# Changelog\n\nAll notable changes to this project will be documented in this file.\n\n## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...23f6bca835a6017c5025955b4e23de0d53ce5365) - 2026-12-08\n\n### Features\n\n- carry a test task's coverage in the run contract\n\n## 0.1.0 - 2026-12-07\n\n### Features\n\n- add a client of the run-state service\n- add the refusal a run-state service answers a write with\n- add host contracts and a model of host addresses\n"

/** The release page the run cut for lib-forge@0.2.0: its title and its notes. */
export const FORGE_RELEASE = {
  title: 'lib-forge v0.2.0',
  notes:
    "## [0.2.0](https://github.com/AndrewRedican/hyperfrontend/compare/2265c166bf6507fd0a1fa72e0331d80cb91b2b24...23f6bca835a6017c5025955b4e23de0d53ce5365) - 2026-12-08\n\n### Features\n\n- carry a test task's coverage in the run contract\n\n---\n📦 [View on npm](https://www.npmjs.com/package/@hyperfrontend/forge)\n📄 [Full Changelog](https://github.com/AndrewRedican/hyperfrontend/blob/main/libs/forge/CHANGELOG.md)",
}
