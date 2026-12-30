# author

An interactive session that prompts for each part of a conventional commit, previews the message, and by default runs git commit when you accept it.

This is the engine behind the [`cz`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) command; use it directly to embed the session in your own tool or to change its steps.

## How a session runs

A session is an ordered list of steps over one shared, mutable [`SessionContext`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionContext). The default list, [`conventionalPreset`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-conventionalPreset), runs:

1. **resolve-scope** reads the staged files and maps each to the nearest `project.json` or `package.json`; those projects' names become the scope choices, and when only one project is staged, or one contains all the others, it is pre-selected. With nothing staged the session cancels with an error.
2. **type**, **scope**, **subject**, **body**, **breaking** and **issues** prompt for each part of the message. The subject prompt shows a countdown against [`headerMaxLength`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionConfig-prop-headerMaxLength), and the subject loses surrounding whitespace and a trailing full stop.
3. **preview** prints the formatted message with any warnings from the validation ruleset and asks for confirmation. Declining returns to **type** with the draft kept, so each answer can be edited.
4. **commit** passes the message to `git commit`, or to your own [`commitExecutor`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionConfig-prop-commitExecutor).

[`runAuthorSession`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-runAuthorSession) never throws for these outcomes; it returns a [`SessionOutcome`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionOutcome). `'committed'` means every step completed and carries the message; with [`skipCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionConfig-prop-skipCommit) set, that is all it does and git is not touched. `'cancelled'` carries an [`error`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionOutcome-prop-error) for a refusal or a failed commit, and none when the user pressed Ctrl-C.

## Configuration file

[`loadCommitConfig`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-loadCommitConfig) looks for `commit.config.js`, `commit.config.mjs` or `commit.config.cjs` in the working directory and each parent, stopping at a directory that holds `.git` or `pnpm-workspace.yaml`. No file is not an error: every field has a default. The file exports a [`PartialSessionConfig`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-PartialSessionConfig):

```javascript
// commit.config.cjs
module.exports = {
  types: [
    { name: 'feat', description: 'A new feature' },
    { name: 'fix', description: 'A bug fix' },
  ],
  scopeMulti: false,
  scopeOptional: false,
  // Leave fixture projects out of the scope choices
  scopeFilter: ({ path }) => !path.includes('/__fixtures__/'),
  headerMaxLength: 72,
  // Also the ruleset the cl command validates with
  validateRuleset: {
    'type-enum': ['error', { types: ['feat', 'fix'] }],
    'subject-empty': ['error'],
    'header-max-length': ['warn', { maxLength: 72 }],
    'imperative-mood': ['warn'],
  },
}
```

The same [`validateRuleset`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionConfig-prop-validateRuleset) drives the preview's warnings here and the pass or fail of [`cl`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) in a `commit-msg` hook, so a message the session accepts is judged by the same rules afterwards. Without one, both use the [conventional preset](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/).

## Usage

```typescript
import { createAuthorSession, runAuthorSession } from '@hyperfrontend/versioning/commits/author'

const session = createAuthorSession({ config: { skipCommit: true } })
const outcome = await runAuthorSession(session)

if (outcome.status === 'committed') {
  console.log(outcome.message)
} else if (outcome.error) {
  console.error(outcome.error.message)
}
```
