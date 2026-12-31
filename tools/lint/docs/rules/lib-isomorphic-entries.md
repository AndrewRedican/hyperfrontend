# lib-isomorphic-entries

Validate the isomorphic groups a publishable library declares, and require every entry point below a group's roots to have its mirror on every platform.

## Rule Details

A library that offers one API through a separate implementation per runtime declares the platforms in `metadata.isomorphic` of its `project.json`:

```json
{
  "metadata": {
    "isomorphic": [{ "browser": "./browser", "node": "./node" }]
  }
}
```

Each group maps a runtime to the export key its entry points sit at or below: its root. The runtimes are `browser`, `node` and `webWorker`, as `metadata.compatibility` names them. A group names two or more of them, and its roots are distinct siblings in the exports map.

The declaration makes the entry points below the roots mirrored entries. `./browser/channel` and `./node/channel` are one mirrored entry, at any depth below the roots. Its **shared subpath** is the place below the roots' parent: `./channel`, or `.` for the roots themselves. The documentation site documents the mirrored entry under the shared subpath, so no entry point of its own may take that key.

A mirrored entry's exports fall into two kinds:

- **Platform-neutral**: every platform re-exports the same declaration.
- **Isomorphic**: each platform declares the export for itself.

[`lib-isomorphic-exports`](./lib-isomorphic-exports.md) and [`lib-isomorphic-docs`](./lib-isomorphic-docs.md) hold the isomorphic kind to one contract. This rule makes sure the group they read is well formed and complete.

The rule runs on the `project.json` and the `package.json` of a publishable library.

### What the rule reports

| Message              | Reported when                                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------------------------------- |
| `NOT_AN_ARRAY`       | `metadata.isomorphic` is not an array.                                                                          |
| `NOT_A_GROUP`        | A group is not an object, or names fewer than two runtimes.                                                     |
| `unknownRuntime`     | A group names a key other than `browser`, `node` and `webWorker`.                                               |
| `NOT_A_ROOT`         | A root is not an export key below the package root, or holds a `*` pattern or a trailing slash.                 |
| `NOT_SIBLINGS`       | A group's roots have different parents, or one root is given twice.                                             |
| `emptyRoot`          | No export key is a root or sits below it.                                                                       |
| `overlappingRoot`    | A root sits within, or holds, the root of another group, so its entry points would mirror twice.                |
| `missingMirror`      | An export key below one root has no counterpart at the same place below another root.                           |
| `takenSharedSubpath` | An export key is the shared subpath of a mirrored entry.                                                        |
| `missingParityFile`  | The groups make a mirrored entry, and the library has no `src/isomorphic-types.spec.ts` to hold the type proof. |

Nothing here is auto-fixable. Whether a missing mirror should be added or the entry point moved out of the roots is a design decision.

## Examples

### ❌ Incorrect

A browser entry point with no Node.js mirror:

```json
{
  "exports": {
    "./browser": "./src/browser/index.js",
    "./browser/channel": "./src/browser/channel/index.js",
    "./node": "./src/node/index.js",
    "./package.json": "./package.json"
  }
}
```

An entry point on the shared subpath of `./browser/channel` and `./node/channel`:

```json
{
  "exports": {
    "./channel": "./src/channel/index.js",
    "./browser/channel": "./src/browser/channel/index.js",
    "./node/channel": "./src/node/channel/index.js"
  }
}
```

### ✅ Correct

```json
{
  "exports": {
    "./browser": "./src/browser/index.js",
    "./browser/channel": "./src/browser/channel/index.js",
    "./node": "./src/node/index.js",
    "./node/channel": "./src/node/channel/index.js",
    "./package.json": "./package.json"
  }
}
```

A group may sit below the package root. With `{ "browser": "./v3/browser", "node": "./v3/node" }`, the mirrored entry of `./v3/browser/data` and `./v3/node/data` is documented under `./v3/data`.

An entry point outside every root, such as `./common`, belongs to no group. The rule leaves it alone.

## Related Rules

- [lib-isomorphic-exports](./lib-isomorphic-exports.md)
- [lib-isomorphic-docs](./lib-isomorphic-docs.md)
- [lib-project-compatibility](./lib-project-compatibility.md)
