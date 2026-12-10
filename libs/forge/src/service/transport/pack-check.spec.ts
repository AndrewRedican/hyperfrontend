import type { PackRefusal } from './pack-check'
import { execFileSync } from 'node:child_process'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { commandsOf, deltaSizes, entryHeader, entryOf, FLUSH, ofsDistance, packOf, pktLine, TYPES } from '../__test-utils__/pack'
import { createPackCheck } from './pack-check'

const BOUND = 1048576
const ZERO = '0'.repeat(40)
const ONE = '1'.repeat(40)
const CREATE = `${ZERO} ${ONE} refs/heads/main`

/** What the check made of a body. */
interface Judged {
  /** The refusal, or `null`. */
  readonly refusal: PackRefusal | null
  /** Whether the end of the body passed. */
  readonly passed: boolean
  /** The bytes it let through. */
  readonly forwarded: number
}

/**
 * Feeds a body to a check in chunks of a size.
 *
 * @param body - A push's whole body.
 * @param size - The chunk size, or `random` for chunks of 1 to 4,096 bytes.
 * @param idBytes - The object id length.
 * @returns What it made of it.
 */
async function judge(body: Buffer, size: number | 'random', idBytes = 20): Promise<Judged> {
  const check = createPackCheck(BOUND, idBytes)
  let forwarded = 0
  for (let offset = 0; offset < body.length; ) {
    const length = size === 'random' ? 1 + Math.floor(Math.random() * 4096) : size
    const chunk = body.subarray(offset, offset + length)
    offset += chunk.length
    if (!(await check.write(chunk))) return { refusal: check.refusal(), passed: false, forwarded }
    forwarded += chunk.length
  }
  const passed = check.end()
  return { refusal: check.refusal(), passed, forwarded }
}

const SIZES = [1048576, 1, 'random'] as const

describe('the pack check on hostile packs', () => {
  it.each(SIZES)('refuses a blob declared at 1 GiB at its header, in chunks of %s', async (size) => {
    const body = Buffer.concat([
      commandsOf([CREATE], ['report-status']),
      packOf([Buffer.concat([entryHeader(TYPES.blob, 1073741824), Buffer.alloc(64)])]),
    ])
    expect((await judge(body, size)).refusal).toEqual({ reason: 'object-too-large', index: 0, size: 1073741824, part: 'object' })
  })

  it.each(SIZES)('refuses a delta declaring a result of 100 MiB at its header, in chunks of %s', async (size) => {
    const base = entryOf(TYPES.blob, Buffer.alloc(1000, 1))
    const delta = entryOf(TYPES.ofsDelta, Buffer.concat([deltaSizes(1000, 104857600), Buffer.alloc(1600, 2)]), ofsDistance(base.length))
    const judged = await judge(Buffer.concat([commandsOf([CREATE], ['report-status']), packOf([base, delta])]), size)
    expect(judged.refusal).toEqual({ reason: 'object-too-large', index: 1, size: 104857600, part: 'delta-result' })
  })

  it('refuses a delta declaring a base over the bound', async () => {
    const delta = entryOf(TYPES.refDelta, Buffer.concat([deltaSizes(2097152, 10), Buffer.alloc(10)]), Buffer.alloc(20, 7))
    expect((await judge(Buffer.concat([commandsOf([CREATE], ['report-status']), packOf([delta])]), 7)).refusal).toEqual({
      reason: 'object-too-large',
      index: 0,
      size: 2097152,
      part: 'delta-base',
    })
  })

  it('passes an object of exactly the bound and refuses one a byte over', async () => {
    const exact = await judge(Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.blob, Buffer.alloc(BOUND))])]), 65536)
    const over = await judge(Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.blob, Buffer.alloc(BOUND + 1))])]), 65536)
    expect([exact.passed, over.refusal]).toEqual([true, { reason: 'object-too-large', index: 0, size: BOUND + 1, part: 'object' }])
  })

  it('forwards nothing after the refused header', async () => {
    const commands = commandsOf([CREATE], ['report-status'])
    const body = Buffer.concat([
      commands,
      packOf([entryOf(TYPES.blob, Buffer.alloc(10)), Buffer.concat([entryHeader(TYPES.blob, 1073741824), Buffer.alloc(10)])]),
    ])
    expect((await judge(body, 1)).forwarded).toBeLessThan(body.length - 30)
  })
})

describe('the pack check on malformed bodies', () => {
  const pack = packOf([entryOf(TYPES.blob, Buffer.from('hello'))])

  it.each([
    ['a length of letters', Buffer.from('zzzz')],
    ['a length below 5', Buffer.from('0003')],
    ['a shallow line after a command', Buffer.concat([pktLine(`${CREATE}\0report-status\n`), pktLine(`shallow ${ONE}\n`), FLUSH])],
    ['a first command without its NUL', Buffer.concat([pktLine(`${CREATE}\n`), FLUSH])],
    ['a second command with a NUL', Buffer.concat([pktLine(`${CREATE}\0\n`), pktLine(`${CREATE}\0\n`), FLUSH])],
    ['a push-cert line', Buffer.concat([pktLine('push-cert\0report-status\n'), FLUSH])],
    ['a command with a short id', Buffer.concat([pktLine(`${ZERO} abc refs/heads/main\0\n`), FLUSH])],
    ['a command without a ref', Buffer.concat([pktLine(`${ZERO} ${ONE}\0\n`), FLUSH])],
    ['a command with a word too many', Buffer.concat([pktLine(`${ZERO} ${ONE} refs/heads/main extra\0\n`), FLUSH])],
    ['a shallow line with a short id', Buffer.concat([pktLine('shallow abc\n'), pktLine(`${CREATE}\0\n`), FLUSH])],
    ['shallow lines and no command', Buffer.concat([pktLine(`shallow ${ONE}\n`), FLUSH])],
    ['a byte after a lone flush', Buffer.from('0000x')],
    ['another signature', Buffer.concat([commandsOf([CREATE], []), Buffer.from('PAKC'), pack.subarray(4)])],
    ['version 4', Buffer.concat([commandsOf([CREATE], []), pack.subarray(0, 4), Buffer.from([0, 0, 0, 4]), pack.subarray(8)])],
    ['an entry of type 5', Buffer.concat([commandsOf([CREATE], []), packOf([Buffer.concat([entryHeader(5, 3), Buffer.alloc(3)])])])],
    ['an entry of type 0', Buffer.concat([commandsOf([CREATE], []), packOf([Buffer.concat([entryHeader(0, 3), Buffer.alloc(3)])])])],
    [
      'a size varint of eleven bytes',
      Buffer.concat([commandsOf([CREATE], []), packOf([Buffer.from([0xb0, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x00])])]),
    ],
    [
      'a delta whose base is before the pack',
      Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.ofsDelta, deltaSizes(1, 1), ofsDistance(100))])]),
    ],
    [
      'a delta at a distance of nothing',
      Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.ofsDelta, deltaSizes(1, 1), Buffer.from([0]))])]),
    ],
    [
      'a distance varint of eleven bytes',
      Buffer.concat([
        commandsOf([CREATE], []),
        packOf([Buffer.concat([entryHeader(TYPES.ofsDelta, 2), Buffer.alloc(10, 0x80), Buffer.from([1])])]),
      ]),
    ],
    [
      'data that is no zlib stream',
      Buffer.concat([commandsOf([CREATE], []), packOf([Buffer.concat([entryHeader(TYPES.blob, 5), Buffer.from('not zlib at all')])])]),
    ],
    [
      'data longer than declared',
      Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.blob, Buffer.alloc(100), Buffer.alloc(0), 10)])]),
    ],
    [
      'data shorter than declared',
      Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.blob, Buffer.alloc(10), Buffer.alloc(0), 100)])]),
    ],
    [
      'a delta whose output ends before its sizes',
      Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.refDelta, Buffer.from([0x80]), Buffer.alloc(20))])]),
    ],
    [
      'a delta whose size varint runs past ten bytes',
      Buffer.concat([commandsOf([CREATE], []), packOf([entryOf(TYPES.refDelta, Buffer.alloc(30, 0x80), Buffer.alloc(20))])]),
    ],
    ['a byte after the trailer', Buffer.concat([commandsOf([CREATE], []), pack, Buffer.from('x')])],
    ['a body that ends inside the commands', pktLine(`${CREATE}\0\n`)],
    ['a body that ends inside the pack', Buffer.concat([commandsOf([CREATE], []), pack.subarray(0, pack.length - 5)])],
    ['a body that ends inside the push options', Buffer.concat([pktLine(`${CREATE}\0push-options\n`), FLUSH, pktLine('ci.skip\n')])],
    ['an empty body', Buffer.alloc(0)],
  ])('refuses %s as malformed', async (_name, body) => {
    const judged = await judge(body, 1)
    expect({ refusal: judged.refusal, passed: judged.passed }).toEqual({ refusal: { reason: 'pack-malformed' }, passed: false })
  })

  it('refuses a size varint of eleven bytes that arrives whole', async () => {
    const body = Buffer.concat([
      commandsOf([CREATE], []),
      packOf([Buffer.from([0xb0, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x00])]),
    ])
    expect((await judge(body, 65536)).refusal).toEqual({ reason: 'pack-malformed' })
  })

  it('takes an empty chunk at an entry', async () => {
    const check = createPackCheck(BOUND, 20)
    const pack = packOf([entryOf(TYPES.blob, Buffer.from('hello'))])
    await check.write(Buffer.concat([commandsOf([CREATE], []), pack.subarray(0, 12)]))
    const empty = await check.write(Buffer.alloc(0))
    await check.write(pack.subarray(12))
    expect([empty, check.end()]).toEqual([true, true])
  })

  it('refuses no more once refused', async () => {
    const check = createPackCheck(BOUND, 20)
    await check.write(Buffer.from('zzzz'))
    expect([await check.write(Buffer.from('0000')), check.end()]).toEqual([false, false])
  })
})

describe('the pack check on what Git sends', () => {
  const temp = useTempDir()

  /**
   * Runs Git in the spec's repository.
   *
   * @param args - Its arguments.
   * @param input - Its input.
   * @returns Its output.
   */
  const git = (args: readonly string[], input?: string): Buffer =>
    execFileSync('git', ['-C', temp.path, ...args], {
      input,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'a',
        GIT_AUTHOR_EMAIL: 'a@x',
        GIT_COMMITTER_NAME: 'a',
        GIT_COMMITTER_EMAIL: 'a@x',
        GIT_CONFIG_NOSYSTEM: '1',
      },
      maxBuffer: 268435456,
      // why: no test's time limit can end a call that blocks the thread
      timeout: 20000,
    })

  /**
   * Writes three commits that change one file a little each time, so the pack holds deltas.
   *
   * @param format - The object format.
   */
  const history = (format: 'sha1' | 'sha256'): void => {
    git(['init', '--quiet', `--object-format=${format}`])
    for (let round = 0; round < 3; round++) {
      temp.write('file.txt', `${'line of text\n'.repeat(2000)}round ${round}\n`)
      git(['add', '.'])
      git(['commit', '--quiet', '-m', `round ${round}`])
    }
  }

  it.each([
    ['with OFS_DELTA', ['--delta-base-offset'], 'HEAD\n'],
    ['with REF_DELTA', [], 'HEAD\n'],
    ['thin', ['--thin'], 'HEAD\n^HEAD~1\n'],
  ])('passes a pack %s', async (_name, flags, revisions) => {
    history('sha1')
    const pack = git(['pack-objects', '--stdout', '--revs', ...flags], revisions)
    const head = git(['rev-parse', 'HEAD']).toString().trim()
    expect(
      (await judge(Buffer.concat([commandsOf([`${ZERO} ${head} refs/heads/main`], ['report-status-v2', 'side-band-64k']), pack]), 'random'))
        .passed
    ).toBe(true)
  })

  it('passes a pack of a SHA-256 repository', async () => {
    history('sha256')
    const pack = git(['pack-objects', '--stdout', '--revs'], 'HEAD\n')
    const head = git(['rev-parse', 'HEAD']).toString().trim()
    expect((await judge(Buffer.concat([commandsOf([`${'0'.repeat(64)} ${head} refs/heads/main`], []), pack]), 999, 32)).passed).toBe(true)
  })

  it('passes an empty pack and a body of commands alone', async () => {
    const empty = await judge(Buffer.concat([commandsOf([CREATE], []), packOf([])]), 3)
    const deletions = await judge(commandsOf([`${ONE} ${ZERO} refs/heads/old`], ['report-status']), 3)
    expect([empty.passed, deletions.passed]).toEqual([true, true])
  })

  it('passes shallow lines ahead of the commands and keeps the first capabilities', async () => {
    const check = createPackCheck(BOUND, 20)
    await check.write(
      Buffer.concat([commandsOf([CREATE, `${ONE} ${ZERO} refs/heads/old`], ['report-status-v2', 'side-band-64k'], [ONE]), packOf([])])
    )
    expect({ passed: check.end(), commands: check.commands(), capabilities: check.capabilities(), probe: check.probe() }).toEqual({
      passed: true,
      commands: [{ ref: 'refs/heads/main' }, { ref: 'refs/heads/old' }],
      capabilities: ['report-status-v2', 'side-band-64k'],
      probe: false,
    })
  })

  it('skips the push options', async () => {
    expect((await judge(Buffer.concat([commandsOf([CREATE], ['push-options'], [], ['ci.skip', 'x=y']), packOf([])]), 1)).passed).toBe(true)
  })

  it("passes a lone flush as Git's probe", async () => {
    const check = createPackCheck(BOUND, 20)
    await check.write(FLUSH)
    expect([check.end(), check.probe()]).toEqual([true, true])
  })
})
