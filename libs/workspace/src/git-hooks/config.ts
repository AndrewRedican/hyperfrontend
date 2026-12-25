/**
 * What `hooks.config.ts` and `hooks.local.config.ts` hold: per hook, the named steps that run in
 * order, what `hf push` and `hf watch` need to know of the repository's host and its run-state
 * service, and per clone, the steps it does not run. Both are checked when they are defined and
 * again when they are loaded, so a file written without the helpers is read the same way.
 *
 * @module git-hooks/config
 */

import type { DeclaredHosts } from '@hyperfrontend/forge/hosts'
import { isKnownHost, KNOWN_HOSTS } from '@hyperfrontend/forge/hosts'
import { isRunStateName } from '@hyperfrontend/forge/runs'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { parseURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { refusal } from '../runner/refusal'

/** The Git hooks a workspace configures, in the order a commit and a push reach them. */
export const GIT_HOOKS = /*#__PURE__*/ freeze(['pre-commit', 'commit-msg', 'pre-push'] as const)

/** One of the Git hooks. */
export type GitHook = (typeof GIT_HOOKS)[number]

/** The name the steps of `hf push` go by: they run before the push, outside any Git hook. */
export const PUSH_STEPS = 'push'

/** A list of steps a configuration names: a Git hook, or the steps `hf push` runs first. */
export type HookName = GitHook | typeof PUSH_STEPS

/** One step of a hook. */
export interface HookStep {
  /** The name the step is listed, skipped and selected by: letters, digits, `.`, `_` and `-`. */
  readonly name: string
  /**
   * The program and its arguments, started without a shell from the workspace root. `hf` is this
   * command line and `node` the running Node.js; any other program is found on the search path,
   * the workspace's `node_modules/.bin` first.
   */
  readonly run: readonly string[]
  /** Variables set for the step, over the environment the hook runs in. */
  readonly env?: Readonly<Record<string, string>>
  /** What is printed when the step fails. */
  readonly failText?: string
  /** Whether the files that were fully staged before the step, and that it changed, are staged again after it. */
  readonly stageFixed?: boolean
  /** Whether the arguments Git gave the hook follow the step's own. */
  readonly passArgs?: boolean
}

/** The steps of each hook, in the order they run. */
export type HookLists = { readonly [Hook in HookName]?: readonly HookStep[] }

/** The run-state service `hf watch` reads a commit's runs from. */
export interface RunStateSettings {
  /** The service's origin: `https:`, or `http:` on loopback. */
  readonly origin: string
  /** The service's name for the repository. */
  readonly tenant: string
  /** The service's name for the CI host the runs are written by. */
  readonly host: string
}

/** What `hf push` and `hf watch` know of the repository's host and its runs. */
export interface ChangeRequestSettings {
  /** Whether `hf push` opens a change request for the branch it pushed; false when left out, and `--change-request` opens one for a single push. */
  readonly open?: boolean
  /** Hosts whose name does not say what software they run, by lower-case hostname. */
  readonly hosts?: DeclaredHosts
  /** How long `hf push` waits for Git's credential helper, in milliseconds, from 1000 to 120000; 10000 when left out. */
  readonly credentialTimeoutMs?: number
  /** Where `hf watch` reads runs from; it needs it. */
  readonly runState?: RunStateSettings
}

/** A workspace's hooks: the steps of each, in the order they run, and the settings of the change requests. */
export interface HooksConfig extends HookLists {
  /** What `hf push` and `hf watch` know of the repository's host and its runs. No hook: no step list reads it. */
  readonly changeRequests?: ChangeRequestSettings
}

/** What one clone changes about the workspace's hooks. */
export interface LocalHooksConfig {
  /** The steps this clone does not run: a step's name, or `<hook>:<step>` for the step of one hook. */
  readonly skip?: readonly string[]
}

// why: a bundler cannot prove that spreading a list has no effect, so the spread sits inside a call it may drop whole
/** The lists of steps a configuration may hold. */
const HOOK_NAMES: readonly string[] = /*#__PURE__*/ (() => [...GIT_HOOKS, PUSH_STEPS])()

/** The member of a configuration that holds the settings of the change requests, beside the hooks. */
const CHANGE_REQUESTS = 'changeRequests'

/** What the settings of the change requests may hold. */
const SETTINGS_FIELDS = ['open', 'hosts', 'credentialTimeoutMs', 'runState']

/** The shortest and the longest wait for Git's credential helper, in milliseconds. */
const CREDENTIAL_TIMEOUT_MS = { min: 1000, max: 120_000 }

/** What a declared host may hold. */
const HOST_FIELDS = ['kind', 'origin']

/** What the run-state settings may hold. */
const RUN_STATE_FIELDS = ['origin', 'tenant', 'host']

/** The hostnames of loopback, as a parsed URL writes them. */
const LOOPBACK = /^(?:localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])$/

/** What a step may hold. */
const STEP_FIELDS = ['name', 'run', 'env', 'failText', 'stageFixed', 'passArgs']

/** The names a step may go by. */
const STEP_NAME = /^[A-Za-z0-9][\w.-]*$/

/**
 * Whether a value is a list of texts.
 *
 * @param value - What a field holds
 * @returns True for an array holding strings alone
 */
function isTexts(value: unknown): value is string[] {
  return isArray(value) && value.every((item) => typeof item === 'string')
}

/**
 * Whether a value is an object with fields, as against a list or nothing.
 *
 * @param value - What a file exports or a list holds
 * @returns True for a non-null object that is not an array
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Refuses a step that could not run or be named.
 *
 * @param hook - The hook holding the step
 * @param step - What the list holds at the step's place
 * @returns The step's name
 * @throws {Error} A refusal saying which field is wrong
 */
function checkedStep(hook: string, step: unknown): string {
  if (!isRecord(step) || typeof step['name'] !== 'string' || !STEP_NAME.test(step['name'])) {
    throw refusal(`${hook}: every step needs a name of letters, digits, ".", "_" and "-"`)
  }
  const at = `${hook}: step ${step['name']}`
  const unknown = entries(step).find(([field]) => !STEP_FIELDS.includes(field))
  if (unknown !== undefined) throw refusal(`${at} has no field ${unknown[0]}; a step takes ${STEP_FIELDS.join(', ')}`)
  if (!isTexts(step['run']) || step['run'].length === 0 || step['run'][0] === '') {
    throw refusal(`${at} needs run, the program and its arguments as an array of strings`)
  }
  if (step['env'] !== undefined && !(isRecord(step['env']) && isTexts(entries(step['env']).map(([, value]) => value)))) {
    throw refusal(`${at}: env holds variables as strings`)
  }
  if (step['failText'] !== undefined && typeof step['failText'] !== 'string') throw refusal(`${at}: failText is a string`)
  for (const flag of ['stageFixed', 'passArgs']) {
    if (step[flag] !== undefined && typeof step[flag] !== 'boolean') throw refusal(`${at}: ${flag} is true or false`)
  }
  return step['name']
}

/**
 * Refuses a member a settings object does not take.
 *
 * @param at - Where the object is, for the refusal
 * @param value - The object
 * @param fields - What it may hold
 * @throws {Error} A refusal naming the first member it does not take
 */
function onlyFields(at: string, value: Record<string, unknown>, fields: readonly string[]): void {
  const unknown = keys(value).find((field) => !fields.includes(field))
  if (unknown !== undefined) throw refusal(`${at} has no field ${unknown}; it takes ${fields.join(', ')}`)
}

/**
 * Reads a text as a web origin of one of the protocols allowed.
 *
 * @param value - What a field holds
 * @param secure - Whether plain `http:` is refused off loopback
 * @returns True for an origin with nothing after it, `https:` or allowed `http:`
 */
function isOrigin(value: unknown, secure: boolean): boolean {
  const url = typeof value === 'string' ? parseURL(value) : null
  if (url === null || url.origin !== value) return false
  return url.protocol === 'https:' || (url.protocol === 'http:' && (!secure || LOOPBACK.test(url.hostname)))
}

/**
 * Refuses a declared host that `hostOf` could not look up or whose origin is not a web origin.
 *
 * @param hostname - The key it is declared under
 * @param host - What the key holds
 * @throws {Error} A refusal naming the field that is wrong, never echoing a value
 */
function checkHost(hostname: string, host: unknown): void {
  // how: a parsed URL lower-cases its hostname and cuts off a port, a path and a user, so only a lower-case hostname comes back as it went in
  if (parseURL(`http://${hostname}`)?.hostname !== hostname) {
    throw refusal(`${CHANGE_REQUESTS}.hosts: every key is a lower-case hostname, with no port or path`)
  }
  const at = `${CHANGE_REQUESTS}.hosts.${hostname}`
  if (!isRecord(host)) throw refusal(`${at} is an object with a kind`)
  onlyFields(at, host, HOST_FIELDS)
  if (typeof host['kind'] !== 'string' || !isKnownHost(host['kind'])) throw refusal(`${at}.kind is one of ${KNOWN_HOSTS.join(', ')}`)
  if (host['origin'] !== undefined && !isOrigin(host['origin'], false)) throw refusal(`${at}.origin is an http: or https: origin`)
}

/**
 * Refuses run-state settings a client could not be built from.
 *
 * @param runState - What the field holds
 * @throws {Error} A refusal naming the field that is wrong, never echoing a value
 */
function checkRunState(runState: unknown): void {
  const at = `${CHANGE_REQUESTS}.runState`
  if (!isRecord(runState)) throw refusal(`${at} is an object with an origin, a tenant and a host`)
  onlyFields(at, runState, RUN_STATE_FIELDS)
  if (!isOrigin(runState['origin'], true)) throw refusal(`${at}.origin is an https: origin, or http: on loopback`)
  for (const name of ['tenant', 'host'] as const) {
    const value = runState[name]
    if (typeof value !== 'string' || !isRunStateName(name, value)) throw refusal(`${at}.${name} is not a name the run-state service takes`)
  }
}

/**
 * Refuses settings of the change requests that `hf push` or `hf watch` could not use.
 *
 * @param settings - What the member holds
 * @throws {Error} A refusal naming the field that is wrong, never echoing a value
 */
function checkChangeRequests(settings: unknown): void {
  if (!isRecord(settings)) throw refusal(`${CHANGE_REQUESTS} is an object`)
  onlyFields(CHANGE_REQUESTS, settings, SETTINGS_FIELDS)
  if (settings['open'] !== undefined && typeof settings['open'] !== 'boolean') throw refusal(`${CHANGE_REQUESTS}.open is true or false`)
  const timeout = settings['credentialTimeoutMs']
  if (
    timeout !== undefined &&
    !(isInteger(timeout) && (timeout as number) >= CREDENTIAL_TIMEOUT_MS.min && (timeout as number) <= CREDENTIAL_TIMEOUT_MS.max)
  ) {
    throw refusal(
      `${CHANGE_REQUESTS}.credentialTimeoutMs is a whole number of milliseconds from ${CREDENTIAL_TIMEOUT_MS.min} to ${CREDENTIAL_TIMEOUT_MS.max}`
    )
  }
  const { hosts, runState } = settings
  if (hosts !== undefined) {
    if (!isRecord(hosts)) throw refusal(`${CHANGE_REQUESTS}.hosts is an object of hosts by hostname`)
    for (const [hostname, host] of entries(hosts)) checkHost(hostname, host)
  }
  if (runState !== undefined) checkRunState(runState)
}

/**
 * Reads a value as a hooks configuration.
 *
 * @param value - What `hooks.config.ts` exports
 * @returns The configuration
 * @throws {Error} A refusal naming the hook it does not know, the step that could not run or share its name, or the setting that is wrong
 *
 * @example Reading what a configuration file exports
 * ```typescript
 * import { checkHooks } from '@hyperfrontend/workspace/git-hooks'
 *
 * checkHooks({ 'pre-push': [{ name: 'lint', run: ['hf', 'affected', '-t', 'lint'] }] }) // => the same object
 * checkHooks({ 'post-merge': [] }) // throws: post-merge is not a hook this configures; the hooks are pre-commit, commit-msg, pre-push, push
 * checkHooks({ changeRequests: { open: 'yes' } }) // throws: changeRequests.open is true or false
 * ```
 */
export function checkHooks(value: unknown): HooksConfig {
  if (!isRecord(value)) throw refusal('the hooks are an object with a list of steps per hook')
  for (const [hook, steps] of entries(value)) {
    if (hook === CHANGE_REQUESTS) {
      checkChangeRequests(steps)
      continue
    }
    if (!HOOK_NAMES.includes(hook)) throw refusal(`${hook} is not a hook this configures; the hooks are ${HOOK_NAMES.join(', ')}`)
    if (!isArray(steps)) throw refusal(`${hook} takes a list of steps`)
    const names = steps.map((step) => checkedStep(hook, step))
    const repeated = names.find((name, index) => names.indexOf(name) !== index)
    if (repeated !== undefined) throw refusal(`${hook} names the step ${repeated} twice`)
  }
  return value as HooksConfig
}

/**
 * Reads a value as one clone's preferences.
 *
 * @param value - What `hooks.local.config.ts` exports
 * @returns The preferences
 * @throws {Error} A refusal when `skip` is not a list of names
 *
 * @example Reading what a local file exports
 * ```typescript
 * import { checkLocalHooks } from '@hyperfrontend/workspace/git-hooks'
 *
 * checkLocalHooks({ skip: ['pipeline', 'pre-commit:format'] }) // => the same object
 * checkLocalHooks({ skip: 'pipeline' }) // throws: skip takes a list of step names
 * ```
 */
export function checkLocalHooks(value: unknown): LocalHooksConfig {
  if (!isRecord(value)) throw refusal('the local hooks are an object')
  if (value['skip'] !== undefined && !isTexts(value['skip'])) throw refusal('skip takes a list of step names')
  return value as LocalHooksConfig
}

/**
 * Declares the hooks of a workspace, in `hooks.config.ts` at its root. Each hook is a list of
 * named steps that run in order; the first that fails ends the hook.
 *
 * @param config - The steps of each hook, and the settings of the change requests
 * @returns The configuration, checked
 * @throws {Error} A refusal naming the hook it does not know, the step that could not run or share its name, or the setting that is wrong
 *
 * @example Formatting what is committed and checking what is pushed
 * ```typescript
 * import { defineHooks } from '@hyperfrontend/workspace/git-hooks'
 *
 * export default defineHooks({
 *   'pre-commit': [{ name: 'format', run: ['hf', 'format', '--write'], stageFixed: true }],
 *   'pre-push': [
 *     {
 *       name: 'checks',
 *       run: ['hf', 'affected', '-t', 'typecheck,lint', '-t', 'test'],
 *       failText: 'A check failed. Each task wrote its log under .hf/logs.',
 *     },
 *   ],
 * })
 * ```
 *
 * @example A repository on a self-hosted Forgejo whose runs `hf watch` follows
 * ```typescript
 * import { defineHooks } from '@hyperfrontend/workspace/git-hooks'
 *
 * export default defineHooks({
 *   push: [{ name: 'version', run: ['hf', 'run', 'workspace:version:all'] }],
 *   changeRequests: {
 *     hosts: { 'code.example.com': { kind: 'forgejo' } },
 *     runState: { origin: 'https://runs.example.com', tenant: 'acme', host: 'forgejo' },
 *   },
 * })
 * ```
 */
export function defineHooks(config: HooksConfig): HooksConfig {
  return checkHooks(config)
}

/**
 * Declares what one clone changes about the workspace's hooks, in an untracked
 * `hooks.local.config.ts` beside the configuration.
 *
 * @param config - The steps this clone does not run
 * @returns The preferences, checked
 * @throws {Error} A refusal when `skip` is not a list of names
 *
 * @example A clone that leaves the long step to the pull request
 * ```typescript
 * import { defineLocalHooks } from '@hyperfrontend/workspace/git-hooks'
 *
 * export default defineLocalHooks({ skip: ['pipeline'] })
 * ```
 */
export function defineLocalHooks(config: LocalHooksConfig): LocalHooksConfig {
  return checkLocalHooks(config)
}

/**
 * The names of every step a configuration holds, plain and qualified by hook.
 *
 * @param config - The hooks
 * @returns Each step as `<step>` and as `<hook>:<step>`
 *
 * @example Telling a skip that names nothing from one that names a step
 * ```typescript
 * import { stepNames } from '@hyperfrontend/workspace/git-hooks'
 *
 * stepNames({ 'pre-push': [{ name: 'audit', run: ['hf', 'run-many', '-t', 'audit', '--all'] }] }).has('pre-push:audit') // => true
 * ```
 */
export function stepNames(config: HooksConfig): ReadonlySet<string> {
  return createSet(
    entries(config)
      .filter(([hook]) => hook !== CHANGE_REQUESTS)
      .flatMap(([hook, steps]) => (steps as readonly HookStep[]).flatMap((step) => [step.name, `${hook}:${step.name}`]))
  )
}
