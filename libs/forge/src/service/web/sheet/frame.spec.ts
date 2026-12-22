import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { FRAME_RULES } from './frame'

// note: The classes every page's frame and the small parts of the views are written with.
const CLASSES = [
  'skip',
  'vh',
  'sprite',
  'i',
  'tm',
  'top',
  'mark',
  'trail',
  'sep',
  'tools',
  'tool',
  'look',
  'account',
  'foot',
  'about',
  'note',
  'lede',
  'label',
  'chip',
  'notice',
  'break',
  'btn',
  'go',
  'danger',
  'inline',
  'panel',
  'head',
  'body',
  'end',
  'faces',
  'more',
  'pop',
  'pop-body',
  'clone',
  'scroll',
  'a-l',
  'a-c',
  'a-r',
  'known',
  'pages',
  'wait',
  'id',
]

// note: Every class a selector of these rules names. A length is never read as one, since no class starts with a digit.
const STYLED = createSet(from(FRAME_RULES.matchAll(/\.([a-z][\w-]*)/gi), (match) => match[1] as string))

describe('FRAME_RULES', () => {
  it.each(CLASSES)('styles the class %s', (name) => {
    expect(STYLED.has(name)).toBe(true)
  })

  it.each([
    ['in hexadecimal digits', /#[0-9a-f]{3,8}\b/i],
    ['as red, green and blue', /rgba?\(/i],
    ['as hue, saturation and lightness', /hsla?\(/i],
  ])('names no colour %s', (_how, colour) => {
    expect(FRAME_RULES).not.toMatch(colour)
  })

  it('closes every block it opens', () => {
    expect(FRAME_RULES.split('}')).toHaveLength(FRAME_RULES.split('{').length)
  })
})
