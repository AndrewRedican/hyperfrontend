import type { CiHostOptions } from '../ci-host'
import { describe, expect, it } from '@hyperfrontend/testing'
import { memoryFiles } from './__test-utils__/ci'
import { ciOptionsOf } from './ci-options'

// how: The message for the problem lines given.
function invalid(...problems: readonly string[]): string {
  return ['Invalid CI host options:', ...problems.map((problem) => `  - ${problem}`)].join('\n')
}

// how: What checking options throws, or null.
function thrown(options: unknown): string | null {
  try {
    ciOptionsOf(options as CiHostOptions)
    return null
  } catch (error) {
    return error instanceof TypeError ? error.message : 'no TypeError'
  }
}

const files = memoryFiles()

describe('ciOptionsOf', () => {
  it('answers the options it is given', () => {
    const options = {
      files,
      fetch: async () => new Response(''),
      legs: ['linux'],
      now: () => 0,
      checkRunVariable: 'JOB_CHECK_RUN_ID',
      handOffFile: 'handoff.env',
      idTokenVariables: { 'https://runs.example.com': 'RUNS_TOKEN' },
    }
    expect(ciOptionsOf(options)).toBe(options)
  })

  it('counts a member whose value is undefined as left out', () => {
    expect(thrown({ files, fetch: undefined, legs: undefined, other: undefined })).toBeNull()
  })

  it.each([
    ['no options', undefined],
    ['options that are no object', 'files'],
    ['options that are a list', [files]],
  ])('asks for files when given %s', (_case, options) => {
    expect(thrown(options)).toBe(invalid('"files" must hold the functions readText and append.'))
  })

  it.each([
    ['missing', {}],
    ['no object', { files: 'files' }],
    ['without append', { files: { readText: files.readText } }],
    ['without readText', { files: { append: files.append } }],
  ])('refuses files that are %s', (_case, options) => {
    expect(thrown(options)).toBe(invalid('"files" must hold the functions readText and append.'))
  })

  it('names a member that is no option, without its value', () => {
    expect(thrown({ files, token: 'a-secret' })).toBe(invalid('"token" is no option.'))
  })

  it('refuses a fetch that is no function', () => {
    expect(thrown({ files, fetch: 'https://api.example.com' })).toBe(invalid('"fetch" must be a function.'))
  })

  it.each([
    ['no list', 'linux'],
    ['a list holding an empty name', ['linux', '']],
    ['a list holding no text', ['linux', 1]],
  ])('refuses legs that are %s', (_case, legs) => {
    expect(thrown({ files, legs })).toBe(invalid('"legs" must be a list of names.'))
  })

  it('refuses a clock that is no function', () => {
    expect(thrown({ files, now: 0 })).toBe(invalid('"now" must be a function.'))
  })

  it.each([
    ['a name starting with a digit', '1ID'],
    ['a name with a hyphen', 'JOB-ID'],
    ['no text', 5],
  ])('refuses a check run variable that is %s', (_case, checkRunVariable) => {
    expect(thrown({ files, checkRunVariable })).toBe(invalid(`"checkRunVariable" must be a variable's name.`))
  })

  it.each([
    ['empty', ''],
    ['no text', 5],
  ])('refuses a hand-off file that is %s', (_case, handOffFile) => {
    expect(thrown({ files, handOffFile })).toBe(invalid('"handOffFile" must be a path.'))
  })

  it.each([
    ['no object', 'RUNS_TOKEN'],
    ['a list', ['RUNS_TOKEN']],
    ['a map with an empty audience', { '': 'RUNS_TOKEN' }],
    ['a map to a name that is no variable', { 'https://runs.example.com': 'RUNS-TOKEN' }],
    ['a map to no text', { 'https://runs.example.com': 1 }],
  ])('refuses ID token variables that are %s', (_case, idTokenVariables) => {
    expect(thrown({ files, idTokenVariables })).toBe(invalid(`"idTokenVariables" must map audiences to variables' names.`))
  })

  it('names every problem at once, the members that are no option first', () => {
    expect(thrown({ now: 'soon', extra: 1 })).toBe(
      invalid('"extra" is no option.', '"files" must hold the functions readText and append.', '"now" must be a function.')
    )
  })
})
