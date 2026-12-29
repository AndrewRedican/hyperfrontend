# CLIs: `cz` and `cl`

[`@hyperfrontend/versioning`](https://www.hyperfrontend.dev/docs/libraries/versioning/) ships two commands through npm's [`bin`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#bin) field: `npx cz` writes a conventional commit, and `npx cl` checks one from a `commit-msg` hook.

Both read a `commit.config.{js,mjs,cjs}` found upward from the working directory, or the file `--config` names. The [author](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#configuration-file) page describes that file.

## `cz`: author a commit

```text
npx cz [--config <path>] [--cwd <path>]
```

| Flag              | Purpose                                                        |
| ----------------- | -------------------------------------------------------------- |
| `--config <path>` | Explicit `commit.config.{js,mjs,cjs}` override                 |
| `--cwd <path>`    | Working directory for config discovery, git ops, scope resolve |

Asks for the type, scope, subject, body, breaking change and issues, previews the message, and runs `git commit` with it. The scope choices come from the staged files, so run `git add` first. The message loses any character outside printable ASCII, and a `"` or `\` is recorded with a backslash before it, as the [git](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#injection-safety-and-its-limits) page explains.

Exit codes:

| Code  | Meaning                                                          |
| ----- | ---------------------------------------------------------------- |
| `0`   | Session committed successfully                                   |
| `1`   | Argv error, config failure, empty staging, or git commit failure |
| `130` | User cancelled the session (SIGINT / Ctrl-C)                     |

## `cl`: validate a commit message

```text
npx cl <commit-msg-path> [--config <path>] [--cwd <path>]
```

Validates the message in the file against the configured ruleset and prints errors (`✖`) and warnings (`⚠`) to stderr. The ruleset is the config file's [`validateRuleset`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/#api-SessionConfig-prop-validateRuleset), or the built-in [conventional preset](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/validate/#rulesets) without one. Run it from a `commit-msg` hook:

```bash
#!/bin/sh
# .git/hooks/commit-msg, or the command a hook manager runs for commit-msg
npx cl "$1"
```

Exit codes:

| Code | Meaning                                                        |
| ---- | -------------------------------------------------------------- |
| `0`  | Every error-level rule passed (warnings do not block)          |
| `1`  | At least one error-level rule failed, or the bin could not run |
