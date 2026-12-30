# commits

Reads, checks, writes and attributes commit messages that follow the [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) specification.

## A commit message's life

A message is written by the [author](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/) session, which assembles a draft and renders it with the [formatter](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/format/). It is checked by the [rule engine](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/), the same rules the [`cl`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) command runs from a `commit-msg` hook. At release time it is read back by the [parser](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/parse/) into a [`ConventionalCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-ConventionalCommit), whose type and breaking flag decide the version bump, and the [classifier](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/) decides which project in a monorepo the commit belongs to. The root of this entry re-exports all of them.

## Scope is an array

[`ConventionalCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-ConventionalCommit) carries its scope as a `readonly string[]`, because a header such as `feat(versioning,questions): add filter` names two. A header without parentheses gives `[]`, and one with empty parentheses gives `['']`, so the two stay distinguishable.

## From message to bump

```typescript
import { getSemverBump, isConventionalCommit, parseConventionalCommit } from '@hyperfrontend/versioning/commits'

const message = 'fix(api)!: return a Promise from load'

if (isConventionalCommit(message)) {
  const commit = parseConventionalCommit(message)
  commit.scope // ['api']
  getSemverBump(commit.type, commit.breaking) // 'major'
}
```

[`getSemverBump`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-getSemverBump) answers `'major'` for any breaking commit, `'minor'` for `'feat'`, `'patch'` for `'fix'`, `'security'`, `'perf'` and `'revert'`, and `'none'` for every other type, unknown ones included. Breaking is set by a `!` after the type or scope, or by a `BREAKING CHANGE` or `BREAKING-CHANGE` footer.
