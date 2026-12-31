# lib-pkg-main-reexports

Require main entry point to re-export all secondary entry points for barrel topology libraries.

## Rule Details

This rule ensures that publishable packages with barrel topology properly re-export all secondary entry points from their main entry. This prevents APIs from being silently missing when consumers use the main entry point.

It runs on the file the `.` export of the package's manifest names (its `.ts` source). Every other export key, less `./package.json`, the `exclude` option's keys and the platform entries of an isomorphic group, is reduced to its top-level directory (`./changelog/parse` to `changelog`), and the main entry must hold at least one `export ... from './<directory>...'` for each. Any re-export from the directory counts, named or not.

### Why?

- **API completeness**: Consumers using the main entry (`.`) expect access to the full API
- **Tree-shaking support**: Secondary entry points exist for optimization; main should expose everything
- **Discoverability**: Prevents accidental API omissions when adding new modules

### API Topology Modes

The `topology` option says how the library's API is laid out. Only `barrel`, the default, is checked:

| Topology     | Description                                     | Checked                      |
| ------------ | ----------------------------------------------- | ---------------------------- |
| `barrel`     | The main entry re-exports every secondary entry | Yes                          |
| `fragmented` | Independent entry points                        | No: the rule reports nothing |

### Isomorphic groups

The platform entries of an [isomorphic group](./lib-isomorphic-entries.md), the export keys at or below the roots the library's project.json declares in `metadata.isomorphic`, are never expected in the main entry. Each mirrors the others, so one main entry cannot carry them all. A package whose exports are all platform entries has no main entry, and the rule then reports nothing.

## Examples

### ❌ Incorrect (barrel topology)

**package.json:**

```json
{
  "exports": {
    ".": "./src/index.js",
    "./actions": "./src/actions/index.js",
    "./events": "./src/events/index.js",
    "./package.json": "./package.json"
  }
}
```

**src/index.ts:**

```typescript
export { dispatch } from './actions'
// Missing: a re-export from './events'
```

### ✅ Correct (barrel topology)

**package.json:**

```json
{
  "exports": {
    ".": "./src/index.js",
    "./actions": "./src/actions/index.js",
    "./events": "./src/events/index.js",
    "./package.json": "./package.json"
  }
}
```

**src/index.ts:**

```typescript
export { dispatch } from './actions'
export { on, off } from './events'
```

The rule's message suggests `export * from`, but `workspace/no-barrel-star-export` reports a star export in an `index.ts`, so name the exports.

### ✅ Correct (isomorphic group)

With `"metadata": { "isomorphic": [{ "browser": "./browser", "node": "./node" }] }` in project.json, the main entry re-exports `./events` and leaves the platform entries out:

**package.json:**

```json
{
  "exports": {
    ".": "./src/index.js",
    "./events": "./src/events/index.js",
    "./browser": "./src/browser/index.js",
    "./node": "./src/node/index.js",
    "./package.json": "./package.json"
  }
}
```

**src/index.ts:**

```typescript
export { on, off } from './events'
```

## Options

```typescript
interface RuleOptions {
  /**
   * API topology mode; only 'barrel' is checked.
   * @default 'barrel'
   */
  topology?: 'barrel' | 'fragmented'

  /**
   * Export keys never expected in the main entry.
   * @example ['./internal', './testing']
   */
  exclude?: string[]
}
```

### Example Configurations

**Default (barrel):**

```javascript
'workspace/lib-pkg-main-reexports': 'error'
```

**Barrel with exclusions:**

```javascript
'workspace/lib-pkg-main-reexports': [
  'error',
  { topology: 'barrel', exclude: ['./testing', './internal'] }
]
```

**Fragmented (no validation):**

```javascript
'workspace/lib-pkg-main-reexports': ['error', { topology: 'fragmented' }]
```

## When Not To Use It

- **Single entry point libraries**: If your package only has `.` and `./package.json` exports
- **Intentionally fragmented APIs**: When entry points are designed to be independent

## Nested Entry Points

For packages with nested entry points (e.g., `./changelog/parse`), the rule groups by top-level directory. You only need to re-export the top-level module:

**package.json:**

```json
{
  "exports": {
    ".": "./src/index.js",
    "./changelog": "./src/changelog/index.js",
    "./changelog/parse": "./src/changelog/parse/index.js",
    "./changelog/serialize": "./src/changelog/serialize/index.js"
  }
}
```

**src/index.ts (only top-level needed):**

```typescript
export { parseChangelog, serializeChangelog } from './changelog'
```

## Related Rules

- [lib-pkg-exports-exist](./lib-pkg-exports-exist.md)
- [lib-pkg-bundle-entry](./lib-pkg-bundle-entry.md)
- [no-unwanted-barrel-files](./no-unwanted-barrel-files.md)
