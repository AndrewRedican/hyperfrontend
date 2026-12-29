# format

Turns a conventional commit draft into the exact message text that git commit will record, and counts the header's length while the subject is typed.

A [`CommitDraft`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/format/#api-CommitDraft) is the partial, in-progress shape of a [`ConventionalCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-ConventionalCommit); the [author](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/) session renders one for its preview, its commit and its header countdown.

- **Missing fields render empty.** A draft fills in one field at a time, so the formatter never throws on an absent value: `formatHeader({ type: 'fix' })` returns `'fix: '`.
- **A `BREAKING CHANGE` footer is added** when [`breaking`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/format/#api-CommitDraft-prop-breaking) and [`breakingDescription`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/format/#api-CommitDraft-prop-breakingDescription) are set and the draft has no such footer yet. It goes first among the footers.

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

### Edit an existing commit

```typescript
import { parseConventionalCommit } from '@hyperfrontend/versioning'
import { toDraft, formatCommitMessage } from '@hyperfrontend/versioning/commits/format'

const draft = toDraft(parseConventionalCommit('feat: add login'))
formatCommitMessage({ ...draft, subject: 'add sso login' })
// => 'feat: add sso login'
```
