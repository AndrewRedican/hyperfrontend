import type { SizeReport } from '@hyperfrontend/badges/size-report'
import type { SettleDeps, StatisticsReply } from './settle'
import { createHash } from 'node:crypto'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { settleMainSize, settlePullSize, sizeComparison, sizeLineOf } from './settle'
import { failureLine } from './task'

/**
 * A report of the package with one entry.
 *
 * @param version - The version measured
 * @param min - The root bundle's minified bytes, the headline as the only entry
 * @param format - The analyser's format
 * @returns A report of `@acme/a` with a root entry and a CommonJS one
 */
function reportOf(version: string, min: number, format = ANALYSER_FORMAT): SizeReport {
  return {
    schema: 1,
    subject: { name: '@acme/a', version, integrity: 'sha512-x', packed: 2000, unpacked: 9000, files: 4 },
    measuredWith: { format, rollup: '4', terser: '5', node: 'v24.0.0', gzipLevel: 9, brotliQuality: 11 },
    headline: { kind: 'min', entry: '.', bytes: min, smallest: null },
    files: [],
    entries: [
      {
        subpath: '.',
        conditions: { import: './index.mjs' },
        bundle: { min, minGzip: 500, minBrotli: 400, files: ['index.mjs'], rendered: [min * 2], external: [] },
        exports: [],
      },
      { subpath: './cjs', conditions: { require: './index.cjs' }, bundle: null, exports: null },
    ],
    unfollowed: 0,
  }
}

/** The report the task of the cases wrote, as bytes. */
const REPORT = Buffer.from(stringify(reportOf('1.0.0', 1500)))

/** The last line of a task that wrote it. */
const REPORT_LINE = `size-report ${createHash('sha256').update(REPORT).digest('hex')}`

/** What the cases record of a settlement's writes and waits. */
interface Recorded {
  /** The paths written, in order. */
  readonly puts: string[]
  /** The bodies written, in order. */
  readonly bodies: string[]
  /** The waits, in order. */
  readonly waits: number[]
}

/**
 * Stand-ins for the process: the report, statistics answering each write in turn, and the clock.
 *
 * @param replies - What each write is answered, in turn; the last stands for every later one
 * @param report - The report the task wrote, or null
 * @param gets - What each read is answered, by path
 * @returns The stand-ins and what they record
 */
function standIns(
  replies: readonly (StatisticsReply | null)[],
  report: Buffer | null = REPORT,
  gets: Readonly<Record<string, StatisticsReply>> = {}
): { deps: SettleDeps; recorded: Recorded } {
  const recorded: Recorded = { puts: [], bodies: [], waits: [] }
  const deps: SettleDeps = {
    readReport: () => report,
    put: async (path, body) => {
      recorded.puts.push(path)
      recorded.bodies.push(body.toString('utf8'))
      const index = recorded.puts.length - 1
      return (index < replies.length ? replies[index] : replies[replies.length - 1]) ?? null
    },
    get: async (path) => gets[path] ?? null,
    sleep: async (ms) => {
      recorded.waits.push(ms)
    },
  }
  return { deps, recorded }
}

/**
 * Settles a main run's task of the package.
 *
 * @param log - What the task printed
 * @param deps - The stand-ins
 * @param exitCode - How its process ended
 * @returns The settlement
 */
function settled(log: string, deps: SettleDeps, exitCode: number | null = 0): ReturnType<typeof settleMainSize> {
  return settleMainSize({ name: '@acme/a', version: '1.0.0', exitCode, log }, deps)
}

describe('sizeLineOf', () => {
  it.each([
    [`measuring\n${REPORT_LINE}\n`, { kind: 'report', digest: REPORT_LINE.slice(12) }],
    ['size-held', { kind: 'held' }],
    [failureLine('analyser-error', 'rollup threw'), { kind: 'failure', reason: 'analyser-error', detail: 'rollup threw' }],
    ['size-failure unknown eA==', { kind: 'none', line: 'size-failure unknown eA==' }],
    ['size-report nothex', { kind: 'none', line: 'size-report nothex' }],
    ['size-held now', { kind: 'none', line: 'size-held now' }],
    ['size-failure transient eA== more', { kind: 'none', line: 'size-failure transient eA== more' }],
    ['', { kind: 'none', line: '' }],
  ])('reads the last line of %j', (log, line) => {
    expect(sizeLineOf(log)).toEqual(line)
  })
})

describe('settleMainSize', () => {
  it('uploads the report whose digest the task answered', async () => {
    const { deps, recorded } = standIns([{ status: 201, text: '' }])
    expect({ settlement: await settled(REPORT_LINE, deps), puts: recorded.puts }).toEqual({
      settlement: { notices: ['@acme/a@1.0.0: the size report: stored'], warnings: [], summary: [] },
      puts: ['/v1/sizes/@acme/a/1.0.0'],
    })
  })

  it('sends again after 1, 2 and 3 seconds, then every 10, while statistics does not answer or fails on its side', async () => {
    const { deps, recorded } = standIns([null, { status: 503, text: '' }, { status: 429, text: '' }, { status: 200, text: '' }])
    expect({ notices: (await settled(REPORT_LINE, deps)).notices, waits: recorded.waits }).toEqual({
      notices: ['@acme/a@1.0.0: the size report: stored'],
      waits: [1000, 2000, 3000],
    })
  })

  it('gives up after two minutes of tens with a warning and nothing recorded', async () => {
    const { deps, recorded } = standIns([null])
    expect({ warnings: (await settled(REPORT_LINE, deps)).warnings, tries: recorded.puts.length }).toEqual({
      warnings: ['@acme/a@1.0.0: the size report: statistics did not answer; the next main run measures it again'],
      tries: 16,
    })
  })

  it('reads a conflict as another run having measured it', async () => {
    const { deps } = standIns([{ status: 409, text: '{"code":"report-differs"}\n' }])
    expect((await settled(REPORT_LINE, deps)).notices).toEqual([
      '@acme/a@1.0.0: the size report: another run measured it ({"code":"report-differs"})',
    ])
  })

  it('warns of a refusal, naming what statistics said', async () => {
    const { deps } = standIns([{ status: 422, text: '{"code":"format-unknown"}' }])
    expect((await settled(REPORT_LINE, deps)).warnings).toEqual([
      '@acme/a@1.0.0: the size report: statistics answered 422 {"code":"format-unknown"}',
    ])
  })

  it('uploads nothing whose digest differs from the answer, or where no report was written', async () => {
    const changed = standIns([{ status: 201, text: '' }], Buffer.from('{}'))
    const missing = standIns([{ status: 201, text: '' }], null)
    const warnings = [(await settled(REPORT_LINE, changed.deps)).warnings, (await settled(REPORT_LINE, missing.deps)).warnings]
    expect({ warnings, puts: [...changed.recorded.puts, ...missing.recorded.puts] }).toEqual({
      warnings: [
        ['@acme/a@1.0.0: the report is not the one the size task answered; nothing uploaded'],
        ['@acme/a@1.0.0: the report is not the one the size task answered; nothing uploaded'],
      ],
      puts: [],
    })
  })

  it('records a failure the analyser would meet again, with a warning', async () => {
    const { deps, recorded } = standIns([{ status: 201, text: '' }])
    const settlement = await settled(failureLine('bound-exceeded', 'too-large'), deps)
    expect({ settlement, puts: recorded.puts, body: parse(recorded.bodies[0] as string) }).toEqual({
      settlement: {
        notices: ['@acme/a@1.0.0: the bound-exceeded failure: stored'],
        warnings: ['@acme/a@1.0.0: bound-exceeded: too-large'],
        summary: [],
      },
      puts: ['/v1/sizes/@acme/a/1.0.0/failure'],
      body: { schema: 1, format: ANALYSER_FORMAT, reason: 'bound-exceeded', detail: 'too-large' },
    })
  })

  it('records nothing of a failure that may pass, of a held version, of no answer or of a process that failed', async () => {
    const { deps, recorded } = standIns([{ status: 201, text: '' }])
    const settlements = [
      await settled(failureLine('transient', 'npm does not know it'), deps),
      await settled('size-held', deps),
      await settled('killed', deps),
      await settled(REPORT_LINE, deps, null),
    ]
    expect({ settlements, puts: recorded.puts }).toEqual({
      settlements: [
        {
          notices: [],
          warnings: ['@acme/a@1.0.0: npm does not know it; nothing recorded, the next main run measures it again'],
          summary: [],
        },
        { notices: ['@acme/a@1.0.0: already measured'], warnings: [], summary: [] },
        { notices: [], warnings: ['@acme/a@1.0.0: the size task gave no answer (killed); nothing recorded'], summary: [] },
        { notices: [], warnings: ['@acme/a@1.0.0: the size task ended with a signal; nothing recorded'], summary: [] },
      ],
      puts: [],
    })
  })

  it('names the exit code of a task that failed', async () => {
    const { deps } = standIns([])
    expect((await settled(REPORT_LINE, deps, 1)).warnings).toEqual(['@acme/a@1.0.0: the size task ended with 1; nothing recorded'])
  })
})

describe('sizeComparison', () => {
  it('compares the headline, the packed size and each bundle with the verified report', () => {
    expect(sizeComparison(reportOf('1.1.0', 1500), reportOf('1.0.0', 2000))).toEqual([
      '#### @acme/a',
      '',
      '| | this change | 1.0.0, verified | difference |',
      '| --- | ---: | ---: | ---: |',
      '| largest entry minified | 1.50 kB | 2.00 kB | -500 B |',
      '| packed | 2.00 kB | 2.00 kB | +0 B |',
      '| `.` minified | 1.50 kB | 2.00 kB | -500 B |',
      '| `.` min+gzip | 500 B | 500 B | +0 B |',
      '',
    ])
  })

  it("marks a difference of the analyser's format", () => {
    expect(sizeComparison(reportOf('1.1.0', 1500), reportOf('1.0.0', 1500, ANALYSER_FORMAT + 1)).slice(2, 4)).toEqual([
      `The analyser's format differs: ${ANALYSER_FORMAT + 1} there, ${ANALYSER_FORMAT} here.`,
      '',
    ])
  })

  it('shows the change alone where statistics holds no verified report, and a packed headline as such', () => {
    const packed: SizeReport = { ...reportOf('1.1.0', 1500), headline: { kind: 'packed', entry: null, bytes: 2000, smallest: null } }
    expect(sizeComparison(packed, null).slice(2, 5)).toEqual([
      '| | this change | no verified report | difference |',
      '| --- | ---: | ---: | ---: |',
      '| packed size | 2.00 kB | n/a | n/a |',
    ])
  })

  it('shows an entry the verified report lacks against nothing', () => {
    const before: SizeReport = { ...reportOf('1.0.0', 1500), entries: [] }
    expect(sizeComparison(reportOf('1.1.0', 1500), before)[6]).toBe('| `.` minified | 1.50 kB | n/a | n/a |')
  })
})

describe('settlePullSize', () => {
  it('compares the packed build with the newest verified report', async () => {
    const before = reportOf('0.9.0', 2000)
    const { deps } = standIns([], REPORT, {
      '/v1/sizes/@acme/a': {
        status: 200,
        text: stringify({
          schema: 1,
          versions: [
            { version: '1.0.0', state: 'unverified' },
            { version: '0.9.0', state: 'verified' },
          ],
        }),
      },
      '/v1/sizes/@acme/a/0.9.0': { status: 200, text: stringify(before) },
    })
    expect((await settlePullSize({ name: '@acme/a', version: '1.0.0', exitCode: 0, log: REPORT_LINE }, deps)).summary).toEqual(
      sizeComparison(reportOf('1.0.0', 1500), before)
    )
  })

  it.each([
    ['statistics does not answer', {}],
    ['statistics holds no verified report', { '/v1/sizes/@acme/a': { status: 200, text: stringify({ schema: 1, versions: [] }) } }],
    ['statistics answers no list', { '/v1/sizes/@acme/a': { status: 200, text: stringify({ schema: 1 }) } }],
    [
      'the verified report cannot be read',
      { '/v1/sizes/@acme/a': { status: 200, text: stringify({ schema: 1, versions: [{ version: '0.9.0', state: 'verified' }] }) } },
    ],
  ])('shows the build alone where %s', async (_case, gets) => {
    const { deps } = standIns([], REPORT, gets)
    expect((await settlePullSize({ name: '@acme/a', version: '1.0.0', exitCode: 0, log: REPORT_LINE }, deps)).summary).toEqual(
      sizeComparison(reportOf('1.0.0', 1500), null)
    )
  })

  it.each([
    ['a task that failed', 1, REPORT_LINE, REPORT],
    ['a task that wrote no report line', 0, failureLine('analyser-error', 'x'), REPORT],
    ['a task whose report is missing', 0, REPORT_LINE, null],
    ['a task whose report differs', 0, REPORT_LINE, Buffer.from('{}')],
  ])('warns of %s', async (_case, exitCode, log, report) => {
    const { deps } = standIns([], report)
    expect(await settlePullSize({ name: '@acme/a', version: '1.0.0', exitCode, log }, deps)).toEqual({
      notices: [],
      warnings: ['@acme/a: the size of the packed build was not measured'],
      summary: [],
    })
  })
})
