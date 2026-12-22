# Automated Contributors Management

Contributors are recognized by the [All Contributors](https://allcontributors.org) specification, recorded with its CLI, and helped by a workflow that suggests what to credit. Maintainers add every contributor themselves, so nobody needs to ask for credit; what this automation saves is the work of deciding which contribution types to record.

## 🤖 Smart Contribution Type Suggestions

When a maintainer **approves a pull request**, our automated system analyzes the changed files and suggests appropriate contribution types. This makes it easy for maintainers to recognize contributors accurately.

### How It Works

1. **Maintainer approves** a PR (review approval)
2. **GitHub Actions analyzes** the changed files using intelligent heuristics
3. **The workflow posts a comment** with suggested contribution types and the command that records them
4. **Maintainer runs the command** as suggested or with other types, and commits the result

### Detection Heuristics

The system automatically detects contribution types based on file patterns:

| Contribution Type | Detected From             | Example Files                                          |
| ----------------- | ------------------------- | ------------------------------------------------------ |
| **doc**           | Documentation files       | `docs/`, `*.md`, `README`, `CONTRIBUTING`              |
| **code**          | Source code files         | `libs/**/*.ts`, `apps/**/*.tsx`, `plugins/**/*.js`     |
| **test**          | Test files                | `*.test.ts`, `*.spec.js`, `__tests__/`, `*.e2e.*`      |
| **infra**         | CI/CD and infrastructure  | `.github/workflows/`, `.devcontainer/`, `Dockerfile`   |
| **tool**          | Configuration and tooling | `tools/`, `lint.config.ts`, `hf.json`, `tsconfig.json` |
| **design**        | Design and styling        | `*.css`, `*.scss`, `assets/`, `*.svg`, `packages/ui/`  |
| **example**       | Examples and demos        | `apps/demos/`, `examples/`, sample files               |
| **plugin**        | Plugin development        | `plugins/`                                             |

Each file counts toward one type: the first match among doc, test, infra, tool, design, example and plugin, and code only when none of those matched. A spec under `libs/` therefore counts as a test, and a demo's source as an example. The workflow posts a **non-intrusive advisory comment** with:

- Suggested contribution types based on file analysis
- Sample of detected files
- The command that adds the contributor with those types

### Example Comment

When a PR is approved, maintainers receive a comment like this:

```
🏆 Contributor Recognition Suggestion

Based on the files changed in this PR, I suggest recognizing @contributor for:

Suggested types: code (Code contributions), test (Test additions or improvements)

Quick Actions:
npx --yes all-contributors-cli@6.26.1 add contributor code,test
npx hf format --write --files=README.md
```

## Adding a Contributor

From the repository root, name the account and its types, separated by commas without spaces:

```bash
npx --yes all-contributors-cli@6.26.1 add username code,doc
npx hf format --write --files=README.md
git add .all-contributorsrc README.md
git commit -m "docs(hyperfrontend): add @username as a contributor"
```

The CLI reads the name and avatar from the GitHub profile, adds the entry to `.all-contributorsrc` and rewrites the list in `README.md`. Running `add` again for someone already listed adds the new types to their entry.

### Available Contribution Types

Any type the All Contributors specification defines works, for example `code`, `doc`, `bug`, `ideas`, `research`, `review`, `test` or `tool`. The [contributors guide](CONTRIBUTORS_GUIDE.md#recognition-types) lists them all with their emoji.

### Examples

```bash
npx --yes all-contributors-cli@6.26.1 add johndoe code,test
npx --yes all-contributors-cli@6.26.1 add janedoe doc
npx --yes all-contributors-cli@6.26.1 add sponsor financial
```

## Editing an Entry by Hand

Edit `.all-contributorsrc`, then write the list again from it:

```bash
npx --yes all-contributors-cli@6.26.1 generate
npx hf format --write --files=README.md
```

## Permissions

The suggestion workflow has these permissions:

- `contents: read` - To check out the repository
- `pull-requests: write` - To list the PR's files and post the suggestion comment

## Troubleshooting

### No suggestion appeared on a PR

- The workflow runs only when the repository owner approves a PR in a review, so it never runs on the owner's own PRs
- Check the Actions tab for any errors

### The CLI refuses or writes nothing

- Check that `.all-contributorsrc` still parses and that `badgeTemplate` holds no template variables: a template the CLI cannot render fails every command
- Run `npx --yes all-contributors-cli@6.26.1 check` to compare the list with the repository's contributors

## Configuration

- `.github/workflows/contributor-suggest.yml` - Smart contribution type suggestion workflow
- `.all-contributorsrc` - Contributors database, read by the CLI, the contributors badge and the docs site's acknowledgments page

## Benefits of Smart Suggestions

✅ **Accurate Recognition**: File-based heuristics ensure contributors get credit for what they actually changed
✅ **Maintainer Control**: Suggestions are advisory only; maintainer makes the final decision
✅ **Non-Intrusive**: Only triggers on PR approval, not on every PR
✅ **Time-Saving**: No need to manually analyze PR changes
✅ **Transparent**: Shows which files influenced the suggestion
✅ **Flexible**: Easy to override or modify suggested types

---

**Note**: The suggestion system only triggers when repository owners or designated maintainers approve PRs. Anyone else is added with the CLI as above.
