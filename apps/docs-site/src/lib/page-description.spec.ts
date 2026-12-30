import { describe, expect, it } from 'vitest'
import { descriptionProblems, leadDescription } from './page-description'

describe('leadDescription', () => {
  it('reads the first paragraph of prose, past the heading, badges and an image', () => {
    const markdown =
      '# format\n\n<p align="center"><img src="x.svg"></p>\n\n![banner](banner.gif)\n\nRenders a draft into the exact message Git stores.\n\nMore.'
    expect(leadDescription(markdown)).toBe('Renders a draft into the exact message Git stores.')
  })

  it('renders links, code and emphasis as the text a reader sees', () => {
    expect(leadDescription('Wraps [`route`](https://x.dev/#api-route) in a _hostee_ with **no** <abbr>HTML</abbr>.')).toBe(
      'Wraps route in a hostee with no HTML.'
    )
  })

  it('leaves no tag that another tag inside it split', () => {
    expect(leadDescription('Holds <scr<script>ipt>no tag once the inner one is gone.')).toBe('Holds no tag once the inner one is gone.')
  })

  it('never quotes code from a fenced block', () => {
    expect(leadDescription('```ts\nconst a = 1\n```\n\nThe paragraph after the code.')).toBe('The paragraph after the code.')
  })

  it('takes the whole sentences that fit, including one that opens with an export name', () => {
    const second = 'testRule declares one test per case.'
    const markdown = `Specifies a rule with cases. \`testRule\` declares one test per case. Then ${'much more '.repeat(20).trim()}.`
    expect(leadDescription(markdown)).toBe(`Specifies a rule with cases. ${second}`)
  })

  it('keeps an abbreviation inside its sentence', () => {
    expect(leadDescription('Compares this vs. Module Federation, e.g. for hosts. Second sentence.')).toBe(
      'Compares this vs. Module Federation, e.g. for hosts. Second sentence.'
    )
  })

  it('returns an over-long first sentence whole rather than cutting it', () => {
    const sentence = `${'word '.repeat(40).trim()}.`
    expect(leadDescription(`${sentence} Next.`)).toBe(sentence)
  })

  it('returns null for a document without prose', () => {
    expect(leadDescription('# Title\n\n- a list\n\n| a | table |')).toBeNull()
  })
})

describe('descriptionProblems', () => {
  it('accepts a whole sentence within the snippet budget', () => {
    expect(descriptionProblems('Get a micro-frontend feature running in under five minutes, from install to a host page.')).toEqual([])
  })

  it.each([
    ['a missing description', undefined, 'no description'],
    ['a label', 'Nx build executor.', '18 characters, under the 70 a description needs to say what the page holds'],
    ['a run-on sentence', `${'a'.repeat(170)}.`, '171 characters, past the 160 a search result prints whole'],
    ['a cut description', `${'word '.repeat(20)}and a…`, 'cut short with an ellipsis'],
    ['an unfinished sentence', `${'word '.repeat(20)}that does the following:`, 'does not end as a sentence ends'],
  ])('names %s', (_case, description, problem) => {
    expect(descriptionProblems(description)).toContain(problem)
  })

  it('names Markdown a snippet would print literally', () => {
    expect(descriptionProblems(`A feature app (the _hostee_) declares a \`contract\` ${'and more '.repeat(5)}.`)).toContain(
      'carries Markdown or HTML a snippet would print literally'
    )
  })
})
