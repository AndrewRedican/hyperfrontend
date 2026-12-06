import type { AuditFileOptions, AuditFiles, AuditLog } from './contract'
import { readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { handClock } from '../service/__test-utils__/hand-clock'
import { auditConformance } from './__test-utils__/conformance-audit'
import { codeOf, fileAuditHarness, SAMPLE_ACTOR } from './__test-utils__/harness'
import { memoryAuditFiles } from './__test-utils__/memory-audit-files'
import { defaultAuditFiles, fileAuditLog } from './audit-file'
import { sha256Hex } from './rules'

const directory = useTempDir({ prefix: 'hf-audit-file-' })

auditConformance(
  { describe, it, expect },
  fileAuditHarness(() => directory.path)
)

/**
 * Names the file of a tenant under the directory of the running test.
 *
 * @param tenant - The tenant whose log it is.
 * @returns The path below the directory.
 */
const fileOf = (tenant: string): string => `t-${sha256Hex(tenant)}.jsonl`

/**
 * Builds a log on the directory of the running test that records where each read of the file of `acme` starts, and appends one record for `acme`.
 * A read at 0 is the whole file read to build the tenant's index; a read at 1 is a page fetched through an index the log kept.
 *
 * @returns The log, the start of every read of that file, and a function that reads once for each of a number of other tenants.
 */
const watchedReads = async (): Promise<{ log: AuditLog; starts: number[]; useOthers: (from: number, count: number) => Promise<void> }> => {
  const starts: number[] = []
  const files = defaultAuditFiles()
  const read: AuditFiles['read'] = (path, start, end) => {
    if (path.endsWith(fileOf('acme'))) {
      starts.push(start)
    }
    return files.read(path, start, end)
  }
  const log = fileAuditLog({ root: directory.path }, { files: { read } })
  await log.append('acme', { action: 'push', actor: null })
  return {
    log,
    starts,
    useOthers: async (from, count) => {
      for (let other = from; other < from + count; other += 1) {
        await log.read(`tenant-${other}`)
      }
      starts.length = 0
    },
  }
}

/**
 * Builds what a function of `node:fs` throws.
 *
 * @param code - Which failure the system reports, such as `ENOSPC`.
 * @returns An error that carries the code.
 */
const systemError = (code: string): Error => Object.assign(new Error(`${code}: the operation failed`), { code })

/**
 * Lists the lines of the error a factory throws for its options.
 *
 * @param build - Calls the factory.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const refusedLines = (build: () => unknown): string[] => {
  try {
    build()
  } catch (error) {
    return error instanceof TypeError ? error.message.split(/\r?\n/) : ['not a TypeError']
  }
  return []
}

describe('fileAuditLog', () => {
  it('FA-1 keeps the log of a tenant in a file named by the hash of the tenant', async () => {
    await fileAuditLog({ root: directory.path }).append('acme', { action: 'push', actor: null })
    expect(directory.exists(fileOf('acme'))).toBe(true)
  })

  it('FA-1 writes each record as one line of JSON closed by one line feed, behind a line feed of its own', async () => {
    const log = fileAuditLog({ root: directory.path }, { now: handClock().now })
    await log.append('acme', { action: 'release.put', actor: SAMPLE_ACTOR, target: 'clock@1.4.0', detail: { files: 12 } })
    await log.append('acme', { action: 'push', actor: null })
    const text = directory.read(fileOf('acme'))
    const lines = text.split(/\n/).filter((line) => line !== '')
    expect({ framed: /^\n[^\n]+\n\n[^\n]+\n$/.test(text), records: lines.map((line) => JSON.parse(line)) }).toEqual({
      framed: true,
      records: [
        {
          seq: 1,
          nonce: expect.stringMatching(/^[0-9a-f]{16}$/),
          tenant: 'acme',
          createdAt: 1700000000000,
          action: 'release.put',
          actor: { ...SAMPLE_ACTOR, credential: { ...SAMPLE_ACTOR.credential, via: null } },
          target: 'clock@1.4.0',
          detail: { files: 12 },
        },
        {
          seq: 2,
          nonce: expect.stringMatching(/^[0-9a-f]{16}$/),
          tenant: 'acme',
          createdAt: 1700000000000,
          action: 'push',
          actor: null,
          target: null,
          detail: {},
        },
      ],
    })
  })

  it('FA-1 writes the members of a line in the order of the format', async () => {
    await fileAuditLog({ root: directory.path }).append('acme', { action: 'push', actor: null })
    expect(Object.keys(JSON.parse(directory.read(fileOf('acme'))))).toEqual([
      'seq',
      'nonce',
      'tenant',
      'createdAt',
      'action',
      'actor',
      'target',
      'detail',
    ])
  })

  it('FA-2 continues the ids in a second log opened on the directory', async () => {
    await fileAuditLog({ root: directory.path }).append('acme', { action: 'push', actor: null })
    await fileAuditLog({ root: directory.path }).append('acme', { action: 'push', actor: null })
    expect((await fileAuditLog({ root: directory.path }).append('acme', { action: 'push', actor: null })).id).toBe('3')
  })

  it('FA-2 reads the same records in a second log by a cursor taken from the first', async () => {
    const first = fileAuditLog({ root: directory.path })
    for (const target of ['a', 'b', 'c', 'd']) {
      await first.append('acme', { action: 'push', actor: null, target })
    }
    const { after } = await first.read('acme', { limit: 2 })
    expect((await fileAuditLog({ root: directory.path }).read('acme', { after })).data).toEqual((await first.read('acme', { after })).data)
  })

  it('sees in one log what another appended since it last read', async () => {
    const first = fileAuditLog({ root: directory.path })
    const second = fileAuditLog({ root: directory.path })
    await first.append('acme', { action: 'push', actor: null, target: 'by-first' })
    await second.append('acme', { action: 'push', actor: null, target: 'by-second' })
    expect((await first.read('acme')).data.map((record) => `${record.id}:${record.target}`)).toEqual(['2:by-second', '1:by-first'])
  })

  it('FA-3 keeps two tenants that differ only in case in two files', async () => {
    const log = fileAuditLog({ root: directory.path })
    await log.append('Acme', { action: 'push', actor: null })
    await log.append('acme', { action: 'push', actor: null })
    expect([directory.exists(fileOf('Acme')), directory.exists(fileOf('acme')), fileOf('Acme') === fileOf('acme')]).toEqual([
      true,
      true,
      false,
    ])
  })

  it('creates the directory on the first append', async () => {
    await fileAuditLog({ root: directory.resolve('nested', 'audit') }).append('acme', { action: 'push', actor: null })
    expect(directory.exists(join('nested', 'audit', fileOf('acme')))).toBe(true)
  })

  it('asks for the directory once, on the first append', async () => {
    const files = memoryAuditFiles()
    const log = fileAuditLog({ root: directory.path }, { files })
    await log.read('acme')
    await log.append('acme', { action: 'push', actor: null })
    await log.append('acme', { action: 'push', actor: null })
    expect(files.directories).toEqual([directory.path])
  })

  it('reads an empty page from a directory that is not there', async () => {
    expect(await fileAuditLog({ root: directory.resolve('absent') }).read('acme')).toEqual({ data: [] })
  })

  it('keeps the index of a tenant while 1023 others are used', async () => {
    const { log, starts, useOthers } = await watchedReads()
    await useOthers(0, 1023)
    await log.read('acme')
    expect(starts).toEqual([1])
  })

  it('reads the file of a tenant whole again, and the same records, once 1024 others were used since', async () => {
    const { log, starts, useOthers } = await watchedReads()
    await useOthers(0, 1024)
    const page = await log.read('acme')
    expect({ starts, ids: page.data.map(({ id }) => id) }).toEqual({ starts: [0, 1], ids: ['1'] })
  })

  it('counts a tenant that is used again as the one used last', async () => {
    const { log, starts, useOthers } = await watchedReads()
    await useOthers(0, 600)
    await log.read('acme')
    await useOthers(600, 600)
    await log.read('acme')
    expect(starts).toEqual([1])
  })

  it('FA-9 rejects with store-full when an append meets ENOSPC', async () => {
    const append: AuditFiles['append'] = () => {
      throw systemError('ENOSPC')
    }
    expect(
      await codeOf(fileAuditLog({ root: directory.path }, { files: { append } }).append('acme', { action: 'push', actor: null }))
    ).toBe('store-full')
  })

  it('FA-9 rejects with store-failed when an append meets another failure', async () => {
    const append: AuditFiles['append'] = () => {
      throw systemError('EIO')
    }
    expect(
      await codeOf(fileAuditLog({ root: directory.path }, { files: { append } }).append('acme', { action: 'push', actor: null }))
    ).toBe('store-failed')
  })

  it('rejects with store-failed, and writes no second time, when the system cuts an append short', async () => {
    const files = defaultAuditFiles((descriptor, bytes) => writeSync(descriptor, bytes.subarray(0, 9)))
    const code = await codeOf(fileAuditLog({ root: directory.path }, { files }).append('acme', { action: 'push', actor: null }))
    expect({ code, written: directory.read(fileOf('acme')).length }).toEqual({ code: 'store-failed', written: 9 })
  })

  it('FA-10 asks for a flush at every append with sync: true', async () => {
    const files = memoryAuditFiles()
    const log = fileAuditLog({ root: directory.path, sync: true }, { files })
    await log.append('acme', { action: 'push', actor: null })
    await log.append('acme', { action: 'push', actor: null })
    expect(files.flushes).toEqual([true, true])
  })

  it('FA-10 asks for no flush without sync', async () => {
    const files = memoryAuditFiles()
    const log = fileAuditLog({ root: directory.path }, { files })
    await log.append('acme', { action: 'push', actor: null })
    await log.append('acme', { action: 'push', actor: null })
    expect(files.flushes).toEqual([false, false])
  })

  it('flushes a real file when asked', async () => {
    const log = fileAuditLog({ root: directory.path, sync: true })
    await log.append('acme', { action: 'push', actor: null })
    expect((await log.read('acme')).data.length).toBe(1)
  })

  it('FA-12 names a root that is not absolute and a sync that is no boolean in one TypeError', () => {
    expect(refusedLines(() => fileAuditLog({ root: 'audit', sync: 'yes' as unknown as boolean }))).toEqual([
      'Invalid fileAuditLog options:',
      '  - "root" must be an absolute path.',
      '  - "sync" must be a boolean.',
    ])
  })

  it('refuses a root that is no text', () => {
    expect(refusedLines(() => fileAuditLog({ root: 7 as unknown as string }))).toEqual([
      'Invalid fileAuditLog options:',
      '  - "root" must be an absolute path.',
    ])
  })

  it('refuses an option it does not know by its name', () => {
    expect(refusedLines(() => fileAuditLog({ root: directory.path, fsync: true } as AuditFileOptions))).toEqual([
      'Invalid fileAuditLog options:',
      '  - "fsync" is not an option.',
    ])
  })

  it('rejects an append with store-failed where a file is in the place of the root', async () => {
    const root = directory.write('occupied', 'a file')
    expect(await codeOf(fileAuditLog({ root }).append('acme', { action: 'push', actor: null }))).toBe('store-failed')
  })

  it('rejects a read with store-failed when the size of the file cannot be read', async () => {
    // note: a path that holds a NUL is refused by every file function on every platform, where a path through a file is only absent on some
    expect(await codeOf(fileAuditLog({ root: `${directory.path}\u0000` }).read('acme'))).toBe('store-failed')
  })

  it('refuses an argument before the disk is touched', async () => {
    const files = memoryAuditFiles()
    await codeOf(fileAuditLog({ root: directory.path }, { files }).append('', { action: 'push', actor: null }))
    expect(files.directories).toEqual([])
  })

  it('with no dependencies, stamps a record between two readings of Date.now', async () => {
    const before = Date.now()
    const { createdAt } = await fileAuditLog({ root: directory.path }).append('acme', { action: 'push', actor: null })
    expect(createdAt >= before && createdAt <= Date.now()).toBe(true)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(fileAuditLog({ root: directory.path }))).toBe(true)
  })
})

describe('defaultAuditFiles', () => {
  it('answers null for the size of a file that is not there', () => {
    expect(defaultAuditFiles().size(directory.resolve('absent.jsonl'))).toBeNull()
  })

  it('creates the file on the first append and adds to it afterwards', () => {
    const files = defaultAuditFiles()
    const path = directory.resolve('log.jsonl')
    files.append(path, Buffer.from('first\n'), false)
    files.append(path, Buffer.from('second\n'), true)
    expect([readFileSync(path, 'utf8'), files.size(path)]).toEqual(['first\nsecond\n', 13])
  })

  it('reads the bytes from a start up to an end', () => {
    const path = directory.write('log.jsonl', 'first\nsecond\n')
    expect(Buffer.from(defaultAuditFiles().read(path, 6, 12)).toString()).toBe('second')
  })

  it('reads fewer bytes than asked past the end of the file', () => {
    const path = directory.write('log.jsonl', 'first\n')
    expect(defaultAuditFiles().read(path, 3, 20).byteLength).toBe(3)
  })

  it('throws when the system takes fewer bytes than the line has', () => {
    const files = defaultAuditFiles((descriptor, bytes) => writeSync(descriptor, bytes.subarray(0, 3)))
    expect(() => files.append(directory.resolve('log.jsonl'), Buffer.from('a whole line\n'), false)).toThrow('The append was cut short.')
  })

  it('leaves what a cut append wrote and writes no second time', () => {
    const files = defaultAuditFiles((descriptor, bytes) => writeSync(descriptor, bytes.subarray(0, 3)))
    try {
      files.append(directory.resolve('log.jsonl'), Buffer.from('a whole line\n'), false)
    } catch {
      // note: the throw is asserted by the case above
    }
    expect(directory.read('log.jsonl')).toBe('a w')
  })

  it('throws for a size it cannot read', () => {
    expect(() => defaultAuditFiles().size(directory.resolve('log\u0000.jsonl'))).toThrow()
  })
})
