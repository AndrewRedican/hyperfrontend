# coverage-directories-apart

Keep the coverage directories of a project's targets apart in `project.json`.

## Rule Details

This rule reports a target whose coverage directory is the directory of another target of the same project, lies inside it or holds it.

A target writes coverage when its options name a `coverageDirectory` or when the `@hyperfrontend/workspace:test` executor runs it. Without the option, the executor writes to `coverage/{projectRoot}`. The `test` target is counted in every project, declared or not.

### Why?

- **The executor empties its directory first**: a run starts by deleting its coverage directory, so that the report holds what this run measured and nothing older
- **Targets of one project run at the same time**: the pipeline starts a project's `test` and `e2e` in separate slots, in either order
- **The inner report is lost mid-run**: with `coverage/{projectRoot}/e2e` inside `coverage/{projectRoot}`, a `test` that starts while `e2e` runs deletes the directory `e2e` is about to write to, and `e2e` fails after every one of its tests has passed

## Examples

### ❌ Incorrect

```json
{
  "targets": {
    "test": {},
    "e2e": {
      "executor": "@hyperfrontend/workspace:test",
      "options": { "coverageDirectory": "coverage/{projectRoot}/e2e" }
    }
  }
}
```

```json
{
  "targets": {
    "test": {},
    "e2e": { "executor": "@hyperfrontend/workspace:test" }
  }
}
```

### ✅ Correct

```json
{
  "targets": {
    "test": {},
    "e2e": {
      "executor": "@hyperfrontend/workspace:test",
      "options": { "coverageDirectory": "coverage/e2e/{projectRoot}" }
    }
  }
}
```

## When Not To Use It

If no project runs more than one target through the test executor.

## Related Rules

- [named-input-coverage](./named-input-coverage.md)
