import { describe, expect, it } from '@hyperfrontend/testing'
import { readPolicy } from './policy'

const SOURCES = { schedule: 'https://schedule.example/schedule.json', releases: 'https://releases.example/index.json' }

describe('readPolicy', () => {
  it('reads the lines lowest major first', () => {
    expect(
      readPolicy({
        ...SOURCES,
        lines: {
          '100': { lts: '2030-10-29', end: '2033-04-30', floor: '100.1.0' },
          '22': { lts: '2024-10-29', end: '2027-04-30', floor: '22.24.0' },
        },
      })
    ).toEqual({
      policy: {
        ...SOURCES,
        lines: [
          { major: '22', lts: '2024-10-29', end: '2027-04-30', floor: '22.24.0' },
          { major: '100', lts: '2030-10-29', end: '2033-04-30', floor: '100.1.0' },
        ],
      },
      problems: [],
    })
  })

  it.each([
    ['null', null],
    ['a list', []],
    ['a text', 'policy'],
  ])('refuses %s in place of the file', (_what, value) => {
    expect(readPolicy(value)).toEqual({ policy: null, problems: ['the file must hold an object'] })
  })

  it('names every member the file lacks', () => {
    expect(readPolicy({ schedule: '', releases: 7 })).toEqual({
      policy: null,
      problems: [
        '"schedule" must name where Node.js publishes its release schedule',
        '"releases" must name where Node.js publishes the index of its releases',
        '"lines" must hold at least one release line, keyed by its major',
      ],
    })
  })

  it('refuses a file that lists no line', () => {
    expect(readPolicy({ ...SOURCES, lines: {} }).problems).toEqual(['"lines" must hold at least one release line, keyed by its major'])
  })

  it('names what each line lacks, beside the lines that read', () => {
    expect(
      readPolicy({
        ...SOURCES,
        lines: {
          '22': { lts: '2024-10-29', end: '2027-04-30', floor: '22.24.0' },
          '24': 'krypton',
          '26': { lts: 'October', end: 20290430, floor: '24.24.0' },
        },
      })
    ).toEqual({
      policy: null,
      problems: [
        'line 24 must be an object holding "lts", "end" and "floor"',
        'line 26 needs "lts" as a day, YYYY-MM-DD',
        'line 26 needs "end" as a day, YYYY-MM-DD',
        'line 26 needs "floor" as a release of that line, 26.minor.patch',
      ],
    })
  })

  it('refuses a floor that is not a release', () => {
    expect(readPolicy({ ...SOURCES, lines: { '22': { lts: '2024-10-29', end: '2027-04-30', floor: '22' } } }).problems).toEqual([
      'line 22 needs "floor" as a release of that line, 22.minor.patch',
    ])
  })
})
