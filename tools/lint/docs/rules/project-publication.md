# project-publication

Keep a project's `scope:` tag in step with whether its package publishes.

## Rule Details

Every project is one of three kinds, and its `scope:` tag says which:

| Tag              | `package.json`  | Targets                              | What it is                                                 |
| ---------------- | --------------- | ------------------------------------ | ---------------------------------------------------------- |
| `scope:public`   | not private     | a library with `build` and `publish` | A package npm serves. The documentation site documents it. |
| `scope:reserved` | `private: true` | a library with no `publish`          | A library holding its package name for a later release.    |
| `scope:internal` | `private: true` | no `publish`                         | A project that never leaves the repository.                |

Applications that run on their own carry `scope:standalone`, which constrains their dependencies; they are private like internal projects.

The documentation site documents exactly the `scope:public` libraries, and [docs-site-libraries](./docs-site-libraries.md) holds it to them. A reserved package keeps its README in the repository and gets no page, search entry or sitemap entry until it publishes.

### What the rule reports

| Reported when                                                                                   |
| ----------------------------------------------------------------------------------------------- |
| The `package.json` is not private, and the project is not tagged `scope:public`.                |
| The `package.json` is not private, and the project is not a library with `build` and `publish`. |
| The project is tagged `scope:public`, and its `package.json` is private.                        |
| The `package.json` is private, and the project has a `publish` target.                          |
| The project is tagged `scope:reserved`, and it is not a library.                                |

A `project.json` with no `package.json` beside it has no package, so the rule reads nothing in it.

## Examples

### ❌ Incorrect

A placeholder tagged as if it were published:

```json
{
  "name": "lib-web-worker",
  "projectType": "library",
  "tags": ["type:util", "scope:public"],
  "targets": { "typecheck": {}, "test": {} }
}
```

Its `package.json` is private and it has no `publish` target, so npm never serves it.

### ✅ Correct

```json
{
  "name": "lib-web-worker",
  "projectType": "library",
  "tags": ["type:util", "scope:reserved"],
  "targets": { "typecheck": {}, "test": {} }
}
```

## Related Rules

- [docs-site-libraries](./docs-site-libraries.md)
- [lib-project-metadata](./lib-project-metadata.md)
