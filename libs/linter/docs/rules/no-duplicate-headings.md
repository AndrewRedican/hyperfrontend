# no-duplicate-headings

Report a markdown heading that repeats a sibling heading or the document title.

## Rule Details

Two sections with the same heading under the same parent leave the reader guessing which one holds the answer, and a link to either lands on whichever the renderer numbered first. A section that repeats the document title says nothing the title did not. The rule reports a heading whose text repeats an earlier heading at the same level under the same parent heading, and a heading below the title whose text repeats the title. The message names the line of the heading it repeats. The rule does not fix: whether to merge the sections or rename one is a judgement about their content.

Headings are compared by the text a reader sees, with letter case, inline markup, runs of whitespace and the punctuation or symbols around the text set aside, so `## Usage:` repeats `## **usage**`. The title is the first heading of the document when that heading is at the first level.

The same heading under different parents is accepted: a `### Example` under each function, or a `### Bug Fixes` under each release of a changelog. So is the same text at a different level, a heading inside a code block, and a heading inside a blockquote, which quotes another document rather than adding a section to this one.

## Options

This rule has no options.

## Examples

### ❌ Incorrect

```markdown
# Parser

## Usage

Call it with a string.

## Usage:

Call it with a buffer.

### Parser
```

### ✅ Correct

```markdown
# Parser

## Reading a string

### Example

## Reading a buffer

### Example
```

## When Not To Use It

For documents a generator writes with one fixed heading per item, where each section is reached by its position rather than its link.
