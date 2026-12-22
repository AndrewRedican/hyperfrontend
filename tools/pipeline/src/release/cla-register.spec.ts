import type { ClaSignature, Git } from './cla-register'
import { execFileSync } from 'node:child_process'
import { after as afterAll } from 'node:test'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { entryLines, readRegister, registerTextAt } from './cla-register'

/** The register's file in the cases. */
const PATH = 'signatures.json'

/** A signature as the register holds one. */
const SIGNATURE: ClaSignature = {
  account: 'octocat',
  id: 583231,
  signedAt: '2026-04-08T10:54:15Z',
  comment: 'https://example.test/o/r/changes/7#note-1',
}

/** The register that holds that signature, as its file is written. */
const COMMITTED = `${stringify({ signatures: [SIGNATURE] }, null, 2)}\n`

/**
 * What is wrong with a register that holds one entry.
 *
 * @param entry - What the list holds in place of a signature
 * @returns The problems the reader names
 */
function problemsOf(entry: unknown): readonly string[] {
  return readRegister(stringify({ signatures: [entry] })).problems
}

const clone = createTempDir({ prefix: 'cla-register-', tree: { [PATH]: COMMITTED, 'README.md': '# fixture\n' } })
afterAll(() => clone.remove())

/**
 * Runs git in the clone of the cases, as a fixed identity.
 *
 * @param args - The git arguments
 * @returns What git printed
 */
const git: Git = (args) =>
  execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@localhost', ...args], {
    cwd: clone.path,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })

git(['init', '-q', '-b', 'main'])
git(['add', '-A'])
git(['commit', '-q', '-m', 'base'])
// context: the working tree then holds a register the commit does not, as the checkout of a change that edits it would
clone.write(PATH, stringify({ signatures: [SIGNATURE, { ...SIGNATURE, account: 'self-signed', id: 7 }] }))

describe('readRegister', () => {
  it('reads no file as a register nobody has signed', () => {
    expect(readRegister(null)).toEqual({ signatures: [], problems: [] })
  })

  it('reads a list that holds nothing as a register nobody has signed', () => {
    expect(readRegister('{ "signatures": [] }')).toEqual({ signatures: [], problems: [] })
  })

  it('reads the signatures of a register', () => {
    expect(readRegister(COMMITTED)).toEqual({ signatures: [SIGNATURE], problems: [] })
  })

  it('keeps a signature that carries more than its four members', () => {
    expect(readRegister(stringify({ signatures: [{ ...SIGNATURE, note: 'signed on paper first' }] })).problems).toEqual([])
  })

  it('says that text which is not JSON is not, with what the parser found', () => {
    expect(readRegister('{ "signatures": [').problems).toEqual([expect.stringMatching(/^it is not JSON: \S/)])
  })

  it.each([['[]'], ['null'], ['"signatures"'], ['{}'], ['{ "signatures": {} }']])('says that %s holds no list of signatures', (text) => {
    expect(readRegister(text).problems).toEqual(['it must be an object whose "signatures" is a list'])
  })

  it.each([[null], ['octocat'], [583231], [[SIGNATURE]]])('says that the entry %j is no signature', (entry) => {
    expect(problemsOf(entry)).toEqual(['signatures[0] must be an object with "account", "id", "signedAt" and "comment"'])
  })

  it.each([
    ['account', '', "the account's name"],
    ['account', 583231, "the account's name"],
    ['account', undefined, "the account's name"],
    ['id', 0, "the account's number, a whole number above zero"],
    ['id', -7, "the account's number, a whole number above zero"],
    ['id', 1.5, "the account's number, a whole number above zero"],
    ['id', '583231', "the account's number, a whole number above zero"],
    ['id', undefined, "the account's number, a whole number above zero"],
    ['signedAt', 'yesterday', 'the time of signing, written as 2026-04-08T10:54:15Z'],
    ['signedAt', '2026-04-08', 'the time of signing, written as 2026-04-08T10:54:15Z'],
    ['signedAt', 1775645655, 'the time of signing, written as 2026-04-08T10:54:15Z'],
    ['signedAt', undefined, 'the time of signing, written as 2026-04-08T10:54:15Z'],
    ['comment', '', 'the address of the comment that signs'],
    ['comment', undefined, 'the address of the comment that signs'],
  ])('says what %s must be where it is %j', (member, value, what) => {
    expect(problemsOf({ ...SIGNATURE, [member]: value })).toEqual([`signatures[0].${member} must be ${what}`])
  })

  it('names every wrong member of every wrong entry by where it stands', () => {
    expect(readRegister(stringify({ signatures: [SIGNATURE, { account: 'hubot', id: 0 }, 'mona'] })).problems).toEqual([
      "signatures[1].id must be the account's number, a whole number above zero",
      'signatures[1].signedAt must be the time of signing, written as 2026-04-08T10:54:15Z',
      'signatures[1].comment must be the address of the comment that signs',
      'signatures[2] must be an object with "account", "id", "signedAt" and "comment"',
    ])
  })

  it('holds no signature of a register with an entry that is wrong: a register that is not one is never read in part', () => {
    expect(readRegister(stringify({ signatures: [SIGNATURE, {}] })).signatures).toEqual([])
  })
})

describe('registerTextAt', () => {
  it('reads the register as the revision holds it, whatever the working tree holds', () => {
    expect(registerTextAt(git, 'main', PATH)).toBe(COMMITTED)
  })

  it('answers no register where the revision holds no such file', () => {
    expect(registerTextAt(git, 'main', 'elsewhere/signatures.json')).toBeNull()
  })

  it('throws why git could not read a revision the clone lacks, never taking it for a register nobody signed', () => {
    expect(() => registerTextAt(git, 'origin/main', PATH)).toThrow('fatal: Not a valid object name origin/main')
  })
})

describe('entryLines', () => {
  it('writes a signature as an entry of the list, its members in the order of the register', () => {
    expect(entryLines({ comment: SIGNATURE.comment, signedAt: SIGNATURE.signedAt, id: SIGNATURE.id, account: SIGNATURE.account })).toEqual([
      '    {',
      '      "account": "octocat",',
      '      "id": 583231,',
      '      "signedAt": "2026-04-08T10:54:15Z",',
      '      "comment": "https://example.test/o/r/changes/7#note-1"',
      '    }',
    ])
  })
})
