# project-description

Keep a project's description in its `package.json` alone.

## Rule Details

The documentation site, the package cards and npm all read the description in a project's `package.json`. A `description` in the `project.json` beside it is a second copy. Nothing reads that copy, so nothing notices when it drifts, and it ends up describing a package that has moved on.

The rule reports a top-level `description` in a `project.json` whose `package.json` carries a description, and the fix removes it. A project whose `package.json` has no description keeps the one in its `project.json`, because that is its only description.

## Examples

### ❌ Incorrect

```json
{
  "name": "lib-time-utils",
  "description": "Time and date manipulation utilities.",
  "projectType": "library"
}
```

### ✅ Correct

```json
{
  "name": "lib-time-utils",
  "projectType": "library"
}
```

The description lives in `package.json`:

```json
{
  "name": "@hyperfrontend/time-utils",
  "description": "Timers that pause and resume, one interval shared by many subscribers, and a sleep an abort signal can cut short."
}
```

## Related Rules

- [lib-pkg-description](./lib-pkg-description.md) - Holds a publishable library's `package.json` description to the line its README opens with
- [lib-project-metadata](./lib-project-metadata.md)
