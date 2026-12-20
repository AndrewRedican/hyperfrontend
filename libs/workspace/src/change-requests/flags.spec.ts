import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { readPushFlags } from './flags'

describe('readPushFlags', () => {
  const dir = useTempDir({ tree: { 'PR.md': '## What\n\nA page.\n' } })

  it('leaves opening to the settings, and title and body to the commits, when no flag of its own is given', () => {
    expect(readPushFlags(['-u', 'origin', 'feature'])).toEqual({
      open: null,
      base: null,
      title: null,
      body: null,
      rest: ['-u', 'origin', 'feature'],
    })
  })

  it('reads its own flags out of the arguments, wherever they stand, and reads the body file', () => {
    expect(
      readPushFlags([
        '--change-request',
        '-u',
        '--base=release',
        'origin',
        '--title=Add a page: the runs',
        'feature',
        `--body-file=${dir.resolve('PR.md')}`,
      ])
    ).toEqual({
      open: true,
      base: 'release',
      title: 'Add a page: the runs',
      body: '## What\n\nA page.\n',
      rest: ['-u', 'origin', 'feature'],
    })
  })

  it('opens nothing under --no-change-request', () => {
    expect(readPushFlags(['--no-change-request', 'origin'])).toEqual(expect.objectContaining({ open: false, rest: ['origin'] }))
  })

  it('opens under --change-request', () => {
    expect(readPushFlags(['--change-request', 'origin'])).toEqual(expect.objectContaining({ open: true, rest: ['origin'] }))
  })

  it.each([[['--change-request', '--no-change-request']], [['--no-change-request', '--change-request']]])('refuses %j together', (argv) => {
    expect(() => readPushFlags(argv)).toThrow('--change-request and --no-change-request cannot both be given')
  })

  it('leaves a flag of git push that only starts like its own', () => {
    expect(readPushFlags(['--baseline', '--titles']).rest).toEqual(['--baseline', '--titles'])
  })

  it.each([['--base'], ['--title'], ['--body-file']])('refuses %s written without its =', (flag) => {
    expect(() => readPushFlags([flag, 'value'])).toThrow(`${flag} takes its value after =, as ${flag}=<value>`)
  })

  it('refuses a body file that cannot be read', () => {
    expect(() => readPushFlags([`--body-file=${dir.resolve('missing.md')}`])).toThrow('--body-file names a file that cannot be read')
  })
})
