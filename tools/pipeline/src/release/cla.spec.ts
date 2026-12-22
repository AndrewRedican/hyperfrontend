import type { ClaAccount, ClaChange, ClaCheckOptions, ClaComment, ClaCommit, ClaReads } from './cla'
import type { ClaSignature } from './cla-register'
import { absent, present } from '@hyperfrontend/forge'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { CLA_SENTENCE, claCheck, claStanding, claUnsigned, claVerdict, signingComment } from './cla'

/** The account that owns the repository of the cases. */
const OWNER: ClaAccount = { id: 1, name: 'owner', application: false }

/** Two accounts of people, and one of an application. */
const OCTOCAT: ClaAccount = { id: 583231, name: 'octocat', application: false }
const HUBOT: ClaAccount = { id: 480938, name: 'hubot', application: false }
const UPDATER: ClaAccount = { id: 49699333, name: 'updater[bot]', application: true }

/** What the lines of the cases name. */
const WORDING = { register: 'signatures.json', agreement: 'https://example.test/o/r/CLA.md' }

/** The first line of every verdict. */
const RULE =
  'The Contributor License Agreement is signed by the account that opens a pull request and by the author of every commit it adds.'

/**
 * A commit of the cases.
 *
 * @param id - Its id
 * @param author - The account its author is linked to, or null
 * @param authorName - The name the commit carries
 * @returns What the host says of it
 */
function commit(id: string, author: ClaAccount | null, authorName = 'Jane Doe'): ClaCommit {
  return { id, author, authorName }
}

/**
 * A change request of the cases, proposed to `main` of the owner's repository.
 *
 * @param opener - The account that opened it
 * @param authors - The account of the author of each commit it adds, or null for a commit linked to none
 * @returns The change request
 */
function changeBy(opener: ClaAccount, ...authors: readonly (ClaAccount | null)[]): ClaChange {
  return { opener, owner: OWNER, baseBranch: 'main', commits: authors.map((author, index) => commit(`${index}abcdef0123456789`, author)) }
}

/**
 * The signature the register holds of an account.
 *
 * @param account - Who signed
 * @returns Its signature
 */
function signatureOf(account: ClaAccount): ClaSignature {
  return {
    account: account.name,
    id: account.id,
    signedAt: '2026-04-08T10:54:15Z',
    comment: `https://example.test/o/r/changes/7#note-${account.id}`,
  }
}

/**
 * A comment of the cases.
 *
 * @param account - The account that wrote it
 * @param at - When it was written
 * @param body - What it says, the signing sentence unless given
 * @returns What the host says of it
 */
function commentBy(account: ClaAccount, at = '2026-04-09T08:00:00Z', body: string = CLA_SENTENCE): ClaComment {
  return { author: account.id, body, at, url: `https://example.test/o/r/changes/7#note-${at}` }
}

/** What a check of the cases is made with, beside the reads. */
interface CaseCheck {
  /** The change request the run checks, `7` unless given. */
  readonly change?: string | null
  /** What the host says of the change request, or what the read rejects with. */
  readonly answers?: ClaChange | Error | string
  /** The comments on it, or what the read rejects with. */
  readonly comments?: readonly ClaComment[] | Error
  /** The register's text at the base, or what reading it throws. */
  readonly register?: string | null | Error
  /** The reason the host has no reads, in place of them. */
  readonly without?: string
}

/** What a check of the cases did. */
interface Checked {
  /** Whether it passed. */
  readonly passed: boolean
  /** The lines it said. */
  readonly said: string[]
  /** The lines it raised as errors. */
  readonly failed: string[]
  /** What it read, in order. */
  readonly read: string[]
}

/**
 * Runs the check of a case.
 *
 * @param check - The change request, what the host and the register answer
 * @returns Whether it passed, what it said and raised, and what it read
 */
async function checked(check: CaseCheck): Promise<Checked> {
  const { answers = changeBy(OCTOCAT, OCTOCAT), comments = [], register = null } = check
  const said: string[] = []
  const failed: string[] = []
  const read: string[] = []
  const reads: ClaReads = {
    change: async (id) => {
      read.push(`change ${id}`)
      return typeof answers === 'string' || answers instanceof Error ? promiseReject(answers) : answers
    },
    comments: async (id) => {
      read.push(`comments ${id}`)
      return comments instanceof Error ? promiseReject(comments) : comments
    },
  }
  const options: ClaCheckOptions = {
    change: check.change === undefined ? '7' : check.change,
    reads: check.without === undefined ? present(reads) : absent(check.without),
    registerAt: (branch) => {
      read.push(`register ${branch}`)
      if (register instanceof Error) throw register
      return register
    },
    register: WORDING.register,
    agreementOn: (branch) => `https://example.test/o/r/${branch}/CLA.md`,
    say: (line) => void said.push(line),
    fail: (line) => void failed.push(line),
  }
  return { passed: await claCheck(options), said, failed, read }
}

/**
 * The text of a register that holds the signatures of accounts.
 *
 * @param accounts - The accounts that signed
 * @returns The file's text
 */
function registerOf(...accounts: readonly ClaAccount[]): string {
  return stringify({ signatures: accounts.map(signatureOf) })
}

describe('claStanding', () => {
  it('lists the account that opened the change request first, then each author once, in the order of the commits', () => {
    const standing = claStanding(changeBy(OCTOCAT, HUBOT, OWNER, HUBOT, OCTOCAT), [])
    expect(standing.parties.map((party) => party.account.name)).toEqual(['octocat', 'hubot', 'owner'])
  })

  it('says of each account whether it opened the change request and how many commits it wrote', () => {
    const standing = claStanding(changeBy(OCTOCAT, HUBOT, HUBOT, OWNER), [])
    expect(standing.parties.map((party) => [party.account.name, party.opened, party.commits])).toEqual([
      ['octocat', true, 0],
      ['hubot', false, 2],
      ['owner', false, 1],
    ])
  })

  it('asks neither the owner of the repository nor an application, and asks every other account', () => {
    const standing = claStanding(changeBy(OWNER, OCTOCAT, UPDATER), [])
    expect(standing.parties.map((party) => [party.account.name, party.exempt])).toEqual([
      ['owner', 'owner'],
      ['octocat', null],
      ['updater[bot]', 'application'],
    ])
  })

  it('finds the signature of an account by its number, whatever name the register holds', () => {
    const renamed = { ...signatureOf(OCTOCAT), account: 'the-octocat' }
    expect(claStanding(changeBy(OCTOCAT), [signatureOf(HUBOT), renamed]).parties[0]?.signature).toEqual(renamed)
  })

  it('finds no signature of an account the register holds only the name of', () => {
    const namesake = { ...signatureOf(OCTOCAT), id: 7 }
    expect(claStanding(changeBy(OCTOCAT), [namesake]).parties[0]?.signature).toBeNull()
  })

  it('sets apart the commits whose author is linked to no account, which are no account to ask', () => {
    const standing = claStanding(changeBy(OCTOCAT, null, OCTOCAT), [])
    expect({ parties: standing.parties.map((party) => party.account.name), unmatched: standing.unmatched.map(({ id }) => id) }).toEqual({
      parties: ['octocat'],
      unmatched: ['0abcdef0123456789'],
    })
  })

  it('names the branch the change is proposed to', () => {
    expect(claStanding({ ...changeBy(OCTOCAT), baseBranch: 'next' }, []).base).toBe('next')
  })
})

describe('claUnsigned', () => {
  it('answers the accounts that are asked and have no signature, and no other', () => {
    const standing = claStanding(changeBy(OWNER, OCTOCAT, HUBOT, UPDATER), [signatureOf(OCTOCAT)])
    expect(claUnsigned(standing).map((party) => party.account.name)).toEqual(['hubot'])
  })
})

describe('signingComment', () => {
  it('answers the earliest comment the account signed with', () => {
    const comments = [commentBy(OCTOCAT, '2026-04-08T10:54:15Z'), commentBy(OCTOCAT, '2026-04-09T08:00:00Z')]
    expect(signingComment(comments, OCTOCAT)?.at).toBe('2026-04-08T10:54:15Z')
  })

  it('takes no comment of another account for the signature of this one', () => {
    expect(signingComment([commentBy(HUBOT)], OCTOCAT)).toBeNull()
  })

  it('reads the sentence with space around it as the sentence', () => {
    const comment = commentBy(OCTOCAT, '2026-04-08T10:54:15Z', `\n  ${CLA_SENTENCE}\r\n`)
    expect(signingComment([comment], OCTOCAT)).toBe(comment)
  })

  it.each([
    [`${CLA_SENTENCE}.`],
    [`"${CLA_SENTENCE}"`],
    [CLA_SENTENCE.toLowerCase()],
    [`${CLA_SENTENCE}\n\nThanks for the review!`],
    ['I sign the CLA'],
    [''],
  ])('takes %j for no signature: a comment signs when it says the sentence and nothing else', (body) => {
    expect(signingComment([commentBy(OCTOCAT, '2026-04-08T10:54:15Z', body)], OCTOCAT)).toBeNull()
  })
})

describe('claVerdict', () => {
  it('passes a change request everyone asked has signed, naming each account, what it did and where its signature is recorded', () => {
    const standing = claStanding(changeBy(OCTOCAT, OCTOCAT, OWNER, OWNER, UPDATER), [signatureOf(OCTOCAT)])
    expect(claVerdict(standing, [], WORDING)).toEqual({
      passed: true,
      lines: [
        RULE,
        'octocat opened the pull request and wrote 1 commit: signed on 2026-04-08T10:54:15Z, recorded in signatures.json on main',
        'owner wrote 2 commits: not asked, the agreement is made with the owner of the repository',
        'updater[bot] wrote 1 commit: not asked, an application cannot agree to anything',
        'Everyone asked has signed the Contributor License Agreement, so the check passes',
      ],
      action: null,
    })
  })

  it('passes a change request that asks nobody, saying so', () => {
    expect(claVerdict(claStanding(changeBy(OWNER, OWNER), []), [], WORDING)).toEqual({
      passed: true,
      lines: [
        RULE,
        'owner opened the pull request and wrote 1 commit: not asked, the agreement is made with the owner of the repository',
        'Nobody is asked to sign the Contributor License Agreement, so the check passes',
      ],
      action: null,
    })
  })

  it('fails a change request an account asked has not signed, saying how to sign', () => {
    expect(claVerdict(claStanding(changeBy(OCTOCAT, OWNER), []), [commentBy(HUBOT)], WORDING)).toEqual({
      passed: false,
      lines: [
        RULE,
        'octocat opened the pull request: has not signed',
        'owner wrote 1 commit: not asked, the agreement is made with the owner of the repository',
        'To sign (octocat): read the agreement at https://example.test/o/r/CLA.md, then comment on this pull request from your own account with exactly this sentence:',
        '    I have read the CLA Document and I hereby sign the CLA',
        'A maintainer then records the signature in signatures.json on main, and the check passes when this job runs again. One signature covers every later pull request from the same account.',
      ],
      action:
        'Not signed: octocat. To sign the Contributor License Agreement, comment on this pull request from your own account with exactly this sentence: I have read the CLA Document and I hereby sign the CLA',
    })
  })

  it('fails a change request whose account signed by comment and is not in the register, printing the entry a maintainer adds', () => {
    const comments = [commentBy(OCTOCAT, '2026-04-08T10:54:15Z'), commentBy(OCTOCAT, '2026-04-09T08:00:00Z')]
    expect(claVerdict(claStanding(changeBy(OCTOCAT, OCTOCAT, OCTOCAT), []), comments, WORDING)).toEqual({
      passed: false,
      lines: [
        RULE,
        'octocat opened the pull request and wrote 2 commits: signed by comment on 2026-04-08T10:54:15Z (https://example.test/o/r/changes/7#note-2026-04-08T10:54:15Z), not recorded in signatures.json on main',
        'octocat has nothing more to do: a maintainer records the signature by adding this entry to "signatures" in signatures.json with a commit on main, and runs this job again:',
        '    {',
        '      "account": "octocat",',
        '      "id": 583231,',
        '      "signedAt": "2026-04-08T10:54:15Z",',
        '      "comment": "https://example.test/o/r/changes/7#note-2026-04-08T10:54:15Z"',
        '    }',
      ],
      action:
        'Signed by comment and not recorded: octocat. A maintainer adds the entry this job printed to signatures.json on main and runs the job again.',
    })
  })

  it('fails a change request with a commit linked to no account, naming the commit by the start of its id and by its author', () => {
    const change = { ...changeBy(OWNER), commits: [commit('1a2b3c4d5e6f7a8b9c0d', null, 'Jane Doe')] }
    expect(claVerdict(claStanding(change, []), [], WORDING)).toEqual({
      passed: false,
      lines: [
        RULE,
        'owner opened the pull request: not asked, the agreement is made with the owner of the repository',
        'commit 1a2b3c4d5 by Jane Doe: linked to no account, so nobody can be asked to sign for it',
        'To link a commit to an account, its author adds the email address the commit carries to their account, or commits again with an address the account holds, and pushes.',
      ],
      action:
        'Linked to no account: commit 1a2b3c4d5. Its author adds the email address the commit carries to their account, or commits again with an address the account holds.',
    })
  })

  it('says everything there is to do in one line that ends with the sentence to sign with', () => {
    const standing = claStanding(changeBy(OCTOCAT, HUBOT, null, OWNER, null), [])
    expect(claVerdict(standing, [commentBy(HUBOT)], WORDING).action).toBe(
      [
        'Linked to no account: commit 1abcdef01, 3abcdef01. Its author adds the email address the commit carries to their account, or commits again with an address the account holds.',
        'Signed by comment and not recorded: hubot. A maintainer adds the entry this job printed to signatures.json on main and runs the job again.',
        `Not signed: octocat. To sign the Contributor License Agreement, comment on this pull request from your own account with exactly this sentence: ${CLA_SENTENCE}`,
      ].join(' ')
    )
  })

  it('names every account that has not signed in the one line', () => {
    const standing = claStanding(changeBy(OCTOCAT, HUBOT), [])
    expect(claVerdict(standing, [], WORDING).action).toEqual(expect.stringMatching(/^Not signed: octocat, hubot\. /))
  })

  it('prints an entry for each account that signed by comment, each from its own comment', () => {
    const comments = [commentBy(HUBOT, '2026-04-08T10:54:15Z'), commentBy(OCTOCAT, '2026-04-09T08:00:00Z')]
    const { lines } = claVerdict(claStanding(changeBy(OCTOCAT, HUBOT), []), comments, WORDING)
    expect(lines.filter((line) => line.includes('"signedAt"') || line.includes('"account"'))).toEqual([
      '      "account": "octocat",',
      '      "signedAt": "2026-04-09T08:00:00Z",',
      '      "account": "hubot",',
      '      "signedAt": "2026-04-08T10:54:15Z",',
    ])
  })
})

describe('claCheck', () => {
  it('passes a run that checks no change request, saying so and reading nothing', async () => {
    expect(await checked({ change: null })).toEqual({
      passed: true,
      said: ['The run checks no pull request, so nobody is asked to sign the Contributor License Agreement'],
      failed: [],
      read: [],
    })
  })

  it('fails where the host has no reads, with the reason there are none', async () => {
    expect(await checked({ without: 'no token' })).toEqual({
      passed: false,
      said: [],
      failed: ['The Contributor License Agreement check fails: the pull request could not be read: no token'],
      read: [],
    })
  })

  it('fails where the host refuses the change request, with what it answered, and reads nothing more', async () => {
    expect(await checked({ answers: createError('GET https://example.test/changes/7 answered 403') })).toEqual({
      passed: false,
      said: [],
      failed: [
        'The Contributor License Agreement check fails: the pull request could not be read: GET https://example.test/changes/7 answered 403',
      ],
      read: ['change 7'],
    })
  })

  it('fails where a read rejects with something that is no error, saying what it is', async () => {
    expect((await checked({ answers: 'offline' })).failed).toEqual([
      'The Contributor License Agreement check fails: the pull request could not be read: offline',
    ])
  })

  it('reads the register on the branch the host says the change is proposed to', async () => {
    expect((await checked({ answers: { ...changeBy(OWNER), baseBranch: 'next' } })).read).toEqual(['change 7', 'register next'])
  })

  it('fails where the register cannot be read on that branch, and never takes it for a register nobody signed', async () => {
    const outcome = await checked({ answers: changeBy(OWNER), register: createError('fatal: Not a valid object name origin/main') })
    expect({ passed: outcome.passed, failed: outcome.failed }).toEqual({
      passed: false,
      failed: [
        'The Contributor License Agreement check fails: signatures.json on main could not be read: fatal: Not a valid object name origin/main',
      ],
    })
  })

  it('fails on a register that is not one, with what is wrong with it, whoever is asked', async () => {
    expect(await checked({ answers: changeBy(OWNER), register: '{ "signatures": [{ "account": "octocat" }, 7] }' })).toEqual({
      passed: false,
      said: [
        "signatures.json on main: signatures[0].id must be the account's number, a whole number above zero",
        'signatures.json on main: signatures[0].signedAt must be the time of signing, written as 2026-04-08T10:54:15Z',
        'signatures.json on main: signatures[0].comment must be the address of the comment that signs',
        'signatures.json on main: signatures[1] must be an object with "account", "id", "signedAt" and "comment"',
      ],
      failed: [
        'signatures.json on main is not a register of signatures, so no signature is read from it. A maintainer corrects the file with a commit on main and runs this job again.',
      ],
      read: ['change 7', 'register main'],
    })
  })

  it('passes where everyone asked is in the register, without reading the comments', async () => {
    const outcome = await checked({ answers: changeBy(OCTOCAT, HUBOT, OWNER), register: registerOf(OCTOCAT, HUBOT) })
    expect({ passed: outcome.passed, failed: outcome.failed, read: outcome.read }).toEqual({
      passed: true,
      failed: [],
      read: ['change 7', 'register main'],
    })
  })

  it('reads the comments where an account asked is not in the register', async () => {
    expect((await checked({ answers: changeBy(OCTOCAT, HUBOT), register: registerOf(OCTOCAT) })).read).toEqual([
      'change 7',
      'register main',
      'comments 7',
    ])
  })

  it('fails where the comments cannot be read, with what the host answered', async () => {
    const outcome = await checked({ comments: createError('GET https://example.test/changes/7/comments answered 502') })
    expect({ passed: outcome.passed, failed: outcome.failed }).toEqual({
      passed: false,
      failed: [
        'The Contributor License Agreement check fails: the comments of the pull request could not be read: GET https://example.test/changes/7/comments answered 502',
      ],
    })
  })

  it('says the lines of the verdict and raises its one line as the error', async () => {
    const change = changeBy(OCTOCAT, OCTOCAT)
    const comments = [commentBy(OCTOCAT)]
    const verdict = claVerdict(claStanding(change, []), comments, { ...WORDING, agreement: 'https://example.test/o/r/main/CLA.md' })
    expect(await checked({ answers: change, comments })).toEqual({
      passed: false,
      said: verdict.lines,
      failed: [verdict.action],
      read: ['change 7', 'register main', 'comments 7'],
    })
  })

  it('names the agreement as the branch the change is proposed to holds it', async () => {
    const { said } = await checked({ answers: { ...changeBy(OCTOCAT), baseBranch: 'next' } })
    expect(said.filter((line) => line.startsWith('To sign'))).toEqual([
      'To sign (octocat): read the agreement at https://example.test/o/r/next/CLA.md, then comment on this pull request from your own account with exactly this sentence:',
    ])
  })
})
