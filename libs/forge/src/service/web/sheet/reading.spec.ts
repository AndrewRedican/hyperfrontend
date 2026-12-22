import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { READING_RULES } from './reading'

// note: The classes the views write what is read with: a file, the kinds of its pieces, a diff and rendered Markdown.
const CLASSES = [
  'blob',
  'lines',
  'code',
  'l',
  'k',
  's',
  'n',
  'c',
  'd',
  'p',
  'shown',
  'diff-file',
  'counts',
  'diff',
  'add',
  'del',
  'hunk',
  'meta',
  'message',
  'once',
  'prose',
  'task',
  'box',
  'done',
]

// note: Every class a selector of these rules names. A length is never read as one, since no class starts with a digit.
const STYLED = createSet(from(READING_RULES.matchAll(/\.([a-z][\w-]*)/gi), (match) => match[1] as string))

describe('READING_RULES', () => {
  it.each(CLASSES)('styles the class %s', (name) => {
    expect(STYLED.has(name)).toBe(true)
  })

  it.each([
    ['in hexadecimal digits', /#[0-9a-f]{3,8}\b/i],
    ['as red, green and blue', /rgba?\(/i],
    ['as hue, saturation and lightness', /hsla?\(/i],
  ])('names no colour %s', (_how, colour) => {
    expect(READING_RULES).not.toMatch(colour)
  })

  it('closes every block it opens', () => {
    expect(READING_RULES.split('}')).toHaveLength(READING_RULES.split('{').length)
  })
})
