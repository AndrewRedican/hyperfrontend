import type { Span } from './__test-utils__/prose-cases'
import { testRule } from '../../testing/rule-tester'
import { EXECUTORS_TITLE, PROTOCOL_SECTIONS, STATE_MACHINE_CHANGELOG, spanOf } from './__test-utils__/prose-cases'
import rule from './no-duplicate-headings'

const README = '/project/libs/pub/README.md'

// why: the expected line of the earlier heading is computed from the case's own text, like the span.
const sibling = (text: string, heading: string, shown: string, earlier: string, occurrence = 2): { message: string } & Span => ({
  message: `This heading repeats "${shown}" from line ${spanOf(text, earlier).line} under the same parent: merge the two sections, or name what sets them apart.`,
  ...spanOf(text, heading, occurrence),
})

const title = (text: string, heading: string, occurrence = 1): { message: string } & Span => ({
  message: `This heading repeats the document title from line ${spanOf(text, '# ').line}: name what the section covers instead.`,
  ...spanOf(text, heading, occurrence),
})

const TWICE = '# Package\n\n## Usage\n\nText.\n\n## Usage\n'
const DECORATED = '## Usage\n\n## usage:\n\n## `Usage`\n\n## **Usage**!\n\n##   Getting   Started\n\n## Getting started\n'
const NESTED = '# Package\n\n## Options\n\n### Mode\n\n### Size\n\n### Mode\n\n## Errors\n\n### Mode\n'
const DEEP_TITLE = '# Parser\n\n## Usage\n\n### Parser\n'
const SETEXT = 'Usage\n-----\n\n## Usage\n'
const CRLF = '# Package\r\n\r\n## Usage\r\n\r\n## Usage\r\n'
const THRICE = '## Usage\n\n## Usage\n\n## Usage\n'
const TWO_TITLES = '# Package\n\n# Package\n'

testRule(rule, {
  valid: [
    { name: 'the same subsections under each component of the network protocol architecture', path: README, text: PROTOCOL_SECTIONS },
    { name: 'the same heading under each version of a changelog', path: README, text: STATE_MACHINE_CHANGELOG },
    { name: 'the same text at a different level', path: README, text: '# Package\n\n## Options\n\n### Options\n' },
    {
      name: 'similar but distinct headings',
      path: README,
      text: '## Install\n\n## Installation\n\n## Usage in Node\n\n## Usage in browsers\n',
    },
    { name: 'headings inside a code block', path: README, text: '# Package\n\n```markdown\n# Package\n## Package\n## Package\n```\n' },
    {
      name: 'headings quoted in blockquotes, such as a before-and-after sample',
      path: README,
      text: '# Style\n\n**Before:**\n\n> ## Global Partnerships\n\n**After:**\n\n> ## Global partnerships\n\n> # Style\n',
    },
    { name: 'a title-like heading when the document opens below the first level', path: README, text: '## Intro\n\n# Usage\n\n## Usage\n' },
    { name: 'a heading that repeats its parent rather than the title', path: README, text: '# Package\n\n# Parser\n\n## Parser\n' },
    { name: 'headings with no text', path: README, text: '##\n\n##\n\n## ![logo](logo.png)\n\n## <img src="logo.png">\n' },
    { name: 'a title made of punctuation alone', path: README, text: '# ---!\n\n## ...\n' },
    {
      name: 'a repeated heading suppressed by a directive',
      path: README,
      text: '## Usage\n\n<!-- lint-disable-next-line no-duplicate-headings -- the generator writes one section per target -->\n## Usage\n',
    },
  ],
  invalid: [
    {
      name: 'the section heading in the features executors readme that repeats its title',
      path: README,
      text: EXECUTORS_TITLE,
      errors: [title(EXECUTORS_TITLE, '## Executors')],
    },
    { name: 'a sibling heading written twice', path: README, text: TWICE, errors: [sibling(TWICE, '## Usage', 'Usage', '## Usage')] },
    {
      name: 'siblings that differ only in case, punctuation, inline markup and spacing',
      path: README,
      text: DECORATED,
      errors: [
        sibling(DECORATED, '## usage:', 'usage:', '## Usage', 1),
        sibling(DECORATED, '## `Usage`', 'Usage', '## Usage', 1),
        sibling(DECORATED, '## **Usage**!', 'Usage!', '## Usage', 1),
        sibling(DECORATED, '## Getting started', 'Getting started', '##   Getting', 1),
      ],
    },
    {
      name: 'a subsection repeated under the same parent, not under another',
      path: README,
      text: NESTED,
      errors: [sibling(NESTED, '### Mode', 'Mode', '### Mode')],
    },
    { name: 'a deeper heading that repeats the title', path: README, text: DEEP_TITLE, errors: [title(DEEP_TITLE, '### Parser')] },
    { name: 'a setext heading and an atx heading', path: README, text: SETEXT, errors: [sibling(SETEXT, '## Usage', 'Usage', 'Usage', 1)] },
    {
      name: 'headings on lines ending in a carriage return',
      path: README,
      text: CRLF,
      errors: [sibling(CRLF, '## Usage', 'Usage', '## Usage')],
    },
    {
      name: 'every later copy, each pointing at the first',
      path: README,
      text: THRICE,
      errors: [sibling(THRICE, '## Usage', 'Usage', '## Usage'), sibling(THRICE, '## Usage', 'Usage', '## Usage', 3)],
    },
    {
      name: 'a second first-level heading with the title text',
      path: README,
      text: TWO_TITLES,
      errors: [sibling(TWO_TITLES, '# Package', 'Package', '# Package')],
    },
  ],
})
