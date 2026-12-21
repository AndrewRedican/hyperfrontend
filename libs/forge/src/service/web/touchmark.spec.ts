import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { describe, expect, it } from '@hyperfrontend/testing'
import { nameMark, touchmark } from './touchmark'

const ISSUER = 'https://accounts.one.test'

// note: How many subjects the marks are compared over, and how many of them may be drawn a mark an earlier one has: 2 of these 500 are, of the 57,420 marks there are.
const SUBJECTS = 500
const MOST_SHARED = 4

const SAMPLE = from({ length: SUBJECTS }, (_, index) => `subject-${index}`)

/** One stroke of a glyph: where it starts and where it ends on the field of 48. */
type Stroke = readonly [fromX: number, fromY: number, toX: number, toY: number]

/**
 * Reads the strokes of the glyph struck into a mark.
 *
 * @param svg - A mark.
 * @returns Each stroke as the two points it joins.
 */
function strokesOf(svg: string): Stroke[] {
  const glyph = (/<path d="(M[0-9 ML]+)"[^>]*stroke-linecap/.exec(svg) as RegExpExecArray)[1] as string
  return [...glyph.matchAll(/M(\d+) (\d+)L(\d+) (\d+)/g)].map(
    (match) => [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])] as const
  )
}

/**
 * Writes a stroke as a text two strokes can be compared by.
 *
 * @param stroke - The two points.
 * @returns The four numbers.
 */
function keyOf(stroke: Stroke): string {
  return stroke.join(' ')
}

/**
 * Counts the strokes a glyph was made from: one on the centre line is struck once, any other twice.
 *
 * @param svg - A mark.
 * @returns How many strokes were chosen for it.
 */
function chosenIn(svg: string): number {
  const strokes = strokesOf(svg)
  const centred = strokes.filter(([fromX, , toX]) => fromX === 24 && toX === 24).length
  return centred + (strokes.length - centred) / 2
}

describe('touchmark', () => {
  it('draws the same mark for the same issuer and subject', () => {
    expect(touchmark(ISSUER, 'ada')).toBe(touchmark(ISSUER, 'ada'))
  })

  it('draws the mark a person had before, since nothing of the instance is in it', () => {
    expect(touchmark('https://one.test', 'ada')).toBe(
      '<svg class="tm" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path d="M5 44V22a19 19 0 0 1 38 0v22z" fill="#a0409a"/>' +
        '<path d="M15 14L15 24M33 14L33 24M15 24L15 34M33 24L33 34M15 14L24 14M33 14L24 14M15 34L24 34M33 34L24 34" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/></svg>'
    )
  })

  it('draws marks that differ for subjects that differ, but for a few', () => {
    expect(createSet(SAMPLE.map((subject) => touchmark(ISSUER, subject))).size).toBeGreaterThanOrEqual(SUBJECTS - MOST_SHARED)
  })

  it('draws another mark for the same subject at another issuer', () => {
    expect(touchmark('https://accounts.two.test', 'ada')).not.toBe(touchmark(ISSUER, 'ada'))
  })

  it('never holds the subject', () => {
    expect(SAMPLE.filter((subject) => touchmark(ISSUER, subject).includes(subject))).toEqual([])
  })

  it('never holds the issuer, whole or by its host', () => {
    expect(
      SAMPLE.filter((subject) => ['one.test', 'accounts', 'https:'].some((part) => touchmark(ISSUER, subject).includes(part)))
    ).toEqual([])
  })

  it('holds nothing of a subject that is markup', () => {
    expect(touchmark(ISSUER, '"><script>alert(1)</script>')).not.toMatch(/script|alert|">"/)
  })

  it('is hidden from a reader of the page aloud', () => {
    expect(touchmark(ISSUER, 'ada').startsWith('<svg class="tm" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">')).toBe(true)
  })

  it('strikes the glyph in white into a die of one hue', () => {
    expect(
      SAMPLE.filter(
        (subject) => !/<path d="M[^"]+" fill="#[0-9a-f]{6}"\/><path d="M[^"]+" fill="none" stroke="#fff"/.test(touchmark(ISSUER, subject))
      )
    ).toEqual([])
  })

  it('makes every glyph of three to five strokes', () => {
    expect(SAMPLE.map((subject) => chosenIn(touchmark(ISSUER, subject))).filter((count) => ![3, 4, 5].includes(count))).toEqual([])
  })

  it('strikes no stroke of a glyph twice', () => {
    expect(
      SAMPLE.filter((subject) => {
        const strokes = strokesOf(touchmark(ISSUER, subject)).map(keyOf)
        return createSet(strokes).size !== strokes.length
      })
    ).toEqual([])
  })

  it('strikes every stroke off the centre line again mirrored, so every glyph is symmetric', () => {
    expect(
      SAMPLE.filter((subject) => {
        const strokes = strokesOf(touchmark(ISSUER, subject))
        const struck = createSet(strokes.map(keyOf))
        return strokes.some(([fromX, fromY, toX, toY]) => !struck.has(keyOf([48 - fromX, fromY, 48 - toX, toY])))
      })
    ).toEqual([])
  })

  it('uses each of its twelve hues and five dies over many subjects', () => {
    expect({
      hues: createSet(SAMPLE.map((subject) => (/fill="(#[0-9a-f]{6})"/.exec(touchmark(ISSUER, subject)) as RegExpExecArray)[1])).size,
      dies: createSet(SAMPLE.map((subject) => (/<path d="([^"]+)" fill="#/.exec(touchmark(ISSUER, subject)) as RegExpExecArray)[1])).size,
    }).toEqual({ hues: 12, dies: 5 })
  })
})

describe('nameMark', () => {
  it('draws the same mark for the same name', () => {
    expect(nameMark('Ada Okafor')).toBe(nameMark('Ada Okafor'))
  })

  it('draws the glyph and its die in outline, in the colour of the text around it', () => {
    expect(nameMark('Ada Okafor')).toBe(
      '<svg class="tm tm-name" viewBox="0 0 48 48" width="20" height="20" fill="none" stroke="currentColor" aria-hidden="true"><path d="M12 4h24l8 8v24l-8 8H12l-8-8V12z" stroke-width="2" opacity=".5"/>' +
        '<path d="M24 14L24 24M24 24L24 34M15 14L24 24M33 14L24 24M15 24L24 14M33 24L24 14M15 24L24 34M33 24L24 34" stroke-width="4.5" stroke-linecap="round"/></svg>'
    )
  })

  it('names no colour of its own, which is what tells it from the mark of a signed-in person', () => {
    expect(SAMPLE.filter((name) => nameMark(name).includes('#'))).toEqual([])
  })

  it('never holds the name', () => {
    expect(SAMPLE.filter((name) => nameMark(name).includes(name))).toEqual([])
  })

  it('draws another mark for most other names', () => {
    expect(createSet(SAMPLE.slice(0, 50).map((name) => nameMark(name))).size).toBeGreaterThan(45)
  })
})
