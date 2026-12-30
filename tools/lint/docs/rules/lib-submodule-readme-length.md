# lib-submodule-readme-length

Report a README under a publishable library's sources whose prose is far longer than the rest.

## Rule Details

The documentation site renders a sub-module's README above the API reference generated for that
entry, so a reader passes through the README to reach the reference. The rule counts the README's
prose in words and reports a README past the configured bound once, over its title.

What counts is what a reader reads as running text: paragraphs, list items and quotations, the
text of a link, and each inline code as one word. Headings, tables, fenced code, images, HTML and
link definitions count for nothing, so a README is never pushed to turn its prose into a table to
pass.

The rule reads every README under a publishable library's `src` directory: a sub-module README,
which documents an entry of `package.json#exports`, and a source-folder README, which documents a
folder no entry is built from. An isomorphic package's shared README, `src/channel/README.md`
beside `./browser/channel` and `./node/channel`, is a sub-module README. A package's own README is
not read.

The bound marks an outlier, not a target. Length alone does not make a README bad: an entry whose
behaviour a reader must know before using it (what fails, what is lost, what leaves the host) can
earn a long README. A README past the bound is reviewed, and then either cut or given a bound of
its own in its project's lint config, with the reason beside it. A bound of its own also stops the
README from growing unnoticed.

The rule does not fix.

### Why?

- **The reference is the point of the page.** A README that runs to several screens hides the
  reference below it.
- **Long READMEs collect what belongs elsewhere.** Option defaults, per-symbol detail and
  walkthroughs repeat what the JSDoc, a guide or `ARCHITECTURE.md` already says, and drift from it.

## Options

| Option          | Type     | Default | Description                                         |
| --------------- | -------- | ------- | --------------------------------------------------- |
| `maxProseWords` | `number` | none    | The most words of prose a README may hold. Required |

Without a positive whole number the rule reports its own configuration on every file it reads.

## Examples

### ❌ Incorrect

With `{ maxProseWords: 800 }`, a sub-module README of 950 words of prose:

**Error**: `This sub-module README holds 950 words of prose, more than the 800 it may hold. Cut what the API reference, ARCHITECTURE.md or a guide already says, and move per-symbol detail into the JSDoc the reference renders. A README whose length is earned gets a bound of its own in the project's lint config, with the reason.`

### ✅ Correct

The same README after review, cut to what the reference does not say, or given a bound of its own:

```typescript
{
  // why: the entry documents an operator's failures, limits and durability, which have no other home
  files: ['src/store/README.md'],
  rules: { 'workspace/lib-submodule-readme-length': ['error', { maxProseWords: 1400 }] },
}
```

## When Not To Use It

When a library's READMEs are not rendered above a generated reference, their length is a matter
for review alone.
