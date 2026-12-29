# validate

Checks a parsed conventional commit against a configurable ruleset and returns its warnings and errors, with the semantics of commitlint's conventional config.

The engine has no terminal or git dependency: it takes a [`ConventionalCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/models/#api-ConventionalCommit) or a raw message and returns a [`ValidationResult`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-ValidationResult). The [author](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/) session's preview shows its warnings before you confirm, and the [`cl`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) command fails a `commit-msg` hook on its errors ([CLIs](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/)).

## Rulesets

A [`Ruleset`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-Ruleset) maps a rule name to `[level]` or `[level, options]`, where the level is `'error'`, `'warn'` or `'off'`. A result is [`valid`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-ValidationResult-prop-valid) when no error-level rule reported anything; warnings never make it invalid. A rule set to `'off'` or absent from the ruleset does not run, and **a name the engine does not know is ignored without a word**, so a misspelt rule name silently disables that rule.

[`conventionalPreset`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-conventionalPreset) follows `@commitlint/config-conventional`, with `'security'` added to the types:

| Rule                | Level | Options                                                                                                                                    |
| ------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `type-enum`         | error | [`CONVENTIONAL_TYPES`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-CONVENTIONAL_TYPES)                   |
| `subject-empty`     | error |                                                                                                                                            |
| `header-max-length` | warn  | 72 characters                                                                                                                              |
| `imperative-mood`   | warn  | [`DEFAULT_IMPERATIVE_WORDLIST`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-DEFAULT_IMPERATIVE_WORDLIST) |
| `scope-enum`        | off   |                                                                                                                                            |
| `subject-case`      | off   |                                                                                                                                            |

```typescript
import { conventionalPreset, validateCommitMessage } from '@hyperfrontend/versioning/commits/validate'
import type { Ruleset } from '@hyperfrontend/versioning/commits/validate'

const ruleset: Ruleset = {
  ...conventionalPreset,
  'scope-enum': ['error', { scopes: ['api', 'web'] }],
}

const result = validateCommitMessage('feat(api): added login', ruleset)
result.valid // true: imperative-mood is a warning, not an error
result.warnings
// => [{ level: 'warn', ruleName: 'imperative-mood', message: '...' }]
```

## Rules of your own

[`validateCommitWithRules`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-validateCommitWithRules) takes the rule registry as a third argument. Spread [`BUILT_IN_RULES`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-BUILT_IN_RULES) and add a [`Rule`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-Rule) whose [`check`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#api-Rule-method-check) returns one message per violation, then name it in the ruleset. The [`cl`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) command and the author session know only the built-in rules, so a rule of your own runs only where you call the engine yourself.
