import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { MARKS } from './marks'

describe('MARKS', () => {
  it('holds the three outlines as recorded from Simple Icons', () => {
    expect({
      github: createHash('sha256').update(MARKS.github).digest('hex'),
      npm: createHash('sha256').update(MARKS.npm).digest('hex'),
      node: createHash('sha256').update(MARKS.node).digest('hex'),
    }).toEqual({
      github: 'd82e21f6c9bfbfd889fed4b8d8604121be1d364ef75b7fe42cc9c0b8737ae529',
      npm: '96666f0c9b9d94c9a7fbad2de8813963456ddfd8cb6f1a9afd7ceab6bb9b78c9',
      node: 'd9ba1eb86d7de9ac3619a7aa080f3caa6f69724830356d726d2f87e8fad458c5',
    })
  })

  it('is frozen', () => {
    expect(Object.isFrozen(MARKS)).toBe(true)
  })
})
