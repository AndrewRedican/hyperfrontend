# no-filler-prose

Report marketing adjectives and self-referential openings in markdown prose.

## Rule Details

An adjective of praise claims a quality without saying what it is: a reader cannot check it, and every library claims it. The property behind the claim can be stated and checked: what a function handles, how fast it runs and on what input, which errors it reports. The rule reports these words and phrases, in any letter case:

```text
best in class        enterprise grade      next-generation    seamless
blazing fast         game changing         powerful           seamlessly
comprehensive        industrial strength   revolutionary      state of the art
cutting edge         intelligent           robust             world class
effortless           effortlessly
```

Where a phrase has several words, a hyphen or any whitespace between them matches, so the hyphenated form and a phrase wrapped over two lines are reported too. The hyphen in `next-generation` is required, so the plain next generation of a key is left alone. A word is matched whole: neither a longer word that begins with it nor a hyphenated compound that contains it is reported. The Permissions Policy term "powerful feature", which names a browser capability behind a grant, is accepted.

The rule also reports a paragraph that opens by describing the text it sits in: "This", then one of module, package, library, entry point, entry, document, README, file, page or section, then one of provides, documents, describes, contains, covers, explains, offers, is a or is an. The heading above already names the subject, so the opening only delays the first fact. Only the opening of a paragraph is read; the same words later in a paragraph are not reported.

Prose is the text of paragraphs, headings, table cells, list items, blockquotes and link text. Code blocks, code spans, HTML, link targets, image descriptions and bare addresses are never read. The rule does not fix, because the property to state instead needs a writer.

## Options

This rule has no options.

## Examples

### ❌ Incorrect

```markdown
This module provides a comprehensive suite of cryptographic helpers.

The library centers around a powerful traversal with intelligent caching.
```

### ✅ Correct

```markdown
Encrypts with AES-GCM and derives keys with PBKDF2, with the same calls in
the browser and in Node.js.

The traversal visits each node once, tracks the objects it has seen, and
caches results for 60 seconds.
```

## When Not To Use It

For marketing copy, or where a listed word is part of a product or project name. A `lint-disable-next-line` directive above the line keeps the rule on elsewhere.
