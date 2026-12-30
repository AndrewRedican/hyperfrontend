# no-near-duplicate-paragraphs

Report a markdown paragraph that repeats an earlier paragraph of the same file.

## Rule Details

A paragraph copied into a second section, with a clause or two changed, makes the reader compare the two to find the difference and gives a maintainer two places to correct. The rule compares every paragraph with the paragraphs before it in the same file and reports one that shares at least [`threshold`](#options) of its three-word phrases with an earlier one. The message names the line of the earlier paragraph and the share of phrases the two have in common. The rule does not fix: which copy to keep, or what the second should say instead, needs a reader.

Paragraphs are read at the top level, in list items, in blockquotes and in footnotes. Code blocks, tables, headings and HTML are never compared. A paragraph is split into words at whitespace, each word lower-cased with the punctuation around it trimmed; a link counts as its text, and a code span counts as one word however long it is, so two error messages quoted in code spans are not compared word by word. A paragraph of fewer than [`minWords`](#options) words is skipped, because short sentences such as "See the guide." repeat legitimately.

The share is the Jaccard similarity of the two sets of three-word phrases: the phrases both hold, divided by the phrases either holds. Changing one word removes up to three phrases from the shared set, so a paragraph whose wording was edited in several places drops below the threshold quickly, while one copied with a few changes stays above it.

## Options

| Option                  | Type     | Default | Meaning                                                                                       |
| ----------------------- | -------- | ------- | --------------------------------------------------------------------------------------------- |
| [`threshold`](#options) | `number` | `0.4`   | The share of three-word phrases, from 0 to 1, at which a paragraph repeats an earlier one.    |
| [`minWords`](#options)  | `number` | `12`    | The fewest words a paragraph needs to be compared, both as the repeat and as the earlier one. |

The defaults were measured on package documentation. Paragraphs that are alike in shape but say different things, such as the encoding and the decoding path of a protocol, shared under a third of their phrases; paragraphs copied between sections with a clause changed shared well over half. Parallel list items shorter than twelve words share most of their phrases by design and are skipped.

## Examples

### ❌ Incorrect

```markdown
## Change requests

The answer is absent where the host does not say which it is, where no
adapter is for its kind, and where the job names no repository.

## Releases

The answer is absent where the host does not say which it is, where no
adapter is for its kind, and where the job names no server.
```

### ✅ Correct

```markdown
## Change requests

The answer is absent where the host does not say which it is, where no
adapter is for its kind, and where the job names no repository.

## Releases

A release is answered under the same conditions as a change request, and
also when the job names no server.
```

### ✅ Correct, with { "threshold": 0.95 }

<!-- options: {"threshold": 0.95} -->

```markdown
The answer is absent where the host does not say which it is, where no
adapter is for its kind, and where the job names no repository.

The answer is absent where the host does not say which it is, where no
adapter is for its kind, and where the job names no server.
```

## When Not To Use It

For documents that repeat a passage on purpose, such as a summary that restates the opening of a long guide. A `lint-disable-next-line` directive above the repeat says so where it happens.
