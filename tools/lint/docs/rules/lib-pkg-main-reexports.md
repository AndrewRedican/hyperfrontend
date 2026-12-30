# lib-pkg-main-reexports

Require main entry point to re-export all secondary entry points for barrel topology libraries.

## Rule Details

This rule ensures that publishable packages with barrel topology properly re-export all secondary entry points from their main entry. This prevents APIs from being silently missing when consumers use the main entry point.

It runs on the file the `.` export of the package's manifest names (its `.ts` source). Every other export key, less `./package.json` and the `exclude` option's keys, is reduced to its top-level directory (`./changelog/parse` to `changelog`), and the main entry must hold at least one `export ... from './<directory>...'` for each. Any re-export from the directory counts, named or not.

### Why?

- **API completeness**: Consumers using the main entry (`.`) expect access to the full API
- **Tree-shaking support**: Secondary entry points exist for optimization; main should expose everything
- **Discoverability**: Prevents accidental API omissions when adding new modules

### API Topology Modes

The `topology` option says how the library's API is laid out. Only `barrel`, the default, is checked:

| Topology     | Description                                             | Checked                      |
| ------------ | ------------------------------------------------------- | ---------------------------- |
| `barrel`     | The main entry re-exports every secondary entry         | Yes                          |
| `isomorphic` | Platform-specific entries such as `./browser`, `./node` | No: the rule reports nothing |
| `fragmented` | Independent entry points                                | No: the rule reports nothing |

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

### ✅ Correct (isomorphic topology)

With `topology: 'isomorphic'` the rule checks nothing, so a package with no main entry passes:

**package.json:**

```json
{
  "exports": {
    "./browser": "./src/browser/index.js",
    "./node": "./src/node/index.js",
    "./common": "./src/common/index.js",
    "./package.json": "./package.json"
  }
}
```

## Options

```typescript
interface RuleOptions {
  /**
   * API topology mode; only 'barrel' is checked.
   * @default 'barrel'
   */
  topology?: 'barrel' | 'isomorphic' | 'fragmented'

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

**Isomorphic package:**

```javascript
'workspace/lib-pkg-main-reexports': ['error', { topology: 'isomorphic' }]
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
- **Platform-specific libraries**: Set `isomorphic` topology, which switches the check off for the package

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
