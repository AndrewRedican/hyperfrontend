/* lint-disable workspace/lib-require-jsdoc-example */
import type { SchemeIdentity } from '../address/parts'
import type { RepositoryAddress } from '../address/types'
import type { ChangeRun, CiFiles, CiHostOptions, CiRun } from '../ci-host'
import type { HostFetch } from '../host-environment'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries, freeze, hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { repositoryOn } from '../address/parts'

/** A repository in an event's payload, as far as it is read. */
interface PayloadRepository {
  /** `owner/name`. */
  readonly full_name?: unknown
}

/** A label in an event's payload, as far as it is read. */
interface PayloadLabel {
  /** What the label is called. */
  readonly name?: unknown
}

/** One side of a pull request in an event's payload, as far as it is read. */
interface PayloadSide {
  /** The commit. */
  readonly sha?: unknown
  /** The branch. */
  readonly ref?: unknown
  /** The repository it is in; null when that repository is gone. */
  readonly repo?: PayloadRepository | null
}

/** The pull request of a `pull_request` event's payload, as far as it is read. */
export interface PayloadPullRequest {
  /** Its number. */
  readonly number?: unknown
  /** Its title when the run started. */
  readonly title?: unknown
  /** Its head. */
  readonly head?: PayloadSide
  /** Its base. */
  readonly base?: PayloadSide
  /** Its labels when the run started. */
  readonly labels?: readonly PayloadLabel[]
}

/** A `pull_request` event's payload, as far as it is read. */
interface PullRequestEvent {
  /** The pull request. */
  readonly pull_request?: PayloadPullRequest
}

/** What each event that starts a run is to a pipeline, on the hosts whose events are named alike. */
export const TRIGGERS: Readonly<Record<string, CiRun['trigger']>> = /*#__PURE__*/ freeze({
  push: 'push',
  pull_request: 'change',
  workflow_dispatch: 'manual',
  schedule: 'schedule',
})

// note: What ends a line in a file of outputs, where a value holding one would start another output.
const LINE_BREAK = /[\r\n]/

// note: What an output's name is made of.
const OUTPUT_NAME = /^[A-Za-z0-9_-]+$/

/**
 * Reads a text of a payload or a variable.
 *
 * @param value - The field.
 * @returns The text, or null where the field holds none or the empty text, which a CI host hands for a value it does not have.
 */
export function textOf(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * Reads a count a variable holds.
 *
 * @param text - The variable's value, or null.
 * @returns The count, or null where it is no positive safe integer.
 */
export function positiveIntegerOf(text: string | null): number | null {
  const count = text === null ? 0 : +text
  return isSafeInteger(count) && count > 0 ? count : null
}

/**
 * Reads what started a run, by the event's name as the host's own table has it. A name the table does not hold itself, such as one
 * of an object's built-in members, is `other`.
 *
 * @param triggers - The host's table.
 * @param event - The event's name, or null.
 * @returns What started the run.
 */
export function triggerOf(triggers: Readonly<Record<string, CiRun['trigger']>>, event: string | null): CiRun['trigger'] {
  return event !== null && hasOwn(triggers, event) ? (triggers[event] as CiRun['trigger']) : 'other'
}

/**
 * Reads the pull request of a `pull_request` event's payload, once.
 *
 * @param files - How the file is read.
 * @param path - The file that holds the payload, or null.
 * @returns The pull request, or undefined where the payload cannot be read or holds none.
 */
export function pullRequestIn(files: CiFiles, path: string | null): PayloadPullRequest | undefined {
  if (path === null) return undefined
  try {
    return (parse(files.readText(path)) as PullRequestEvent).pull_request
  } catch {
    return undefined
  }
}

/**
 * Reads the change request a run checks from a pull request of an event's payload.
 *
 * @param pull - The pull request, or undefined.
 * @param checkout - What the host checks out on such a run.
 * @returns The change run, or null where the pull request lacks what is needed.
 */
export function changeRunOf(pull: PayloadPullRequest | undefined, checkout: ChangeRun['checkout']): ChangeRun | null {
  const id = typeof pull?.number === 'number' ? `${pull.number}` : null
  const head = textOf(pull?.head?.sha)
  const headBranch = textOf(pull?.head?.ref)
  const baseBranch = textOf(pull?.base?.ref)
  if (id === null || head === null || headBranch === null || baseBranch === null) return null
  const headRepository = textOf(pull?.head?.repo?.full_name)
  return {
    id,
    head,
    headBranch,
    baseBranch,
    fork: headRepository === null || headRepository !== textOf(pull?.base?.repo?.full_name),
    labels: (pull?.labels ?? []).flatMap((label) => (typeof label.name === 'string' ? [label.name] : [])),
    checkout,
    title: textOf(pull?.title),
  }
}

/**
 * Writes the lines of a file of outputs, after checking the whole batch: nothing is written for a batch that holds one wrong entry.
 *
 * @param values - The values, by name.
 * @returns Every `<name>=<value>` line, each with its end.
 * @throws {Error} For a name of other characters than letters, digits, `_` and `-`, or a value that spans lines.
 */
export function outputLines(values: Readonly<Record<string, string>>): string {
  const batch = entries(values)
  for (const [name, value] of batch) {
    if (!OUTPUT_NAME.test(name)) throw createError(`${name} is no output name`)
    if (LINE_BREAK.test(value)) throw createError(`the value of ${name} spans lines, which an output file reads as more outputs`)
  }
  return batch.map(([name, value]) => `${name}=${value}\n`).join('')
}

/**
 * Reads how a CI host adapter sends a request.
 *
 * @param options - What the factory was given.
 * @returns The `fetch` given, or the global one, looked up when a request is sent.
 */
export function fetchOf(options: CiHostOptions): HostFetch {
  return options.fetch ?? ((address, init) => globalThis.fetch(address, init))
}

/**
 * Reads the repository a job's variables name, on the server they name. The origin is the URL origin of the server's address, so a
 * server mounted below its origin gives the origin alone; nothing else is repaired.
 *
 * @param scheme - The address scheme of the host the job runs on.
 * @param server - The address of the server, or null.
 * @param path - The repository's path on the server, or null.
 * @returns The repository, or null where either is missing or the server is no `http:` or `https:` address.
 */
export function jobRepositoryOf(scheme: SchemeIdentity, server: string | null, path: string | null): RepositoryAddress | null {
  if (server === null || path === null) return null
  try {
    const address = createURL(server)
    return address.protocol === 'https:' || address.protocol === 'http:' ? repositoryOn(scheme, address.origin, path) : null
  } catch {
    return null
  }
}
