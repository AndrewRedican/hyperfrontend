import type { Span } from './__test-utils__/prose-cases'
import { testRule } from '../../testing/rule-tester'
import {
  CRYPTOGRAPHY_OVERVIEW,
  DATA_OVERVIEW,
  FLOW_OPENING,
  HEURISTICS_CACHING,
  STATE_MACHINE_OPENING,
  STORE_OPENING,
  spanOf,
} from './__test-utils__/prose-cases'
import rule from './no-filler-prose'

const README = '/project/libs/pub/README.md'

// why: each expected message quotes the word as written and sits where it sits in the case's own text.
const filler = (text: string, word: string, occurrence = 1): { message: string } & Span => ({
  message: `"${word.replace(/\s+/g, ' ')}" is a marketing word that states no property: state the property instead.`,
  ...spanOf(text, word, occurrence),
})

const opening = (text: string, phrase: string): { message: string } & Span => ({
  message: `"${phrase.replace(/\s+/g, ' ')}" opens with the text describing itself: state the property instead.`,
  ...spanOf(text, phrase),
})

const EVERY_WORD = `- best in class
- best-in-class
- blazing fast
- Blazing-fast
- comprehensive
- cutting edge
- cutting-edge
- effortless
- effortlessly
- enterprise-grade
- game-changing
- industrial strength
- intelligent
- next-generation
- powerful
- revolutionary
- robust
- seamless
- Seamlessly
- state of the art
- state-of-the-art
- WORLD CLASS
`
const WORDS = EVERY_WORD.split(/\r?\n/)
  .filter((line) => line !== '')
  .map((line) => line.slice(2))
const WRAPPED = 'A state of\nthe art cache.\n'
const STRUCTURE =
  '## Powerful Caching\n\n| Option | Meaning |\n| --- | --- |\n| `mode` | a seamless switch |\n\n> A robust parser.\n\nRead [the robust parser](parser.md).\n'
const OPENINGS = `This package is a set of helpers.

This README describes the build.

This entry point documents the contract.

This section covers errors.

this file contains the table.

This page explains the flags.

This library offers retries.

This module is an adapter.

This entry provides the client.

- This module provides the parser.

> This document contains the plan.
`
const SPLIT_OPENING = 'This module\nprovides the parser.\n'
const CRLF = 'This module provides a robust parser.\r\nIt reads twice.\r\n'

testRule(rule, {
  valid: [
    { name: 'an opening in the server store readme that names the entry and states a property', path: README, text: STORE_OPENING },
    {
      name: 'words that only begin like filler',
      path: README,
      text: 'Its robustness, an intelligently placed cache, and powerfully typed seams.\n',
    },
    { name: 'filler words inside a hyphenated compound', path: README, text: 'A non-robust fallback and a comprehensive-looking list.\n' },
    {
      name: 'the Permissions Policy term for a gated capability',
      path: README,
      text: 'Powerful features such as the camera need a grant. Each powerful feature is listed.\n',
    },
    {
      name: 'the plain next generation of something',
      path: README,
      text: 'The next generation of keys is derived from the current one.\n',
    },
    { name: 'filler words in inline code', path: README, text: 'Set `robust` and `comprehensive` to true.\n' },
    {
      name: 'filler words in code blocks',
      path: README,
      text: '```text\nA robust, powerful parser.\n```\n\n    This module provides a parser.\n',
    },
    {
      name: 'filler words in html and comments',
      path: README,
      text: '<!-- a powerful note -->\n\nA <span title="robust">parser</span>.\n',
    },
    {
      name: 'filler words in a link target and a bare address',
      path: README,
      text: 'Read [the guide](https://example.com/robust) or https://example.com/powerful.\n',
    },
    { name: 'a filler word in an image description', path: README, text: '![A powerful diagram](diagram.png)\n' },
    { name: 'an opening naming the subject without "This"', path: README, text: 'The module provides a parser.\n' },
    {
      name: 'a self-referential sentence that does not open the paragraph',
      path: README,
      text: 'Read on. This module provides a parser.\n',
    },
    {
      name: 'an opening whose verb only begins like a listed one',
      path: README,
      text: 'This package is analysed at build time. This module provider is swapped.\n',
    },
    { name: 'an opening with a possessive', path: README, text: "This module's options are frozen.\n" },
    {
      name: 'a filler word suppressed by a directive',
      path: README,
      text: '<!-- lint-disable-next-line no-filler-prose -- the product name contains the word -->\nRobust Parser ships today.\n',
    },
  ],
  invalid: [
    {
      name: 'the adjective in the cryptography overview',
      path: README,
      text: CRYPTOGRAPHY_OVERVIEW,
      errors: [filler(CRYPTOGRAPHY_OVERVIEW, 'comprehensive')],
    },
    {
      name: 'the adjectives in the data utilities overview',
      path: README,
      text: DATA_OVERVIEW,
      errors: [filler(DATA_OVERVIEW, 'industrial-strength'), filler(DATA_OVERVIEW, 'powerful')],
    },
    {
      name: 'the opening of the versioning flow readme',
      path: README,
      text: FLOW_OPENING,
      errors: [opening(FLOW_OPENING, 'This module provides')],
    },
    {
      name: 'the opening of the state machine architecture',
      path: README,
      text: STATE_MACHINE_OPENING,
      errors: [opening(STATE_MACHINE_OPENING, 'This document provides')],
    },
    {
      name: 'the adjective the project-scope heuristics list makes concrete',
      path: README,
      text: HEURISTICS_CACHING,
      errors: [filler(HEURISTICS_CACHING, 'intelligent')],
    },
    {
      name: 'every listed word and phrase, in any case, hyphenated or spaced',
      path: README,
      text: EVERY_WORD,
      errors: WORDS.map((word) => filler(EVERY_WORD, word)),
    },
    { name: 'a phrase wrapped over two lines', path: README, text: WRAPPED, errors: [filler(WRAPPED, 'state of\nthe art')] },
    {
      name: 'filler words in a heading, a table cell, a blockquote and link text',
      path: README,
      text: STRUCTURE,
      errors: [filler(STRUCTURE, 'Powerful'), filler(STRUCTURE, 'seamless'), filler(STRUCTURE, 'robust'), filler(STRUCTURE, 'robust', 2)],
    },
    {
      name: 'every self-referential opening, in a list item and a blockquote too',
      path: README,
      text: OPENINGS,
      errors: [
        opening(OPENINGS, 'This package is a'),
        opening(OPENINGS, 'This README describes'),
        opening(OPENINGS, 'This entry point documents'),
        opening(OPENINGS, 'This section covers'),
        opening(OPENINGS, 'this file contains'),
        opening(OPENINGS, 'This page explains'),
        opening(OPENINGS, 'This library offers'),
        opening(OPENINGS, 'This module is an'),
        opening(OPENINGS, 'This entry provides'),
        opening(OPENINGS, 'This module provides'),
        opening(OPENINGS, 'This document contains'),
      ],
    },
    {
      name: 'an opening wrapped over two lines',
      path: README,
      text: SPLIT_OPENING,
      errors: [opening(SPLIT_OPENING, 'This module\nprovides')],
    },
    {
      name: 'an opening and an adjective on lines ending in a carriage return',
      path: README,
      text: CRLF,
      errors: [opening(CRLF, 'This module provides'), filler(CRLF, 'robust')],
    },
  ],
})
