import type { Span } from './__test-utils__/prose-cases'
import { testRule } from '../../testing/rule-tester'
import { ANY_HOST_REPEAT, PARALLEL_ITEMS, QUEUE_PATHS, QUOTED_ERRORS, spanOf } from './__test-utils__/prose-cases'
import rule from './no-near-duplicate-paragraphs'

const README = '/project/libs/pub/README.md'

// why: the earlier paragraph's line is computed from the case's own text; the message covers the whole repeating paragraph.
const repeat = (text: string, paragraph: string, earlier: string, percent: number, occurrence = 1): { message: string } & Span => ({
  message: `This paragraph repeats the one on line ${spanOf(text, earlier).line}, sharing ${percent}% of their three-word phrases: keep one, or make this one say something the other does not.`,
  ...spanOf(text, paragraph, occurrence),
})

const SENTENCE = 'The cache keeps every answer for an hour and reads the store again once that hour has passed.'
const SENTENCE_LINKED = 'The cache keeps every answer for an hour and reads [the store](store.md) again once that hour has _passed_.'
const OTHER = 'A worker leases one job at a time, runs it to the end, and hands the lease back before it asks for the next.'
const NEAR = 'The cache keeps every answer for an hour and reads the store again after that hour has passed.'
const ANY_HOST_SECOND = ANY_HOST_REPEAT.slice(ANY_HOST_REPEAT.lastIndexOf('The answer'), -1)

const EXACT = `${SENTENCE}\n\n${OTHER}\n\n${SENTENCE}\n`
const IN_CONTAINERS = `${SENTENCE}\n\n- ${SENTENCE}\n\n> ${SENTENCE}\n`
const BEST = `${SENTENCE}\n\n${NEAR}\n\n${NEAR}\n`
const FIRST_OF_EQUALS = `${SENTENCE}\n\n${SENTENCE}\n\n${SENTENCE}\n`
const MARKUP = `${SENTENCE}\n\n${SENTENCE_LINKED}\n`
const CRLF = `${SENTENCE}\r\n\r\n${SENTENCE}\r\n`
const SHORT = 'See the guide for the details.\n\nSee the guide for the details.\n'

testRule(rule, {
  valid: [
    { name: 'the encoding and decoding paths of the network protocol queue, alike in shape', path: README, text: QUEUE_PATHS },
    { name: 'two quoted messages that differ only inside their code spans', path: README, text: QUOTED_ERRORS },
    { name: 'list items parallel in shape', path: README, text: PARALLEL_ITEMS },
    { name: 'two distinct paragraphs', path: README, text: `${SENTENCE}\n\n${OTHER}\n` },
    { name: 'repeated paragraphs shorter than the fewest words compared', path: README, text: SHORT },
    {
      name: 'a paragraph repeated in a code block',
      path: README,
      text: `${SENTENCE}\n\n\`\`\`text\n${SENTENCE}\n\`\`\`\n\n    ${SENTENCE}\n`,
    },
    { name: 'a paragraph repeated in a table', path: README, text: `${SENTENCE}\n\n| Note |\n| --- |\n| ${SENTENCE} |\n| ${SENTENCE} |\n` },
    { name: 'a paragraph repeated in html', path: README, text: `<p>${SENTENCE}</p>\n\n<p>${SENTENCE}</p>\n\n<!-- ${SENTENCE} -->\n` },
    {
      name: 'paragraphs of images and inline html alone',
      path: README,
      text: '![a](a.png) <br> ![b](b.png)\n\n![a](a.png) <br> ![b](b.png)\n',
    },
    { name: 'a repeat below a raised threshold', path: README, text: ANY_HOST_REPEAT, options: { threshold: 0.7 } },
    { name: 'a repeat in paragraphs shorter than a raised minimum', path: README, text: EXACT, options: { minWords: 40 } },
    {
      name: 'a repeated paragraph suppressed by a directive',
      path: README,
      text: `${SENTENCE}\n\n<!-- lint-disable-next-line no-near-duplicate-paragraphs -- the summary restates the opening on purpose -->\n${SENTENCE}\n`,
    },
  ],
  invalid: [
    {
      name: 'the paragraph the forge any-host readme repeats for releases',
      path: README,
      text: ANY_HOST_REPEAT,
      errors: [repeat(ANY_HOST_REPEAT, ANY_HOST_SECOND, 'The answer is absent', 64)],
    },
    { name: 'an exact repeat after another paragraph', path: README, text: EXACT, errors: [repeat(EXACT, SENTENCE, SENTENCE, 100, 2)] },
    {
      name: 'repeats in a list item and a blockquote',
      path: README,
      text: IN_CONTAINERS,
      errors: [repeat(IN_CONTAINERS, SENTENCE, SENTENCE, 100, 2), repeat(IN_CONTAINERS, SENTENCE, SENTENCE, 100, 3)],
    },
    {
      name: 'a repeat named by the most similar earlier paragraph',
      path: README,
      text: BEST,
      errors: [repeat(BEST, NEAR, SENTENCE, 68), repeat(BEST, NEAR, NEAR, 100, 2)],
    },
    {
      name: 'a repeat of two equal paragraphs named by the first',
      path: README,
      text: FIRST_OF_EQUALS,
      errors: [repeat(FIRST_OF_EQUALS, SENTENCE, SENTENCE, 100, 2), repeat(FIRST_OF_EQUALS, SENTENCE, SENTENCE, 100, 3)],
    },
    {
      name: 'a repeat whose links and emphasis differ',
      path: README,
      text: MARKUP,
      errors: [repeat(MARKUP, SENTENCE_LINKED, SENTENCE, 100)],
    },
    { name: 'a repeat on lines ending in a carriage return', path: README, text: CRLF, errors: [repeat(CRLF, SENTENCE, SENTENCE, 100, 2)] },
    {
      name: 'alike paths of the queue under a lowered threshold',
      path: README,
      text: QUEUE_PATHS,
      options: { threshold: 0.25 },
      errors: [repeat(QUEUE_PATHS, QUEUE_PATHS.slice(QUEUE_PATHS.indexOf('Each frame'), -1), 'Each packet', 30)],
    },
    {
      name: 'a short repeat under a lowered minimum',
      path: README,
      text: SHORT,
      options: { minWords: 3 },
      errors: [repeat(SHORT, 'See the guide for the details.', 'See', 100, 2)],
    },
  ],
})
