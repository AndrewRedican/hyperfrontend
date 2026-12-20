import { describe, expect, it } from '@hyperfrontend/testing'
import { SAMPLE_REPORT } from './__test-utils__/report'
import { ANALYSER_FORMAT, SIZE_BOUNDS } from './bounds'
import { checkSizeFailure, checkSizeReport } from './check'

// note: what a change sets to remove the member instead
const REMOVED = Symbol('removed')

/**
 * A copy of the sample report with one member set, or removed.
 *
 * @param path - The member, as a check names it: `files[0].loaded.min`.
 * @param value - What to set it to, or `REMOVED`.
 * @returns The changed copy.
 */
function altered(path: string, value: unknown): unknown {
  const draft = structuredClone(SAMPLE_REPORT) as unknown as Record<string, unknown>
  const steps = path.split(/[.[\]]+/).filter((step) => step !== '')
  const last = steps.pop() as string
  const parent = steps.reduce<Record<string, unknown>>((at, step) => at[step] as Record<string, unknown>, draft)
  if (value === REMOVED) delete parent[last]
  else parent[last] = value
  return draft
}

describe('checkSizeReport', () => {
  it('holds a report of every role, a binary, nested conditions and an entry without import', () => {
    expect(checkSizeReport(SAMPLE_REPORT)).toBeNull()
  })

  it('holds a report with a packed headline', () => {
    expect(checkSizeReport(altered('headline', { kind: 'packed', entry: null, bytes: 4096, smallest: null }))).toBeNull()
  })

  it('holds a minified headline that names its smallest other entry', () => {
    expect(checkSizeReport(altered('headline.smallest', { entry: './common', bytes: 271 }))).toBeNull()
  })

  it('leaves a member it does not know alone', () => {
    expect(checkSizeReport(altered('modules', []))).toBeNull()
  })

  it('refuses a document that is not an object', () => {
    expect([checkSizeReport(null), checkSizeReport([]), checkSizeReport('report')]).toEqual([
      { code: 'invalid', member: '' },
      { code: 'invalid', member: '' },
      { code: 'invalid', member: '' },
    ])
  })

  it('refuses a missing schema as invalid and another schema as unknown', () => {
    expect([checkSizeReport(altered('schema', REMOVED)), checkSizeReport(altered('schema', 2))]).toEqual([
      { code: 'invalid', member: 'schema' },
      { code: 'schema-unknown', member: 'schema' },
    ])
  })

  it("refuses a report of a format above the analyser's, and holds one of the analyser's format", () => {
    expect([
      checkSizeReport(altered('measuredWith.format', ANALYSER_FORMAT + 1)),
      checkSizeReport(altered('measuredWith.format', ANALYSER_FORMAT)),
    ]).toEqual([{ code: 'format-unknown', member: null }, null])
  })

  it('refuses a body over 8 MiB as it arrived, or by its own text', () => {
    expect([
      checkSizeReport(SAMPLE_REPORT, SIZE_BOUNDS.reportBytes + 1),
      checkSizeReport(SAMPLE_REPORT, SIZE_BOUNDS.reportBytes),
      checkSizeReport(altered('padding', 'x'.repeat(SIZE_BOUNDS.reportBytes))),
    ]).toEqual([{ code: 'too-large', member: null }, null, { code: 'too-large', member: null }])
  })

  const wrong: readonly (readonly [string, string, unknown, string])[] = [
    ['a subject that is not an object', 'subject', [], 'subject'],
    ['an empty name', 'subject.name', '', 'subject.name'],
    ['a name of 513 characters', 'subject.name', 'n'.repeat(513), 'subject.name'],
    ['a name with a control character', 'subject.name', 'a\nb', 'subject.name'],
    ['a name with a C1 control character', 'subject.name', 'a\u0085b', 'subject.name'],
    ['a version that is not text', 'subject.version', 1, 'subject.version'],
    ['an integrity of another algorithm', 'subject.integrity', `sha1-${'A'.repeat(27)}=`, 'subject.integrity'],
    ['an integrity that is not text', 'subject.integrity', null, 'subject.integrity'],
    ['a negative packed size', 'subject.packed', -1, 'subject.packed'],
    ['an unpacked size that is not whole', 'subject.unpacked', 1.5, 'subject.unpacked'],
    ['a file count past a safe integer', 'subject.files', 2 ** 53, 'subject.files'],
    ['a format of zero', 'measuredWith.format', 0, 'measuredWith.format'],
    ['a missing rollup version', 'measuredWith.rollup', REMOVED, 'measuredWith.rollup'],
    ['a terser version that is not text', 'measuredWith.terser', 5, 'measuredWith.terser'],
    ['an empty node version', 'measuredWith.node', '', 'measuredWith.node'],
    ['another gzip level', 'measuredWith.gzipLevel', 6, 'measuredWith.gzipLevel'],
    ['another brotli quality', 'measuredWith.brotliQuality', 4, 'measuredWith.brotliQuality'],
    ['a headline of another kind', 'headline.kind', 'gzip', 'headline.kind'],
    ['a minified headline with no entry', 'headline.entry', null, 'headline.entry'],
    ['a packed headline naming an entry', 'headline', { kind: 'packed', entry: '.', bytes: 1, smallest: null }, 'headline.entry'],
    ['a headline that is not an object', 'headline', 'min', 'headline'],
    ['a negative headline', 'headline.bytes', -1, 'headline.bytes'],
    ['a headline with no smallest', 'headline.smallest', REMOVED, 'headline.smallest'],
    ['a smallest that is not an object', 'headline.smallest', 271, 'headline.smallest'],
    ['a smallest with no entry', 'headline.smallest', { bytes: 271 }, 'headline.smallest.entry'],
    ['a smallest of the largest entry', 'headline.smallest', { entry: '.', bytes: 271 }, 'headline.smallest'],
    ['a smallest that holds no code', 'headline.smallest', { entry: './types', bytes: 0 }, 'headline.smallest'],
    ['a smallest larger than the largest', 'headline.smallest', { entry: './common', bytes: 901 }, 'headline.smallest'],
    [
      'a packed headline naming a smallest',
      'headline',
      { kind: 'packed', entry: null, bytes: 1, smallest: { entry: '.', bytes: 1 } },
      'headline.smallest',
    ],
    ['files that are not an array', 'files', {}, 'files'],
    ['a file that is not an object', 'files[1]', 'bin/tool', 'files[1]'],
    ['a file with no path', 'files[0].path', REMOVED, 'files[0].path'],
    ['a file of an unknown role', 'files[0].role', 'vendor', 'files[0].role'],
    ['an owner that is not text', 'files[0].owner', 1, 'files[0].owner'],
    ['a file of an unknown format', 'files[0].format', 'amd', 'files[0].format'],
    ['a minified flag that is not a boolean', 'files[0].minified', 'no', 'files[0].minified'],
    ['a digest of another shape', 'files[0].sha256', 'A'.repeat(64), 'files[0].sha256'],
    ['a digest that is not text', 'files[0].sha256', 7, 'files[0].sha256'],
    ['a negative raw size', 'files[2].raw', -5, 'files[2].raw'],
    ['a gzip size that is not whole', 'files[2].gzip', 0.5, 'files[2].gzip'],
    ['a brotli size that is not a number', 'files[2].brotli', '9', 'files[2].brotli'],
    ['loaded sizes that are not an object', 'files[2].loaded', 1200, 'files[2].loaded'],
    ['a loaded size that is missing', 'files[2].loaded.minGzip', REMOVED, 'files[2].loaded.minGzip'],
    ['entries that are not an array', 'entries', null, 'entries'],
    ['an entry with no subpath', 'entries[1].subpath', '', 'entries[1].subpath'],
    ['conditions that are not an object', 'entries[0].conditions', ['./index.mjs'], 'entries[0].conditions'],
    ['a condition with no target', 'entries[0].conditions.import', null, 'entries[0].conditions.import'],
    ['a condition named with a control character', 'entries[0].conditions.im\tport', './a.mjs', 'entries[0].conditions.im\tport'],
    ['a bundle that is not an object', 'entries[0].bundle', 900, 'entries[0].bundle'],
    ['a bundle with no files', 'entries[0].bundle.files', REMOVED, 'entries[0].bundle.files'],
    ['a bundle naming a file with an empty path', 'entries[0].bundle.files[1]', '', 'entries[0].bundle.files[1]'],
    ['a bundle with no rendered sizes', 'entries[0].bundle.rendered', REMOVED, 'entries[0].bundle.rendered'],
    ['a bundle with fewer rendered sizes than files', 'entries[0].bundle.rendered', [1400], 'entries[0].bundle.rendered'],
    ['a bundle with more rendered sizes than files', 'entries[0].bundle.rendered', [1400, 800, 1], 'entries[0].bundle.rendered'],
    ['a rendered size that is not a count', 'entries[0].bundle.rendered[1]', 1.5, 'entries[0].bundle.rendered[1]'],
    ['a bundle with no external specifiers', 'entries[0].bundle.external', REMOVED, 'entries[0].bundle.external'],
    ['external specifiers that are not an array', 'entries[0].bundle.external', 'node:path', 'entries[0].bundle.external'],
    ['an external specifier that is empty', 'entries[0].bundle.external[0]', '', 'entries[0].bundle.external[0]'],
    ['exports that are not an array', 'entries[0].exports', {}, 'entries[0].exports'],
    ['an export with no name', 'entries[0].exports[0].name', REMOVED, 'entries[0].exports[0].name'],
    ['an export with a negative size', 'entries[0].exports[0].minBrotli', -1, 'entries[0].exports[0].minBrotli'],
    ['an export with files that are not an array', 'entries[0].exports[0].files', 'index.mjs', 'entries[0].exports[0].files'],
    ['an export with no rendered size of its file', 'entries[0].exports[0].rendered', [], 'entries[0].exports[0].rendered'],
    ['an export with a rendered size that is text', 'entries[0].exports[0].rendered[0]', '650', 'entries[0].exports[0].rendered[0]'],
    ['an export with no external specifiers', 'entries[0].exports[0].external', REMOVED, 'entries[0].exports[0].external'],
    ['an export with an external specifier that is a number', 'entries[0].exports[0].external[0]', 7, 'entries[0].exports[0].external[0]'],
    ['a negative count of unfollowed specifiers', 'unfollowed', -1, 'unfollowed'],
  ]

  it.each(wrong)('refuses %s at its member', (_, path, value, member) => {
    expect(checkSizeReport(altered(path, value))).toEqual({ code: 'invalid', member })
  })

  it('holds a name of 512 characters, counted as characters rather than code units', () => {
    expect(checkSizeReport(altered('subject.name', '✓'.repeat(256) + '𝟘'.repeat(256)))).toBeNull()
  })

  it('refuses more files than the bound', () => {
    expect(checkSizeReport(altered('files', new Array(SIZE_BOUNDS.files + 1).fill(SAMPLE_REPORT.files[3])))).toEqual({
      code: 'invalid',
      member: 'files',
    })
  })

  it('refuses more entries than the bound', () => {
    expect(checkSizeReport(altered('entries', new Array(SIZE_BOUNDS.entries + 1).fill(SAMPLE_REPORT.entries[1])))).toEqual({
      code: 'invalid',
      member: 'entries',
    })
  })

  it('refuses more exports of one entry than the bound', () => {
    expect(
      checkSizeReport(altered('entries[0].exports', new Array(SIZE_BOUNDS.exports + 1).fill(SAMPLE_REPORT.entries[0]?.exports?.[0])))
    ).toEqual({
      code: 'invalid',
      member: 'entries[0].exports',
    })
  })

  it('refuses more external specifiers of one bundle than the bound', () => {
    expect(checkSizeReport(altered('entries[0].bundle.external', new Array(SIZE_BOUNDS.external + 1).fill('node:path')))).toEqual({
      code: 'invalid',
      member: 'entries[0].bundle.external',
    })
  })

  it('refuses more external specifiers of one export than the bound', () => {
    expect(checkSizeReport(altered('entries[0].exports[0].external', new Array(SIZE_BOUNDS.external + 1).fill('node:path')))).toEqual({
      code: 'invalid',
      member: 'entries[0].exports[0].external',
    })
  })

  it('holds as many external specifiers of one bundle as the bound', () => {
    expect(checkSizeReport(altered('entries[0].bundle.external', new Array(SIZE_BOUNDS.external).fill('node:path')))).toBeNull()
  })

  it('holds the bounds of files, entries and exports exactly', () => {
    const entry = { ...SAMPLE_REPORT.entries[0], exports: new Array(SIZE_BOUNDS.exports).fill(SAMPLE_REPORT.entries[0]?.exports?.[0]) }
    expect(
      checkSizeReport({
        ...SAMPLE_REPORT,
        files: new Array(SIZE_BOUNDS.files).fill(SAMPLE_REPORT.files[3]),
        entries: [entry, ...new Array(SIZE_BOUNDS.entries - 1).fill(SAMPLE_REPORT.entries[1])],
      })
    ).toBeNull()
  })
})

describe('checkSizeFailure', () => {
  it('holds a failure of each reason', () => {
    expect([
      checkSizeFailure({ schema: 1, format: 1, reason: 'bound-exceeded', detail: 'files: 20001 over 20000' }),
      checkSizeFailure({ schema: 1, format: ANALYSER_FORMAT, reason: 'analyser-error', detail: 'rollup: unexpected token' }),
    ]).toEqual([null, null])
  })

  it('refuses a failure of another schema, reason, format or detail', () => {
    expect([
      checkSizeFailure({ schema: 2, format: 1, reason: 'analyser-error', detail: 'x' }),
      checkSizeFailure({ schema: 1, format: 0, reason: 'analyser-error', detail: 'x' }),
      checkSizeFailure({ schema: 1, format: 1, reason: 'npm-late', detail: 'x' }),
      checkSizeFailure({ schema: 1, format: 1, reason: 'analyser-error', detail: 'x'.repeat(513) }),
      checkSizeFailure({ schema: 1, format: ANALYSER_FORMAT + 1, reason: 'analyser-error', detail: 'x' }),
    ]).toEqual([
      { code: 'schema-unknown', member: 'schema' },
      { code: 'invalid', member: 'format' },
      { code: 'invalid', member: 'reason' },
      { code: 'invalid', member: 'detail' },
      { code: 'format-unknown', member: null },
    ])
  })
})

describe('ANALYSER_FORMAT', () => {
  it('is the second format, whose headline spans the entries rather than the root alone', () => {
    expect(ANALYSER_FORMAT).toBe(2)
  })
})

describe('SIZE_BOUNDS', () => {
  it('holds the bounds of a report', () => {
    expect(SIZE_BOUNDS).toEqual({
      reportBytes: 8 * 1024 * 1024,
      files: 20_000,
      entries: 256,
      exports: 2_000,
      external: 1_000,
      nameCharacters: 512,
    })
  })
})
