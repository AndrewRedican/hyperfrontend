/* lint-disable workspace/lib-require-jsdoc-example */
import type { DataLayout } from '../data-dir'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A configuration pair a child gets through `GIT_CONFIG_COUNT`: its key and its value. */
export type ConfigPair = readonly [key: string, value: string]

/** Where a child's Git reaches a remote through, when the instance states either. */
export interface OutboundRoute {
  /** The proxy of a mirror's calls, or `null`. */
  readonly proxy: string | null
  /** Certificate authorities a mirror's calls trust beside the system's, or `null`. */
  readonly caFile: string | null
}

/** What a child's environment is built from. */
export interface ChildEnvironmentInput {
  /** The platform the child is spawned for. */
  readonly platform: NodeJS.Platform
  /** The data directory's layout: the children's home, configuration and hooks. */
  readonly layout: Pick<DataLayout, 'gitHome' | 'gitConfig' | 'hooks'>
  /** The service's own environment, from which only `PATH` and, on Windows, four variables of the system are taken. */
  readonly inherited: Readonly<Record<string, string | undefined>>
  /** The checked `Git-Protocol` header of a transport call, or `null`. */
  readonly protocol: string | null
  /** The route of a call that contacts a remote, or `null` for every other call. */
  readonly outbound: OutboundRoute | null
  /** Pairs of the call's own, after the instance's: a mirror's credential, for one. */
  readonly pairs: readonly ConfigPair[]
}

/**
 * Lists the configuration every child gets: no hook ever runs, the pack windows, the delta bases, big blobs and threads are bounded, a
 * quiet transfer keeps its connection alive, every object is checked, and nothing packs or maintains after a push or a fetch.
 *
 * @param hooks - The empty hooks directory.
 * @returns The pairs, in order.
 */
export function childConfiguration(hooks: string): readonly ConfigPair[] {
  return freeze([
    ['core.hooksPath', hooks],
    ['core.packedGitLimit', '128m'],
    ['core.packedGitWindowSize', '16m'],
    ['core.deltaBaseCacheLimit', '32m'],
    ['core.bigFileThreshold', '16m'],
    ['pack.threads', '1'],
    ['transfer.unpackLimit', '1'],
    ['uploadpack.keepAlive', '1'],
    ['receive.keepAlive', '1'],
    ['receive.fsckObjects', 'true'],
    ['transfer.fsckObjects', 'true'],
    ['gc.auto', '0'],
    ['maintenance.auto', 'false'],
  ])
}

/**
 * Builds a child's environment. Nothing is inherited but `PATH` and, on Windows, `SystemRoot`, `TEMP`, `TMP` and `PATHEXT`: the home, the
 * global configuration and every setting are Forge's own, so no file of the host's configures a child.
 *
 * @param input - The platform, the layout, the service's environment and what the call adds.
 * @returns The environment, a plain record.
 */
export function childEnvironment(input: ChildEnvironmentInput): Record<string, string> {
  const { platform, layout, inherited, protocol, outbound } = input
  const pairs = [
    ...childConfiguration(layout.hooks),
    ...(outbound !== null && outbound.proxy !== null ? [['http.proxy', outbound.proxy] as const] : []),
    ...(outbound !== null && outbound.caFile !== null ? [['http.sslCAInfo', outbound.caFile] as const] : []),
    ...input.pairs,
  ]
  const environment: Record<string, string> = {
    PATH: inherited['PATH'] ?? '',
    HOME: layout.gitHome,
    XDG_CONFIG_HOME: layout.gitHome,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: layout.gitConfig,
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_COUNT: `${pairs.length}`,
  }
  pairs.forEach(([key, value], index) => {
    environment[`GIT_CONFIG_KEY_${index}`] = key
    environment[`GIT_CONFIG_VALUE_${index}`] = value
  })
  if (protocol !== null) environment['GIT_PROTOCOL'] = protocol
  if (platform === 'win32') {
    for (const name of ['SystemRoot', 'TEMP', 'TMP', 'PATHEXT']) {
      const value = inherited[name]
      if (value !== undefined) environment[name] = value
    }
    environment['USERPROFILE'] = layout.gitHome
  }
  return environment
}
