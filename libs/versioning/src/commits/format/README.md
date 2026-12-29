# format/

Turns a conventional commit draft into the exact message text that git commit will record, and counts the header's length while the subject is typed.

## Overview

Renders a [`CommitDraft`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/format/#api-CommitDraft) (the partial, in-progress shape of a
[`ConventionalCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-ConventionalCommit)) into the exact message string that will land in
`.git/COMMIT_EDITMSG`. Used by the authoring session's preview step and by
the live 72-character countdown in the subject step.

```mermaid
flowchart LR
    subgraph Input
        CD[CommitDraft]
    end

    subgraph Formatter
        FH[format-header.ts]
        CH[count-header.ts]
        FM[format-message.ts]
    end

    subgraph Output
        HS[header string]
        HL[header length]
        MS[message string]
    end

    CD --> FH --> HS
    CD --> CH --> HL
    CD --> FM --> MS
    FM -.uses.-> FH
    CH -.uses.-> FH
```

## Behavior

- **Missing fields render empty.** Drafts accumulate field-by-field, so the
  formatter tolerates any combination of absent values rather than throwing.
  `formatHeader({ type: 'fix' })` returns `'fix: '`.
- **Multi-scope joins with `,`.** Matches the parser format:
  `scope: ['a', 'b']` → `(a,b)`.
- **Breaking marker precedes the colon.** `breaking: true` adds `!` after
  the (optional) scope: `feat(core)!: subject`.
- **`BREAKING CHANGE:` footer is synthesized** when [`breaking`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/format/#api-CommitDraft-prop-breaking) and
  [`breakingDescription`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/format/#api-CommitDraft-prop-breakingDescription) are set and no existing `BREAKING CHANGE` /
  `BREAKING-CHANGE` footer is present. The synthesized footer goes at the
  top of the footer block.
- **Footer separators are respected verbatim.** `':'` prints as `: `; `' #'`
  prints as ` #` (no injected space).

## Usage

### Render a finished message

```typescript
import { formatCommitMessage } from '@hyperfrontend/versioning/commits/format'

formatCommitMessage({
  type: 'feat',
  scope: ['versioning', 'questions'],
  subject: 'add x',
  breaking: true,
  breakingDescription: 'removed Y',
  footers: [{ key: 'Closes', value: '#1', separator: ':' }],
})
// => 'feat(versioning,questions)!: add x\n\nBREAKING CHANGE: removed Y\nCloses: #1'
```

### Drive a live header countdown

```typescript
import { countHeaderLength } from '@hyperfrontend/versioning/commits/format'

const remaining = 72 - countHeaderLength({ type: 'feat', scope: ['core'] }, userInput)
```

### Edit an existing commit

```typescript
import { parseConventionalCommit } from '@hyperfrontend/versioning'
import { toDraft, formatCommitMessage } from '@hyperfrontend/versioning/commits/format'

const draft = toDraft(parseConventionalCommit('feat: add login'))
formatCommitMessage({ ...draft, subject: 'add sso login' })
// => 'feat: add sso login'
```

## See Also

- [../README.md](../README.md): Parsing primitives that this formatter mirrors
- [../validate/README.md](../validate/README.md): Rule engine that consumes the same draft shape
