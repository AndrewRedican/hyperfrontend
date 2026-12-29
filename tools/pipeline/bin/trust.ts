/**
 * The commands about the names and the trusted publishers npm holds for this repository's packages: `notify` is the plan job's
 * warning of each library about to release under a name the registry has never seen, and `establish` is `trust`, the command a
 * person runs to create those names and attach their publishers.
 *
 * @module bin/trust
 */

import type { CiHost } from '@hyperfrontend/forge'
import type { WorkspaceGraph } from '@hyperfrontend/workspace/graph'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { shimCommand } from '@hyperfrontend/project-scope/core/process'
import { HOST_LAYOUT } from '../src/host/layout'
import { runCommand } from '../src/pipeline/execute'
import { npmNameProbe, releasingPackages, unseenPackages } from '../src/pipeline/registry'
import { establishTrust, unseenLines, unseenWarning } from '../src/release/trust'

/** How long npm asks anyone who configures several packages to wait between two of them. */
const BETWEEN_PACKAGES_MS = 2000

/** What the commands share with the pipeline's command line. */
export interface TrustContext {
  /** The workspace root, absolute. */
  readonly root: string
  /** The CI host the process runs on, or null. */
  readonly host: CiHost | null
  /** Writes a line to standard output. */
  readonly say: (line: string) => void
  /** Appends lines to the run's summary when asked for and the CI host shows one. */
  readonly summarise: (lines: readonly string[]) => void
  /** The graph of the working tree. */
  readonly graphOf: () => WorkspaceGraph
}

/** What the plan job and a person call. */
export interface TrustCommands {
  /** Warns of each releasing library whose name the registry has never seen. */
  readonly notify: () => Promise<void>
  /** Creates the names the registry lacks and attaches publishers; resolves false when npm failed a command. */
  readonly establish: (named: readonly string[], dryRun: boolean) => Promise<boolean>
}

/**
 * A new directory outside the workspace, so npm reads neither a manifest nor the configuration of the repository.
 *
 * @returns Its path
 */
function scratchDirectory(): string {
  return mkdtempSync(join(tmpdir(), 'hf-trust-'))
}

/**
 * The commands, bound to the workspace and the host.
 *
 * @param context - The workspace, the host and how lines are written
 * @returns The plan job's warning and the command a person runs
 */
export function trustCommands(context: TrustContext): TrustCommands {
  const { root, host, say, summarise } = context
  return {
    notify: async () => {
      const unseen = await unseenPackages(context.graphOf().projects.values(), npmNameProbe({ cwd: root, run: runCommand }))
      if (unseen.length === 0) return
      say(host?.log.annotation?.('warning', unseenWarning(unseen), 'npm has never seen') ?? unseenWarning(unseen))
      summarise(unseenLines(unseen))
    },
    establish: (named, dryRun) =>
      establishTrust({
        releasing: releasingPackages(context.graphOf().projects.values()),
        named,
        probe: npmNameProbe({ cwd: root, run: runCommand }),
        repository: HOST_LAYOUT.repository.path,
        workflow: basename(HOST_LAYOUT.mainDefinition),
        dryRun,
        npm: {
          onTerminal: (args, cwd) => {
            const npm = shimCommand('npm', args)
            return spawnSync(npm.file, npm.args, { cwd, stdio: 'inherit', shell: npm.shell }).status === 0
          },
          captured: (args, cwd) => {
            const npm = shimCommand('npm', args)
            // why: npm's own notices and errors go to the terminal as they come; only what it answers is kept
            const ended = spawnSync(npm.file, npm.args, { cwd, encoding: 'utf8', stdio: ['inherit', 'pipe', 'inherit'], shell: npm.shell })
            return { ok: ended.status === 0, stdout: ended.stdout ?? '' }
          },
        },
        stubDirectory: (manifest) => {
          const directory = scratchDirectory()
          writeFileSync(join(directory, 'package.json'), `${manifest}\n`)
          return directory
        },
        home: scratchDirectory(),
        say,
        pause: () => createPromise<void>((resolve) => setTimeout(resolve, BETWEEN_PACKAGES_MS)),
      }),
  }
}
