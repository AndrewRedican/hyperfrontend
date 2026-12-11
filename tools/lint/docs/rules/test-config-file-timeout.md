# test-config-file-timeout

Give every project's `test.config.ts` a `fileTimeout`.

## Rule Details

Node's test runner bounds a test and never a spec file. A file whose tests all passed, but that
left a child process, a listener or a timer behind, never exits, and the run waits for it without
limit. A file whose thread is blocked in a synchronous call (a busy wait, a regular expression that
backtracks, a synchronous child that hangs) cannot even be timed out by its own test's limit,
because that limit is a timer on the same thread. Either way the task ends only at the pipeline's
limit for the whole target, many minutes later, with nothing said about which file or why.

`fileTimeout` in a `TestConfig` ends a spec file's process after the given number of
milliseconds and prints what it still held, or, when the thread did not answer, the last test it
started. The rule reports the default export of a `test.config.ts` that sets none.

The default export is read when it is an object literal, or a `const` initialised with one. These
are left alone, because the rule cannot see what they hold:

- a configuration that spreads another object;
- a configuration built by a call, imported from another module, or assigned after its declaration.

The rule does not fix: the limit is a judgement about the project's slowest spec file. Five
minutes is the workspace's usual value, twenty times what the slowest file of a typical project
takes; a configuration whose files each build and start a service takes more.

### Why?

- **A hang becomes a named failure.** The file is ended, and the report names the handle or the
  test that held it.
- **The limit is where the knowledge is.** The pipeline's limit covers the whole target and must
  leave room for every file; only the project knows how long one file may take.
- **Specs can rely on it.** A case that guards against code that never returns asserts the outcome
  and leaves the hang to this limit, where a ceiling in milliseconds would measure the machine
  (see [no-elapsed-time-ceiling](./no-elapsed-time-ceiling.md)).

## Options

None.

## Examples

### ❌ Incorrect

```typescript
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
}

export default config
```

**Error**: `Give this configuration a 'fileTimeout': Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, holds the run until the task's own limit.`

### ✅ Correct

```typescript
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
```

## Configuration

Enabled from `lint.base.config.ts` for every project's test configuration:

```js
{
  files: ['**/test.config.ts'],
  rules: {
    'workspace/test-config-file-timeout': 'error',
  },
}
```

## Related Rules

- [no-elapsed-time-ceiling](./no-elapsed-time-ceiling.md): the assertion this limit replaces for
  code that might never return
- [coverage-directories-apart](./coverage-directories-apart.md): the other rule about how a
  project's test targets are set up
