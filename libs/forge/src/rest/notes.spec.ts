import type { ChangeRequestOptions } from '../change-requests'
import { describe, expect, it } from '@hyperfrontend/testing'
import { notePrefixOf, notePrefixProblems } from './notes'

describe('notePrefixProblems', () => {
  it('lists every problem at once, a member that is no option and a prefix of the wrong form', () => {
    expect(notePrefixProblems({ colour: 'blue', notePrefix: 'Bad Prefix' }, ['notePrefix'])).toEqual([
      '"colour" is no option.',
      '"notePrefix" must be 1 to 32 lower-case letters, digits, hyphens and colons, the first a letter or a digit.',
    ])
  })

  it('takes the members the caller allows beside the prefix', () => {
    expect(notePrefixProblems({ fetch: 'anything', notePrefix: 'tool:' }, ['notePrefix', 'fetch'])).toEqual([])
  })

  it('finds no problem in no options', () => {
    expect(notePrefixProblems(null, ['notePrefix'])).toEqual([])
  })
})

describe('notePrefixOf', () => {
  it('answers the prefix it is given', () => {
    expect(notePrefixOf({ notePrefix: 'tool:' })).toBe('tool:')
  })

  it('answers the default prefix where none is given', () => {
    expect(notePrefixOf(undefined)).toBe('forge-note:')
  })

  it('still names each character of a text given as the options', () => {
    expect(() => notePrefixOf('ab' as unknown as ChangeRequestOptions)).toThrow(
      'Invalid change request options:\n  - "0" is no option.\n  - "1" is no option.'
    )
  })

  it('still throws one error for every problem', () => {
    expect(() => notePrefixOf({ colour: 'blue', notePrefix: '-' } as ChangeRequestOptions)).toThrow(
      'Invalid change request options:\n  - "colour" is no option.\n' +
        '  - "notePrefix" must be 1 to 32 lower-case letters, digits, hyphens and colons, the first a letter or a digit.'
    )
  })
})
