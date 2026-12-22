/**
 * The Contributor License Agreement check of a change request. Asked to sign are the account that
 * opened the change request and the account of the author of every commit it adds, but for an
 * application's account, which cannot agree to anything, and the account that owns the repository,
 * with whom the agreement is made. An account has signed when the register lists its number, as the
 * branch the change is proposed to holds the register. The check passes when everyone asked has
 * signed and the host links the author of every commit to an account. What the host says is a host
 * adapter's to read; nothing here names a host.
 *
 * @module release/cla
 */

import type { Capability } from '@hyperfrontend/forge'
import type { ClaSignature } from './cla-register'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { entryLines, readRegister } from './cla-register'

/** The sentence an account signs with: a comment on the change request that says this and nothing else. */
export const CLA_SENTENCE = 'I have read the CLA Document and I hereby sign the CLA'

/** How many characters of a commit's id a line names it by. */
const SHORT_ID = 9

/** An account on the host. */
export interface ClaAccount {
  /** The host's number of the account, which stays when the account is renamed. */
  readonly id: number
  /** The account's name, for a reader. */
  readonly name: string
  /** Whether the account is an application's and no person's. */
  readonly application: boolean
}

/** A commit a change request adds. */
export interface ClaCommit {
  /** The commit's id. */
  readonly id: string
  /** The account the host links the commit's author to, or null where it links none. */
  readonly author: ClaAccount | null
  /** The author's name as the commit carries it. */
  readonly authorName: string
}

/** What the host says of a change request, as far as the check reads it. */
export interface ClaChange {
  /** The account that opened it. */
  readonly opener: ClaAccount
  /** The account that owns the repository it is proposed to. */
  readonly owner: ClaAccount
  /** The short name of the branch it is proposed to. */
  readonly baseBranch: string
  /** Every commit it adds to that branch. */
  readonly commits: readonly ClaCommit[]
}

/** A comment on a change request. */
export interface ClaComment {
  /** The number of the account that wrote it. */
  readonly author: number
  /** What it says. */
  readonly body: string
  /** When it was written. */
  readonly at: string
  /** Its address. */
  readonly url: string
}

/** What the check reads from the host. Each read rejects where the host does not answer. */
export interface ClaReads {
  /** Who opened a change request, who owns the repository, the branch it is proposed to and the commits it adds. */
  change(id: string): Promise<ClaChange>
  /** The comments on a change request, the oldest first. */
  comments(id: string): Promise<readonly ClaComment[]>
}

/** An account a change request involves: the one that opened it, or the author of a commit it adds. */
export interface ClaParty {
  /** The account. */
  readonly account: ClaAccount
  /** Whether it opened the change request. */
  readonly opened: boolean
  /** How many of the commits it wrote. */
  readonly commits: number
  /** Why it is not asked to sign, or null where it is asked. */
  readonly exempt: 'owner' | 'application' | null
  /** Its signature in the register, or null where the register holds none. */
  readonly signature: ClaSignature | null
}

/** Where a change request stands with the agreement. */
export interface ClaStanding {
  /** The short name of the branch the change is proposed to. */
  readonly base: string
  /** Every account the change request involves, the one that opened it first. */
  readonly parties: readonly ClaParty[]
  /** The commits whose author the host links to no account. */
  readonly unmatched: readonly ClaCommit[]
}

/** What the lines of a verdict name. */
export interface ClaWording {
  /** The register's file, as a line names it. */
  readonly register: string
  /** Where the agreement's text is read. */
  readonly agreement: string
}

/** What the check says of a change request. */
export interface ClaVerdict {
  /** Whether everyone asked has signed and every commit has an account. */
  readonly passed: boolean
  /** The lines of the job's log. */
  readonly lines: readonly string[]
  /** The one line that says who does what next, or null where the check passes. */
  readonly action: string | null
}

/** What the check needs. */
export interface ClaCheckOptions {
  /** The change request the run checks, by the host's name for it. Null on any other run. */
  readonly change: string | null
  /** The host's reads, or the reason there are none. */
  readonly reads: Capability<ClaReads>
  /** Reads the register's text as a branch holds it, or null where the branch holds no register. It throws where the branch cannot be read. */
  readonly registerAt: (branch: string) => string | null
  /** The register's file, as a line names it. */
  readonly register: string
  /** Where the agreement's text is read, as a branch holds it. */
  readonly agreementOn: (branch: string) => string
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
  /** Writes the one line that says who does what next, as an error. */
  readonly fail: (line: string) => void
}

/** Why an account is not asked, as a line says it. */
const NOT_ASKED: Readonly<Record<'owner' | 'application', string>> = freeze({
  owner: 'the agreement is made with the owner of the repository',
  application: 'an application cannot agree to anything',
})

/**
 * Where a change request stands with the agreement: every account it involves, with why one is not
 * asked and the signature the register holds of it, and the commits no account can be asked for.
 *
 * @param change - What the host says of the change request
 * @param signatures - The register, as the branch the change is proposed to holds it
 * @returns The accounts, the one that opened the change request first and then each author in the order of the commits, and the commits without an account
 *
 * @example
 * ```typescript
 * const standing = claStanding(change, readRegister(text).signatures)
 * standing.parties.map((party) => [party.account.name, party.exempt, party.signature !== null])
 * // => [['octocat', null, true], ['owner', 'owner', false]]
 * ```
 */
export function claStanding(change: ClaChange, signatures: readonly ClaSignature[]): ClaStanding {
  const authors = change.commits.flatMap((commit) => (commit.author === null ? [] : [commit.author]))
  const accounts = from(createMap([change.opener, ...authors].map((account) => [account.id, account] as const)).values())
  return {
    base: change.baseBranch,
    parties: accounts.map((account) => ({
      account,
      opened: account.id === change.opener.id,
      commits: authors.filter((author) => author.id === account.id).length,
      exempt: account.id === change.owner.id ? 'owner' : account.application ? 'application' : null,
      // why: matched by the number alone, which stays when an account is renamed
      signature: signatures.find((signature) => signature.id === account.id) ?? null,
    })),
    unmatched: change.commits.filter((commit) => commit.author === null),
  }
}

/**
 * The accounts that are asked and have no signature in the register.
 *
 * @param standing - Where the change request stands
 * @returns Those accounts, in the order of the standing
 */
export function claUnsigned(standing: ClaStanding): readonly ClaParty[] {
  return standing.parties.filter((party) => party.exempt === null && party.signature === null)
}

/**
 * The comment an account signed with.
 *
 * @param comments - The comments on the change request, the oldest first
 * @param account - The account asked
 * @returns The earliest comment the account wrote that says the signing sentence and nothing else, or null
 *
 * @example
 * ```typescript
 * signingComment([{ author: 583231, body: `${CLA_SENTENCE}\n`, at: '2026-04-08T10:54:15Z', url }], octocat)?.at // => '2026-04-08T10:54:15Z'
 * ```
 */
export function signingComment(comments: readonly ClaComment[], account: ClaAccount): ClaComment | null {
  return comments.find((comment) => comment.author === account.id && comment.body.trim() === CLA_SENTENCE) ?? null
}

/**
 * What an account did in the change request.
 *
 * @param party - The account, whether it opened the change request and how many commits it wrote
 * @returns The words a line says it with
 */
function roleOf(party: ClaParty): string {
  const wrote = `wrote ${party.commits === 1 ? '1 commit' : `${party.commits} commits`}`
  if (!party.opened) return wrote
  return party.commits === 0 ? 'opened the pull request' : `opened the pull request and ${wrote}`
}

/**
 * A commit as a line names it.
 *
 * @param commit - Any commit
 * @returns The start of its id
 */
function shortOf(commit: ClaCommit): string {
  return commit.id.slice(0, SHORT_ID)
}

/**
 * The lines about a list, where it holds anything.
 *
 * @param list - What the lines are about
 * @param lines - The lines of a list that holds something
 * @returns Those lines, or none for an empty list
 */
function when<Item>(list: readonly Item[], lines: (list: readonly Item[]) => readonly string[]): readonly string[] {
  return list.length === 0 ? [] : lines(list)
}

/**
 * The names of accounts, as a line lists them.
 *
 * @param parties - The accounts
 * @returns Their names, separated by commas
 */
function namesOf(parties: readonly ClaParty[]): string {
  return parties.map((party) => party.account.name).join(', ')
}

/**
 * What the check says of a change request: a line for each account and for each commit without one,
 * then, where the check fails, how to sign, the entry a maintainer adds to the register for each
 * account that signed by comment, and how a commit comes by an account.
 *
 * @param standing - Where the change request stands
 * @param comments - Its comments, the oldest first; they are read only for the accounts without a signature
 * @param wording - The register's file and where the agreement is read
 * @returns Whether the check passes, the lines, and the one line that says who does what next
 *
 * @example
 * ```typescript
 * const verdict = claVerdict(claStanding(change, []), comments, { register: 'signatures.json', agreement: 'CLA.md' })
 * verdict.passed // => false, while the account that opened the change request has no signature in the register
 * verdict.action // => 'Not signed: octocat. To sign the Contributor License Agreement, comment on this pull request …'
 * ```
 */
export function claVerdict(standing: ClaStanding, comments: readonly ClaComment[], wording: ClaWording): ClaVerdict {
  const { parties, unmatched, base } = standing
  const where = `${wording.register} on ${base}`
  const commented = claUnsigned(standing).flatMap((party) => {
    const comment = signingComment(comments, party.account)
    return comment === null ? [] : [{ party, comment }]
  })
  const unsigned = claUnsigned(standing).filter((party) => !commented.some((entry) => entry.party === party))
  const statusOf = (party: ClaParty): string => {
    if (party.exempt !== null) return `not asked, ${NOT_ASKED[party.exempt]}`
    if (party.signature !== null) return `signed on ${party.signature.signedAt}, recorded in ${where}`
    const comment = commented.find((entry) => entry.party === party)?.comment
    return comment === undefined ? 'has not signed' : `signed by comment on ${comment.at} (${comment.url}), not recorded in ${where}`
  }
  const lines = [
    'The Contributor License Agreement is signed by the account that opens a pull request and by the author of every commit it adds.',
    ...parties.map((party) => `${party.account.name} ${roleOf(party)}: ${statusOf(party)}`),
    ...unmatched.map(
      (commit) => `commit ${shortOf(commit)} by ${commit.authorName}: linked to no account, so nobody can be asked to sign for it`
    ),
  ]
  const action = [
    ...when(unmatched, (commits) => [
      `Linked to no account: commit ${commits.map(shortOf).join(', ')}. Its author adds the email address the commit carries to their account, or commits again with an address the account holds.`,
    ]),
    ...when(commented, (entries) => [
      `Signed by comment and not recorded: ${namesOf(entries.map((entry) => entry.party))}. A maintainer adds the entry this job printed to ${where} and runs the job again.`,
    ]),
    // why: last, so the line ends with the sentence and nothing follows that could be taken for a part of it
    ...when(unsigned, (accounts) => [
      `Not signed: ${namesOf(accounts)}. To sign the Contributor License Agreement, comment on this pull request from your own account with exactly this sentence: ${CLA_SENTENCE}`,
    ]),
  ]
  if (action.length === 0) {
    const asked = parties.some((party) => party.exempt === null)
    return {
      passed: true,
      lines: [
        ...lines,
        `${asked ? 'Everyone asked has signed' : 'Nobody is asked to sign'} the Contributor License Agreement, so the check passes`,
      ],
      action: null,
    }
  }
  return {
    passed: false,
    lines: [
      ...lines,
      ...commented.flatMap(({ party, comment }) => [
        `${party.account.name} has nothing more to do: a maintainer records the signature by adding this entry to "signatures" in ${wording.register} with a commit on ${base}, and runs this job again:`,
        ...entryLines({ account: party.account.name, id: party.account.id, signedAt: comment.at, comment: comment.url }),
      ]),
      ...when(unsigned, (accounts) => [
        `To sign (${namesOf(accounts)}): read the agreement at ${wording.agreement}, then comment on this pull request from your own account with exactly this sentence:`,
        `    ${CLA_SENTENCE}`,
        `A maintainer then records the signature in ${where}, and the check passes when this job runs again. One signature covers every later pull request from the same account.`,
      ]),
      ...when(unmatched, () => [
        'To link a commit to an account, its author adds the email address the commit carries to their account, or commits again with an address the account holds, and pushes.',
      ]),
    ],
    action: action.join(' '),
  }
}

/**
 * Reads something the check needs, saying what could not be read where the read fails.
 *
 * @param what - What is read, as a line names it
 * @param from - Asks the host or the clone
 * @returns What it answered
 * @throws {Error} What could not be read, and why
 */
async function read<Value>(what: string, from: () => Value | Promise<Value>): Promise<Value> {
  try {
    return await from()
  } catch (error) {
    throw createError(`${what} could not be read: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * The verdict on a change request, from what the host and the register say.
 *
 * @param options - The host's reads, the register and what the lines name
 * @param id - The change request
 * @returns The verdict; a register that is not one fails the check with what is wrong with it
 * @throws {Error} What could not be read, and why
 */
async function judge(options: ClaCheckOptions, id: string): Promise<ClaVerdict> {
  const { value: reads, reason } = options.reads
  if (reads === null) throw createError(`the pull request could not be read: ${reason}`)
  const change = await read('the pull request', () => reads.change(id))
  const where = `${options.register} on ${change.baseBranch}`
  const register = readRegister(await read(where, () => options.registerAt(change.baseBranch)))
  if (register.problems.length > 0)
    return {
      passed: false,
      lines: register.problems.map((problem) => `${where}: ${problem}`),
      action: `${where} is not a register of signatures, so no signature is read from it. A maintainer corrects the file with a commit on ${change.baseBranch} and runs this job again.`,
    }
  const standing = claStanding(change, register.signatures)
  // why: a comment says who signed without being recorded, which is asked only while an account has no signature
  const comments = claUnsigned(standing).length === 0 ? [] : await read('the comments of the pull request', () => reads.comments(id))
  return claVerdict(standing, comments, { register: options.register, agreement: options.agreementOn(change.baseBranch) })
}

/**
 * Checks the change request a run checks against the agreement, prints what it found and answers
 * whether the check passes. A run that checks no change request passes. A read that fails, of the
 * host or of the register, fails the check with what could not be read: the check never passes for
 * want of an answer.
 *
 * @param options - The change request, the host's reads, the register, what the lines name and where they go
 * @returns True when everyone asked has signed and every commit has an account
 *
 * @example
 * ```typescript
 * const passed = await claCheck({ change: '116', reads, registerAt, register: 'signatures.json', agreementOn: () => 'CLA.md', say, fail })
 * process.exitCode = passed ? 0 : 1
 * ```
 */
export async function claCheck(options: ClaCheckOptions): Promise<boolean> {
  const { change, say, fail } = options
  if (change === null) {
    say('The run checks no pull request, so nobody is asked to sign the Contributor License Agreement')
    return true
  }
  try {
    const verdict = await judge(options, change)
    for (const line of verdict.lines) say(line)
    if (verdict.action !== null) fail(verdict.action)
    return verdict.passed
  } catch (error) {
    fail(`The Contributor License Agreement check fails: ${(error as Error).message}`)
    return false
  }
}
