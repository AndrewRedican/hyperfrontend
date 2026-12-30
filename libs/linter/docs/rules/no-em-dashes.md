# no-em-dashes

Report em dashes in markdown prose, and spaced hyphens or en dashes standing in for them.

## Rule Details

An em dash joins two parts of a sentence without saying how they relate: an aside, an explanation, a consequence and a contrast all look the same. A colon introduces what explains or lists, a semicolon joins two closely related clauses, parentheses hold an aside, and a full stop separates two thoughts. The rule reports every em dash in prose, whether typed as the character or written as an HTML entity, and a hyphen, an en dash or a double hyphen with a space on each side between two words, which readers take for an em dash. The rule does not fix, because choosing the replacement needs a reader.

Prose is the text of paragraphs, headings, table cells, list items, blockquotes and link text. Code blocks, code spans, HTML, link and image targets, image descriptions and bare addresses the parser turns into links are never read.

Some spaced hyphens are not dashes and are accepted:

| Written                                       | Read as                                                                                      |
| --------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `length - 1`, `3 - 5`, `x - y`                | a minus sign or a range: a number follows, or a single letter or number stands on each side  |
| `read-only`, `-v`, `--verbose`                | a hyphenated compound or an option: no space on one side                                     |
| `- **Label** - text`, `- [Label](url) - text` | the separator after a bold or linked label that opens a list item, as in a Key Features list |
| a table cell holding only an em dash          | the mark of a value that does not apply                                                      |

The label separator is accepted only right after the label that opens the item. A second spaced hyphen later in the same item, or one after a code span, emphasis or a label that is not the first thing in the item, is reported.

## Options

This rule has no options.

## Examples

### ❌ Incorrect

```markdown
## Setup — first steps

Typed wrappers around shell commands — log, tag and diff — return data.

The library wraps every call - if logging fails, execution continues.

- `tokenize/` - the markdown tokenizer
```

### ✅ Correct

```markdown
## Setup: first steps

Typed wrappers around shell commands (log, tag and diff) return data.

The library wraps every call: if logging fails, execution continues.

- `tokenize/`: the markdown tokenizer
- **Controllable timers** - pause, resume and reset a timeout

The last index is length - 1, and a retry waits 3 - 5 seconds.

| Option | Default |
| ------ | ------- |
| `mode` | —       |
```

## When Not To Use It

For transcripts or quotations that must keep their original punctuation, and for documentation written to a style guide that prefers the em dash.
