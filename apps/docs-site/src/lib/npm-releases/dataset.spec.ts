import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  commitReleases,
  mergeReleases,
  parseReleases,
  readReleases,
  RELEASES_FILE,
  serializeReleases,
  validateReleasesAnswer,
} from './dataset'

const first = { package: '@x/y', version: '1.0.0', publishedAt: '2026-06-28T10:00:00.000Z' }
const second = { package: '@x/y', version: '1.0.1', publishedAt: '2026-07-02T08:30:00.000Z' }
const other = { package: '@x/a', version: '0.1.0', publishedAt: '2026-08-01T00:00:00Z' }

describe('serializeReleases', () => {
  it('writes one record a line', () => {
    expect(serializeReleases([first])).toBe('{"package":"@x/y","version":"1.0.0","publishedAt":"2026-06-28T10:00:00.000Z"}\n')
  })

  it('sorts by package and then by time', () => {
    expect(parseReleases(serializeReleases([second, first, other]), 'f').map((record) => record.version)).toEqual([
      '0.1.0',
      '1.0.0',
      '1.0.1',
    ])
  })

  it('orders two versions published at the same moment by version', () => {
    const twin = { ...first, version: '0.9.9' }
    expect(parseReleases(serializeReleases([first, twin]), 'f').map((record) => record.version)).toEqual(['0.9.9', '1.0.0'])
  })
})

describe('parseReleases', () => {
  it('round-trips what it serializes', () => {
    expect(parseReleases(serializeReleases([first, second]), 'f')).toEqual([first, second])
  })

  it('refuses a line that is not JSON', () => {
    expect(() => parseReleases('nope\n', 'releases.ndjson')).toThrow('releases.ndjson:1 is not JSON')
  })

  it('refuses a line that is not a record', () => {
    expect(() => parseReleases('[]\n', 'f')).toThrow('f:1 is not a record')
  })

  it('refuses a record that names no package', () => {
    expect(() => parseReleases('{"version":"1.0.0","publishedAt":"2026-06-28T10:00:00.000Z"}\n', 'f')).toThrow('names no package')
  })

  it('refuses a record that names no version', () => {
    expect(() => parseReleases('{"package":"@x/y","publishedAt":"2026-06-28T10:00:00.000Z"}\n', 'f')).toThrow('names no version')
  })

  it('refuses a time that is not an ISO timestamp', () => {
    expect(() => parseReleases('{"package":"@x/y","version":"1.0.0","publishedAt":"2026-06-28"}\n', 'f')).toThrow(
      'malformed publication time'
    )
  })

  it('refuses a timestamp of a moment that does not exist', () => {
    expect(() => parseReleases('{"package":"@x/y","version":"1.0.0","publishedAt":"2026-13-45T10:00:00.000Z"}\n', 'f')).toThrow(
      'malformed publication time'
    )
  })

  it('refuses a version listed twice, naming both lines', () => {
    expect(() => parseReleases(serializeReleases([first]) + serializeReleases([first]), 'f')).toThrow(
      'f:2 repeats @x/y@1.0.0, already on line 1'
    )
  })

  it('tolerates a blank line', () => {
    expect(parseReleases(`\n${serializeReleases([first])}`, 'f')).toEqual([first])
  })
})

describe('mergeReleases', () => {
  it('adds the versions published since', () => {
    expect(mergeReleases([first], [first, second])).toEqual([first, second])
  })

  it('keeps a stored version the answer no longer lists', () => {
    expect(mergeReleases([first, second], [second])).toEqual([first, second])
  })

  it('takes the answered time of a version both hold', () => {
    const corrected = { ...first, publishedAt: '2026-06-28T10:00:01.000Z' }
    expect(mergeReleases([first], [corrected])).toEqual([corrected])
  })
})

describe('the committed file', () => {
  let dir = ''

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'npm-releases-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('reads as empty before it exists', () => {
    expect(readReleases(dir)).toEqual([])
  })

  it('reads back what was committed', () => {
    commitReleases(dir, [second, first])
    expect(readReleases(dir)).toEqual([first, second])
  })

  it('reports a write that changed the file', () => {
    expect(commitReleases(dir, [first])).toBe(true)
  })

  it('writes nothing when the file already holds the records', () => {
    commitReleases(dir, [first])
    expect(commitReleases(dir, [first])).toBe(false)
  })

  it('refuses a file that is corrupt', () => {
    writeFileSync(join(dir, RELEASES_FILE), 'nope\n')
    expect(() => readReleases(dir)).toThrow('is not JSON')
  })

  it('leaves no staging file behind', () => {
    commitReleases(dir, [first])
    expect(() => readFileSync(join(dir, `${RELEASES_FILE}.tmp`))).toThrow()
  })
})

describe('validateReleasesAnswer', () => {
  const answer = { schema: 1, packages: [{ package: '@x/y', versions: [{ version: '1.0.0', publishedAt: first.publishedAt }] }] }

  it('flattens an answer into records', () => {
    expect(validateReleasesAnswer(answer)).toEqual([first])
  })

  it('refuses an answer that is not an object', () => {
    expect(() => validateReleasesAnswer([])).toThrow('is not an object')
  })

  it('refuses an answer of another schema', () => {
    expect(() => validateReleasesAnswer({ ...answer, schema: 2 })).toThrow('is schema 2, this site reads 1')
  })

  it('refuses an answer with no list of packages', () => {
    expect(() => validateReleasesAnswer({ schema: 1 })).toThrow('carries no list of packages')
  })

  it('refuses a package that is not an object', () => {
    expect(() => validateReleasesAnswer({ schema: 1, packages: ['x'] })).toThrow('carries a package that is not an object')
  })

  it('refuses a package with no name', () => {
    expect(() => validateReleasesAnswer({ schema: 1, packages: [{ versions: [] }] })).toThrow('carries a package with no name')
  })

  it('refuses a package with no list of versions', () => {
    expect(() => validateReleasesAnswer({ schema: 1, packages: [{ package: '@x/y' }] })).toThrow('carries no list of versions for @x/y')
  })

  it('refuses a version that is not an object', () => {
    expect(() => validateReleasesAnswer({ schema: 1, packages: [{ package: '@x/y', versions: [1] }] })).toThrow(
      'carries a version of @x/y that is not an object'
    )
  })

  it('refuses a version with no name', () => {
    expect(() =>
      validateReleasesAnswer({ schema: 1, packages: [{ package: '@x/y', versions: [{ publishedAt: first.publishedAt }] }] })
    ).toThrow('with no name')
  })

  it('refuses a malformed publication time', () => {
    expect(() =>
      validateReleasesAnswer({ schema: 1, packages: [{ package: '@x/y', versions: [{ version: '1.0.0', publishedAt: 'yesterday' }] }] })
    ).toThrow('malformed publication time for @x/y@1.0.0')
  })

  it('refuses a version carried twice', () => {
    const twice = { schema: 1, packages: [{ package: '@x/y', versions: [answer.packages[0].versions[0], answer.packages[0].versions[0]] }] }
    expect(() => validateReleasesAnswer(twice)).toThrow('carries @x/y@1.0.0 twice')
  })
})
