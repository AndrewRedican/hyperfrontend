import type { Span } from './__test-utils__/prose-cases'
import { testRule } from '../../testing/rule-tester'
import {
  CRYPTOGRAPHY_RUNTIME,
  GIT_OPERATIONS,
  LOGGING_SUPPRESSION,
  PACKAGE_LABELS,
  STATE_MACHINE_CHANGELOG,
  STORE_QUERY,
  TIME_KEY_FEATURES,
  VERSIONING_COMPONENTS,
  spanOf,
} from './__test-utils__/prose-cases'
import rule from './no-em-dashes'

const README = '/project/libs/pub/README.md'

const REMEDY = 'use a colon, a semicolon, parentheses or a full stop, whichever says how the two parts relate.'

// why: each expected message sits where its needle sits in the case's own text.
const em = (text: string, needle = '—', occurrence = 1): { message: string } & Span => ({
  message: `Em dash in prose: ${REMEDY}`,
  ...spanOf(text, needle, occurrence),
})

// why: the spaced dash is found by the context around it, and the message covers the dash alone.
const spaced = (text: string, context: string, dash = '-', occurrence = 1): { message: string } & Span => {
  const at = spanOf(text, context, occurrence)
  const offset = context.indexOf(dash)
  const names: Record<string, string> = { '-': 'hyphen', '--': 'double hyphen', '–': 'en dash' }
  return {
    message: `Spaced ${names[dash]} standing in for an em dash: ${REMEDY}`,
    line: at.line,
    column: at.column + offset,
    endLine: at.line,
    endColumn: at.column + offset + dash.length,
  }
}

const HEADING = '## Setup — first steps\n'
const CELLS = '| Option | Meaning |\n| --- | --- |\n| `mode` | how — and when |\n| `size` | bytes - not characters |\n'
const ENTITIES = 'One &mdash; two &#8212; three &#X2014; four.\n'
const WRAPPED = 'The entry is cached -\nit expires after an hour.\n'
const QUOTED = '> The entry is cached — it expires\n> after an hour -\n> then it is read again.\n'
const CRLF = 'One — two\r\nthree - four\r\n'
const NEXT_TO_CODE = 'Set the value - `x` sets the mode.\n\n`name` - the package name.\n'
const LABEL_NOT_FIRST = '- see **Label** - text\n- **A** and **B** - text\n- _Label_ - text\n- **Label** - text - more\n'
const NESTED_LABEL = '- intro\n\n  **Label** - text\n'
const LABEL_OUTSIDE_LIST = '**Label** - text\n\n## **Label** - text\n'
const WORDS_AND_NUMBERS = 'Phase 1 - Setup runs first. Option A - fast. Setup - then run.\n'
const OTHER_DASHES = 'This – that, and this -- that.\n'
const INLINE_MARKUP = '[a — b](https://example.com) and _c — d_ and **x**—\n\n| Cell |\n| --- |\n| **x**— |\n'
const TAB = 'word\t- next word\n'

testRule(rule, {
  valid: [
    { name: 'a Key Features list from the time utilities, its label separators exempt', path: README, text: TIME_KEY_FEATURES },
    { name: 'arithmetic in a code block from the store entry', path: README, text: STORE_QUERY },
    { name: 'a changelog version heading whose date follows a spaced hyphen', path: README, text: STATE_MACHINE_CHANGELOG },
    { name: 'hyphenated compounds', path: README, text: 'A read-only, well-known, character-by-character value.\n' },
    {
      name: 'a minus sign in prose arithmetic',
      path: README,
      text: 'The last index is length - 1, and n - 1 retries follow. The gap is x - y.\n',
    },
    { name: 'a range between numbers, spaced or not', path: README, text: 'Retries take 3 - 5 seconds, pages 10 – 12, or 3–5 minutes.\n' },
    {
      name: 'a hyphen or dash with no space on one side',
      path: README,
      text: 'Pass -v or --verbose; the flag-name and word- suffix stay.\n',
    },
    { name: 'dashes inside inline code', path: README, text: 'Run `a — b` and `x - y`.\n' },
    { name: 'dashes inside a fenced code block', path: README, text: '```text\nfirst — second\nthird - fourth\n```\n' },
    { name: 'dashes inside an indented code block', path: README, text: 'Intro:\n\n    first — second\n' },
    {
      name: 'dashes inside html, a comment and inline markup',
      path: README,
      text: '<!-- note — here -->\n\nA <span title="a — b">x</span> word.\n',
    },
    { name: 'a dash inside a link target', path: README, text: 'Read [the guide](https://example.com/a—b) first.\n' },
    {
      name: 'bare addresses the parser links',
      path: README,
      text: 'See www.example.com/a—b and <https://a.b/c—d> and https://x.io/e—f.\n',
    },
    { name: 'a dash inside an image description', path: README, text: '![a — b](diagram.png)\n' },
    {
      name: 'an em dash that is a whole table cell, marking a value that does not apply',
      path: README,
      text: '| Option | Default |\n| --- | --- |\n| `mode` | — |\n',
    },
    { name: 'the separator after a linked label', path: README, text: '- [Guide](guide.md) - how to start\n' },
    { name: 'the separator after a bold label in a task list item', path: README, text: '- [ ] **Label** - text\n' },
    { name: 'the separator after a label in an ordered list', path: README, text: '1. **First** - the first step\n' },
    { name: 'list bullets, thematic breaks and setext underlines', path: README, text: '- item\n\n---\n\nTitle\n-----\n' },
    { name: 'an escaped entity', path: README, text: 'Write \\&mdash; to get the character.\n' },
    {
      name: 'an em dash suppressed by a directive',
      path: README,
      text: '<!-- lint-disable-next-line no-em-dashes -- quoted from the original title -->\nWar — and Peace.\n',
    },
  ],
  invalid: [
    {
      name: 'the em dashes around an aside in the git operations readme',
      path: README,
      text: GIT_OPERATIONS,
      errors: [em(GIT_OPERATIONS), em(GIT_OPERATIONS, '—', 2)],
    },
    {
      name: 'the spaced hyphen joining two clauses in the logging readme',
      path: README,
      text: LOGGING_SUPPRESSION,
      errors: [spaced(LOGGING_SUPPRESSION, 'suppression - if')],
    },
    {
      name: 'the spaced hyphen after a link in the cryptography readme',
      path: README,
      text: CRYPTOGRAPHY_RUNTIME,
      errors: [spaced(CRYPTOGRAPHY_RUNTIME, 'runtime - the')],
    },
    {
      name: 'em dashes after bold labels in the package readme',
      path: README,
      text: PACKAGE_LABELS,
      errors: [em(PACKAGE_LABELS), em(PACKAGE_LABELS, '—', 2)],
    },
    {
      name: 'spaced hyphens after code-span labels in the versioning architecture, not the hyphenated compound',
      path: README,
      text: VERSIONING_COMPONENTS,
      errors: [spaced(VERSIONING_COMPONENTS, '` - Char'), spaced(VERSIONING_COMPONENTS, '` - Token')],
    },
    { name: 'an em dash in a heading', path: README, text: HEADING, errors: [em(HEADING)] },
    {
      name: 'an em dash and a spaced hyphen in table cells',
      path: README,
      text: CELLS,
      errors: [em(CELLS), spaced(CELLS, 'bytes - not')],
    },
    {
      name: 'em dashes written as entities',
      path: README,
      text: ENTITIES,
      errors: [em(ENTITIES, '&mdash;'), em(ENTITIES, '&#8212;'), em(ENTITIES, '&#X2014;')],
    },
    { name: 'a spaced hyphen at the end of a wrapped line', path: README, text: WRAPPED, errors: [spaced(WRAPPED, 'cached -')] },
    {
      name: 'dashes in a blockquote, across its continuation markers',
      path: README,
      text: QUOTED,
      errors: [em(QUOTED), spaced(QUOTED, 'hour -')],
    },
    { name: 'dashes on lines ending in a carriage return', path: README, text: CRLF, errors: [em(CRLF), spaced(CRLF, 'three - four')] },
    {
      name: 'spaced hyphens before and after inline code outside a list',
      path: README,
      text: NEXT_TO_CODE,
      errors: [spaced(NEXT_TO_CODE, 'value - `'), spaced(NEXT_TO_CODE, '` - the')],
    },
    {
      name: 'separators after a label that does not open the item, is not alone, is emphasis, or a second separator',
      path: README,
      text: LABEL_NOT_FIRST,
      errors: [
        spaced(LABEL_NOT_FIRST, '** - text'),
        spaced(LABEL_NOT_FIRST, '** - text', '-', 2),
        spaced(LABEL_NOT_FIRST, '_ - text'),
        spaced(LABEL_NOT_FIRST, 'text - more'),
      ],
    },
    {
      name: 'a separator after a label in a later paragraph of an item',
      path: README,
      text: NESTED_LABEL,
      errors: [spaced(NESTED_LABEL, '** - text')],
    },
    {
      name: 'a separator after a label outside a list',
      path: README,
      text: LABEL_OUTSIDE_LIST,
      errors: [spaced(LABEL_OUTSIDE_LIST, '** - text'), spaced(LABEL_OUTSIDE_LIST, '** - text', '-', 2)],
    },
    {
      name: 'spaced hyphens between words, whether a number or a letter stands before them',
      path: README,
      text: WORDS_AND_NUMBERS,
      errors: [spaced(WORDS_AND_NUMBERS, '1 - Setup'), spaced(WORDS_AND_NUMBERS, 'A - fast'), spaced(WORDS_AND_NUMBERS, 'Setup - then')],
    },
    {
      name: 'a spaced en dash and a spaced double hyphen',
      path: README,
      text: OTHER_DASHES,
      errors: [spaced(OTHER_DASHES, 'This – that', '–'), spaced(OTHER_DASHES, 'this -- that', '--')],
    },
    {
      name: 'em dashes in link text, emphasis, and beside bold text in a paragraph and a cell',
      path: README,
      text: INLINE_MARKUP,
      errors: [em(INLINE_MARKUP), em(INLINE_MARKUP, '—', 2), em(INLINE_MARKUP, '—', 3), em(INLINE_MARKUP, '—', 4)],
    },
    { name: 'an unspaced em dash between words', path: README, text: 'word—word\n', errors: [em('word—word\n')] },
    { name: 'a spaced hyphen after a tab', path: README, text: TAB, errors: [spaced(TAB, '\t- next')] },
  ],
})
