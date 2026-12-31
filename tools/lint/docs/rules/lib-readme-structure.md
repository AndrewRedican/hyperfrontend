# lib-readme-structure

Ensure publishable library README.md files have required structure and sections.

## Rule Details

This rule validates that README.md files in publishable libraries follow the standard hyperfrontend documentation structure. It checks for:

### Title

- Must be in format `# @hyperfrontend/<package-name>`

### Badges Block

Must include the following badges in a centered paragraph block:

| Badge          | Image                                                                            |
| -------------- | -------------------------------------------------------------------------------- |
| Build          | `https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=<project>`    |
| Coverage       | `https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=<project>` |
| npm version    | `https://stats.hyperfrontend.dev/v1/badges/<package>/version.svg`                |
| Size           | `https://stats.hyperfrontend.dev/v1/badges/<package>/size.svg`                   |
| Contributors   | `https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg`          |
| License        | `https://stats.hyperfrontend.dev/v1/badges/<package>/license.svg`                |
| npm downloads  | `https://stats.hyperfrontend.dev/v1/badges/<package>/downloads.svg`              |
| GitHub stars   | `https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg`                 |
| Node version   | `https://stats.hyperfrontend.dev/v1/badges/<package>/node.svg`                   |
| Tree-shakeable | `https://stats.hyperfrontend.dev/v1/badges/<package>/tree-shaking.svg`           |

A tooling package (one listed in `TOOLING_PACKAGES` in `tools/package/src/readme/badges.ts`) brings a command line or a build with it, so its block carries one more badge after those ten, what an install writes to disk for the package itself:

| Badge         | Image                                                              |
| ------------- | ------------------------------------------------------------------ |
| Unpacked size | `https://stats.hyperfrontend.dev/v1/badges/<package>/unpacked.svg` |

The badge in any other README is reported: `The Unpacked size badge is not among the badges this package's README carries`.

An isomorphic package, one whose project.json declares at least one well-formed group in `metadata.isomorphic` (see [lib-isomorphic-entries](./lib-isomorphic-entries.md)), closes its block on one more badge, linked nowhere. A package counts once any of its entry points is isomorphic:

| Badge      | Image                                                                |
| ---------- | -------------------------------------------------------------------- |
| Isomorphic | `https://stats.hyperfrontend.dev/v1/badges/<package>/isomorphic.svg` |

The badge in the README of a package that declares no isomorphic entry points is reported: `The Isomorphic badge is not among the badges this package's README carries`. The statistics service marks the packages its `isomorphic` list names, which [statistics-packages](./statistics-packages.md) keeps in step with the same declaration.

The badges are the ones `tools/package/src/readme/badges.ts` describes, which the generator writes. A build or coverage badge must name the README's own project, and a package badge the README's own package, so a block copied from another README, or a rename that missed a badge, is reported: `The npm version badge names @hyperfrontend/other; this README's package is @hyperfrontend/utils`.

### Short Description

A short descriptive paragraph must appear after the badges block.

### Links Line

The opening, between the description and the first `##` heading, must hold one line of links to
the package's pages on the documentation site:

```markdown
👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/<slug>/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/<slug>/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=<url-encoded package name>)
```

The rule computes the line and requires it exactly, so it never leads somewhere else:

- `<slug>` is the project's path under `libs/`, which is how the site addresses a library:
  `nexus` for `libs/nexus`, `utils/list` for `libs/utils/list`.
- The package name comes from `package.json`. It is URL-encoded as the site's own filter
  controls encode it (`%40hyperfrontend%2Fnexus`). A link shared from the site and a link written
  in a README are therefore the same URL.
- A package with an `ARCHITECTURE.md` beside its README ends the line with
  `· [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/<slug>/architecture/)`.
  A package without one must not link it, because the site has no page there.

The guides link addresses a filter, not a list of guide slugs. A package with no guides yet still
gets a working link, and the filtered page has a deliberate empty state that invites a guide
request. Guides written later appear from the already-published README without another release.

The links are text, not badges. An image link fails when the image is blocked or slow behind a
registry's proxy. A screen reader then hears alt text instead of a destination. The badge rows
above already report the package's state; this line gives directions.

`tools/package/src/readme/links.ts` writes the line, for this rule and for the `make-publishable`
generator alike.

The fix writes the line. It replaces the run of lines in the opening that start with `👉`,
including the `• 👉 See [**documentation**](…)` lines of the earlier convention, or inserts the
line after the description when there is none.

The check is skipped for a project with no `package.json` name, since there is no filter to link
(`lib-pkg-fields` requires the field). It is also skipped for a library outside `libs/`, which has
no page on the site.

### Required Sections (in order)

1. **What is @hyperfrontend/<name>?** - Library description
   - Must include a **Key Features** subsection, whose list is checked in full (see below)
   - May include an **Architecture Highlights** subsection; it is optional
2. **Why Use @hyperfrontend/<name>?** - Value proposition
3. **Installation** - Installation instructions
4. **Quick Start** - Quick start guide
5. **API Overview** - API documentation
6. **Compatibility** - Platform/environment compatibility

**Architecture Highlights** is optional on purpose. A package whose internals hold nothing a
consumer needs to know should not be made to invent an architecture story to satisfy a
linter, and an invented one is worse than none.

### Key Features

The documentation site renders this list as the package's feature summary: it reads each bold
label as the feature's name and the text after it as the reason the feature matters. The rule
holds the list to that shape.

| Check              | Requirement                                                          | Message                                   |
| ------------------ | -------------------------------------------------------------------- | ----------------------------------------- |
| Flat list          | Every line is a `-` or `*` bullet at column zero, or an HTML comment | `keyFeaturesNotAList`                     |
| Bold label         | Every bullet opens with `- **Label**`                                | `keyFeatureMissingLabel`                  |
| Explanation        | Something follows the label                                          | `keyFeatureMissingDescription`            |
| Label length       | The label is at most 48 characters                                   | `keyFeatureLabelTooLong`                  |
| Explanation length | The explanation is at least 20 characters                            | `keyFeatureDescriptionTooShort`           |
| List length        | The list holds between 3 and 12 features                             | `keyFeaturesTooFew`, `keyFeaturesTooMany` |

Each of these reports points at the line it is about, so the editor lands on the bullet rather
than on the top of the file.

A lead-in paragraph, a nested bullet, a table or a fenced block has nowhere to render, so none
of them may sit in the section; a fenced block is reported once rather than once per line
inside it. An HTML comment is left alone, since a README parks an asset note inside the list
the note belongs to.

The explanation may be introduced by a colon or a dash, or may continue the label as a clause:
`- **Value picker** for cyclical iteration` reads better than the same sentence with
punctuation forced into the middle of it, and both leave the reader the same explanation.

The bounds are loose on purpose: they catch a list that has stopped being a summary, not one
that is merely long.

### Why?

- **Consistency**: All libraries should have the same documentation structure
- **Discoverability**: Standard badges help users quickly assess library quality
- **Completeness**: Required sections ensure comprehensive documentation
- **Onboarding**: Consistent structure makes it easier for contributors to understand and update docs

## Examples

### ❌ Incorrect

The links of the earlier convention, and an architecture link for a package with no
`ARCHITECTURE.md`. The fix rewrites both as the one line:

```markdown
• 👉 See [**documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/)

• 👉 See [**guides & tutorials**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Futils)
```

```markdown
👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Futils) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/utils/architecture/)
```

Missing title format:

```markdown
# My Library

...
```

Missing badges block:

```markdown
# @hyperfrontend/utils

No badges here.

## What is @hyperfrontend/utils?

...
```

Missing required sections:

```markdown
# @hyperfrontend/utils

<p align="center">
  ...badges...
</p>

Description.

## Installation

npm install
```

Sections out of order:

```markdown
# @hyperfrontend/utils

...

## Installation

npm install

## What is @hyperfrontend/utils?

Should come before Installation.
```

A Key Features section that is not a flat list of labelled features:

```markdown
### Key Features

This package gives you:

- **Fast** - it is fast
- Works everywhere the platform works
- **Everything this package does for you and then some more** - explained here
  - and a detail hanging off the bullet above

| Feature | Why |
| ------- | --- |
```

Every line here draws a report: the lead-in paragraph and the two table lines are not bullets,
`Fast` is explained in ten characters, the second bullet carries no label, the third wears a
sentence as its label, and the detail hanging off it is nested.

### ✅ Correct

```markdown
# @hyperfrontend/utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <a href="LICENSE">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/...">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

Utility functions for common operations.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Futils)

## What is @hyperfrontend/utils?

Description of the library.

### Key Features

- **Feature One** - Description of feature one and what it does for you
- **Feature Two** - Description of feature two and what it does for you
- **Feature Three**: Description of feature three and what it does for you

### Architecture Highlights

Built on functional composition with dependency injection.

## Why Use @hyperfrontend/utils?

Value proposition and use cases.

## Installation

\`\`\`bash
npm install @hyperfrontend/utils
\`\`\`

## Quick Start

\`\`\`typescript
import { utility } from '@hyperfrontend/utils'
\`\`\`

## API Overview

### Main Functions

- **`utility()`** - Does something useful

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 18   |    ✅     |
| Modern Browsers |    ✅     |
| Web Workers     |    ✅     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |
```

A README that has no architecture worth stating leaves the **Architecture Highlights** section
out entirely and still passes.

## When Not To Use It

- If you have a different README structure standard
- For non-publishable libraries or applications
- For workspace-internal libraries that don't need public documentation

## Related Rules

- [lib-project-metadata](./lib-project-metadata.md)
- [lib-project-bundle-config](./lib-project-bundle-config.md)
- [lib-pkg-fields](./lib-pkg-fields.md)
