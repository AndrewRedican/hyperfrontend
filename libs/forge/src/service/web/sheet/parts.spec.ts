import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { PART_RULES } from './parts'

// note: The classes the views write what lists things with: the strip, the stances, the rows and the marks on them.
const CLASSES = [
  'strip',
  'facts',
  'fact',
  'warn',
  'fail',
  'origin',
  'acts',
  'stances',
  'path',
  'here',
  'rev',
  'rows',
  'row',
  'dir',
  'file',
  'link',
  'submodule',
  'name',
  'say',
  'meta',
  'wide',
  'big',
  'text',
  'unfold',
  'folds',
  'peeker',
  'held',
  'done',
  'heat',
  'heat-1',
  'heat-2',
  'heat-in',
  'plus',
  'minus',
  'split',
  'side',
  'read',
  'main',
  'first',
  'rest',
  'start',
  'why',
  'change',
  'subject',
  'touched',
  'counts',
  'who',
  'intro',
  'profile',
  'peek',
  'peek-in',
]

// note: Every class a selector of these rules names. A length is never read as one, since no class starts with a digit.
const STYLED = createSet(from(PART_RULES.matchAll(/\.([a-z][\w-]*)/gi), (match) => match[1] as string))

describe('PART_RULES', () => {
  it.each(CLASSES)('styles the class %s', (name) => {
    expect(STYLED.has(name)).toBe(true)
  })

  it.each(['read', 'inspect', 'trace'])('styles what is under the stance %s', (stance) => {
    expect(PART_RULES).toContain(`[data-stance=${stance}]{`)
  })

  it.each([
    ['in hexadecimal digits', /#[0-9a-f]{3,8}\b/i],
    ['as red, green and blue', /rgba?\(/i],
    ['as hue, saturation and lightness', /hsla?\(/i],
  ])('names no colour %s', (_how, colour) => {
    expect(PART_RULES).not.toMatch(colour)
  })

  it('closes every block it opens', () => {
    expect(PART_RULES.split('}')).toHaveLength(PART_RULES.split('{').length)
  })
})
