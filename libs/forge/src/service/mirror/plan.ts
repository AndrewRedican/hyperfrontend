import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** One ref a push mirror sends: created, updated or deleted on the remote, and only while the remote still holds what was expected. */
export interface MirrorPush {
  /** The ref's full name. */
  readonly ref: string
  /** The object id Forge holds for it, or `null` to delete it on the remote. */
  readonly local: string | null
  /** The object id the remote must still hold for the push to go through, or `null` for a ref it must lack. */
  readonly expect: string | null
}

/** One ref whose remote value Forge never mirrored: pushed only when the remote's commit is an ancestor of Forge's. */
export interface MirrorCheck {
  /** The ref's full name. */
  readonly ref: string
  /** The object id Forge holds for it. */
  readonly local: string
  /** The object id the remote holds for it. */
  readonly remote: string
}

/** What one run of a push mirror does with every ref Forge, the remote or the state knows. */
export interface MirrorPlan {
  /** Refs the remote holds as Forge does, by name: recorded as mirrored. */
  readonly same: ReadonlyMap<string, string>
  /** Refs to send. */
  readonly pushes: readonly MirrorPush[]
  /** Refs to send only as a fast-forward. */
  readonly checks: readonly MirrorCheck[]
  /** Refs someone deleted on the remote after Forge mirrored them: left alone. */
  readonly deleted: readonly string[]
  /** Refs the remote holds that Forge lacks and never mirrored at that value: left alone. */
  readonly extra: readonly string[]
  /** Refs neither side holds any more: forgotten. */
  readonly gone: readonly string[]
}

/** What Git reported of the refs of one push. */
export interface PushReport {
  /** Refs the remote took. */
  readonly taken: readonly string[]
  /** Refs refused because the remote no longer held what was expected. */
  readonly stale: readonly string[]
  /** Refs refused for any other reason. */
  readonly refused: readonly string[]
}

/** The most refs one push sends. */
export const BATCH_REFS = 100

/**
 * The most characters of ref arguments one push carries. A command line on Windows holds 32,767 characters, and the rest is left to the
 * command, the repository's directory and a URL of at most 2,048.
 */
export const BATCH_CHARACTERS = 24000

/**
 * Decides what a push mirror does with each ref, from the object id Forge holds, the one the remote holds and the one the state says was
 * last mirrored. Every combination falls in exactly one case: the same on both sides is recorded; a ref the remote lacks is created when
 * it was never mirrored and left alone when it was, since someone deleted it there; a ref the remote holds at the mirrored value is
 * updated or deleted, whatever the history between; a ref the remote holds at any other value is sent only as a fast-forward when Forge
 * has it, and is an extra one when Forge does not; and a ref neither side holds is forgotten. Nothing the remote holds is ever
 * overwritten or deleted unless Forge itself put that value there.
 *
 * @param local - The refs Forge holds, by name.
 * @param remote - The refs the remote holds, by name.
 * @param mirrored - The refs the state says were last mirrored, by name.
 * @returns The plan, each list in the order of the refs' names.
 *
 * @example A branch that moved on, and one someone else pushed to the remote
 * ```typescript
 * const plan = planMirror(
 *   new Map([['refs/heads/main', second]]),
 *   new Map([['refs/heads/main', first], ['refs/heads/theirs', other]]),
 *   { 'refs/heads/main': first }
 * )
 * // plan.pushes: [{ ref: 'refs/heads/main', local: second, expect: first }], plan.extra: ['refs/heads/theirs']
 * ```
 */
export function planMirror(
  local: ReadonlyMap<string, string>,
  remote: ReadonlyMap<string, string>,
  mirrored: Readonly<Record<string, string>>
): MirrorPlan {
  const same = createMap<string, string>()
  const pushes: MirrorPush[] = []
  const checks: MirrorCheck[] = []
  const deleted: string[] = []
  const extra: string[] = []
  const gone: string[] = []
  for (const ref of [...createSet([...local.keys(), ...remote.keys(), ...keys(mirrored)])].sort()) {
    const mine = local.get(ref)
    const theirs = remote.get(ref)
    const before = mirrored[ref]
    if (mine !== undefined && theirs === mine) same.set(ref, mine)
    else if (mine !== undefined && theirs === undefined && before === undefined) pushes.push({ ref, local: mine, expect: null })
    else if (mine !== undefined && theirs === undefined) deleted.push(ref)
    else if (mine !== undefined && theirs === before) pushes.push({ ref, local: mine, expect: theirs as string })
    else if (mine !== undefined) checks.push({ ref, local: mine, remote: theirs as string })
    else if (theirs !== undefined && theirs === before) pushes.push({ ref, local: null, expect: theirs })
    else if (theirs !== undefined) extra.push(ref)
    else gone.push(ref)
  }
  return freeze({ same, pushes, checks, deleted, extra, gone })
}

/**
 * Writes the two arguments of one ref for `git push`: the lease, which holds the push to the value the remote is expected to have, and
 * the refspec, which names Forge's object by its id so that what is sent is exactly what was read.
 *
 * @param push - The ref to send.
 * @returns The lease option and the refspec.
 *
 * @example A ref the remote must lack, and a deletion
 * ```typescript
 * pushArguments({ ref: 'refs/heads/new', local: id, expect: null }) // ['--force-with-lease=refs/heads/new:', `${id}:refs/heads/new`]
 * pushArguments({ ref: 'refs/heads/old', local: null, expect: id }) // [`--force-with-lease=refs/heads/old:${id}`, ':refs/heads/old']
 * ```
 */
export function pushArguments(push: MirrorPush): readonly [lease: string, refspec: string] {
  return [`--force-with-lease=${push.ref}:${push.expect ?? ''}`, `${push.local ?? ''}:${push.ref}`]
}

/**
 * Splits the refs to send into pushes of at most 100 refs and 24,000 characters of arguments each, so that one command line holds them
 * on every platform. A ref whose own arguments pass the bound goes alone.
 *
 * @param pushes - The refs to send, in order.
 * @returns The batches, in order, none empty.
 *
 * @example Two hundred and fifty short refs
 * ```typescript
 * batchesOf(pushes).map((batch) => batch.length) // [100, 100, 50]
 * ```
 */
export function batchesOf(pushes: readonly MirrorPush[]): readonly (readonly MirrorPush[])[] {
  const batches: MirrorPush[][] = []
  let characters = 0
  for (const push of pushes) {
    const size = pushArguments(push).join(' ').length
    const batch = batches[batches.length - 1]
    if (batch === undefined || batch.length === BATCH_REFS || characters + size > BATCH_CHARACTERS) {
      batches.push([push])
      characters = size
    } else {
      batch.push(push)
      characters += size
    }
  }
  return batches
}

/**
 * Reads lines of `<object id><separator><ref>`, as `for-each-ref` and `ls-remote` print them, keeping branches and tags alone: a pattern
 * given to `ls-remote` would also match the tail of a ref such as `refs/other/refs/heads/x`, and a peeled tag's line, which ends in
 * `^{}`, names no ref.
 *
 * @param output - What Git printed.
 * @param separator - What stands between the object id and the ref: a space for `for-each-ref`, a tab for `ls-remote`.
 * @returns The refs under `refs/heads/` and `refs/tags/`, by name.
 *
 * @example The lines of `ls-remote` for one annotated tag
 * ```typescript
 * readRefLines(`${tag}\trefs/tags/v1\n${commit}\trefs/tags/v1^{}\n`, '\t') // Map { 'refs/tags/v1' => tag }
 * ```
 */
export function readRefLines(output: string, separator: ' ' | '\t'): ReadonlyMap<string, string> {
  const refs = createMap<string, string>()
  for (const line of output.split(/\r?\n/)) {
    const at = line.indexOf(separator)
    const ref = line.slice(at + 1)
    if (at > 0 && (ref.startsWith('refs/heads/') || ref.startsWith('refs/tags/')) && !ref.endsWith('^{}')) refs.set(ref, line.slice(0, at))
  }
  return refs
}

/**
 * Reads what `git push --porcelain` printed: one line per ref, `<flag><tab><from>:<to><tab><summary>`. A flag of `!` is a refusal, which
 * is a stale one when its summary ends in `(stale info)`: the remote no longer held what the lease expected. Any other flag is a ref the
 * remote took or already had.
 *
 * @param output - The standard output of the push.
 * @returns The refs taken, the refs stale and the refs refused otherwise.
 *
 * @example A push of which one ref was stale
 * ```typescript
 * readPushReport(`To https://git.acme.example/acme/widgets.git\n*\t${id}:refs/heads/new\t[new branch]\n!\t${id}:refs/heads/main\t[rejected] (stale info)\nDone\n`)
 * // { taken: ['refs/heads/new'], stale: ['refs/heads/main'], refused: [] }
 * ```
 */
export function readPushReport(output: string): PushReport {
  const taken: string[] = []
  const stale: string[] = []
  const refused: string[] = []
  for (const line of output.split(/\r?\n/)) {
    const [flag, names, summary] = line.split('\t')
    // how: only a ref's line has three fields; the line that names the remote and the closing one have no tab
    if (names === undefined || summary === undefined) continue
    // how: a ref's name holds no colon, so whatever follows the last one is the ref on the remote
    const ref = names.slice(names.lastIndexOf(':') + 1)
    if (flag !== '!') taken.push(ref)
    else if (summary.endsWith('(stale info)')) stale.push(ref)
    else refused.push(ref)
  }
  return freeze({ taken, stale, refused })
}
