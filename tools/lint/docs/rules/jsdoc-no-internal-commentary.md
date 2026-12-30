# jsdoc-no-internal-commentary

Keep maintainer commentary out of a published library's documentation comments.

## Rule Details

The documentation site renders the API reference from the documentation comments of every
published library, so a JSDoc block is published as surely as a README. The rule applies the
vocabulary of [no-internal-commentary](./no-internal-commentary.md) to each `/** … */` block in a
publishable library's `src`, outside specs and test support, and reports a reference to an internal
decision, a plan or phase, an agreement, a working note, a temporary remark, history the reader
never saw, or a statistic of this repository.

Line comments and plain `/* … */` blocks stay in the source and are not read. A `TODO` is left to
[no-todo-comments](https://www.hyperfrontend.dev/docs/libraries/linter/rules/no-todo-comments/).

A phrase that runs across two lines of the comment is reported over the whole comment.

The rule does not fix: the remedy is to state what the code does, or to delete the sentence.

### Why?

- **The reference is a published page.** Its reader has the package, not its plans.
- **The comment outlives the decision.** A comment that names the decision behind the code says
  nothing once the reader asks what the code does.

## Options

None.

## Examples

<!-- lint-disable workspace/no-internal-commentary -- the examples show what the rule reports -->

### ❌ Incorrect

```typescript
/**
 * Applies subject normalisation rules (decision D10): trim edges and strip a trailing full stop.
 */
export function normaliseSubject(subject: string): string
```

**Error**: `"(decision D10)" reads as a reference to an internal decision. Documentation says what the package does and why, not which decision chose it: state the reason as a property of the package, or remove it.`

<!-- lint-enable workspace/no-internal-commentary -->

### ✅ Correct

```typescript
/**
 * Normalises a commit subject: trims its edges and strips a trailing full stop.
 */
export function normaliseSubject(subject: string): string
```

## When Not To Use It

The rule is for code whose comments are published. A comment that only maintainers read belongs in
a line comment.
