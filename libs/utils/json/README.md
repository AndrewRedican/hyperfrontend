# @hyperfrontend/json-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-json-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-json-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/json-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/json-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/json-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/json-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/json-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/json-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/json-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/json-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/json-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/json-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/json/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/json-utils-validate/hero.gif" alt="A schema and a broken config being typed on the left, and on the right one validate call printing all three violations as a path and keyword-code table, the missing required property reported at the root pointer">
  </a>
</p>

Dependency-free JSON Schema Draft v4 validation that reports every violation in one call, each with a JSON Pointer to the failing value.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/json/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fjson-utils)

## What is @hyperfrontend/json-utils?

@hyperfrontend/json-utils checks data against a JSON Schema Draft v4 schema and returns every problem it finds. It can also infer a starting schema from sample data. A separate parser reads a JSON document into a tree that records where each value sits in the text, so a tool can point at the exact property it objects to.

It is for projects that need Draft v4 and nothing later, such as a service checking its config at startup or an API checking request bodies.

### Key Features

- **[Every violation in one call](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-ValidationError)**: each error names the failing value's JSON Pointer and the keyword that rejected it
- **No code generation**: schemas are read as data, so validation runs under a Content Security Policy without `'unsafe-eval'`
- **[Screening for untrusted regexes](#security-redos-protection)**: an opt-in check rejects a dangerous [`pattern`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-Schema-prop-pattern) before it runs
- **[Schema from a sample](https://www.hyperfrontend.dev/docs/guides/validate-a-config-file-at-startup/)**: infer a starting schema from data you trust, then tighten it by hand
- **[Positions for every node](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-parseJsonSource)**: parse a document, comments and trailing commas included, and get each property's offsets in the text
- **No runtime dependencies**: the published package installs nothing else

### Architecture Highlights

`$ref` resolves inside the schema, against its [`definitions`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-Schema-prop-definitions) or any other `#/` pointer, so a schema that refers to itself validates recursive data such as trees. A reference cycle that consumes no data is reported as an error instead of looping.

## Why Use @hyperfrontend/json-utils?

Ajv is the usual choice. It covers every draft and compiles each schema into JavaScript, which is faster on a hot path. This package interprets Draft v4 instead, for projects that want a small validator with nothing to compile. It collects every error by default, can screen a schema's regexes before running them, and adds schema inference and a positional parser. It does not replace Ajv for later drafts, remote `$ref` or custom formats.

## Installation

```bash
npm install @hyperfrontend/json-utils
```

## Quick Start

```typescript
import { validate } from '@hyperfrontend/json-utils'
import type { Schema } from '@hyperfrontend/json-utils'

const schema: Schema = {
  type: 'object',
  properties: {
    name: { type: 'string', minLength: 1 },
    age: { type: 'integer', minimum: 0 },
    email: { type: 'string', format: 'email' },
  },
  required: ['name', 'email'],
}

validate({ name: 'Alice', email: 'alice@example.com' }, schema)
// { valid: true, errors: [] }

validate({ name: '', age: -5 }, schema).errors
// [
//   { path: '/name', code: 'minLength', message: '...', ... },
//   { path: '/age', code: 'minimum', message: '...', ... },
//   { path: '/', code: 'required', message: 'Missing required property: email', ... },
// ]
```

[`toJsonSchema`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-toJsonSchema) runs the other way. Given several array elements, it requires only the keys that all of them share:

```typescript
import { toJsonSchema } from '@hyperfrontend/json-utils'

toJsonSchema([{ name: 'Alice', admin: true }, { name: 'Bob' }])
// {
//   type: 'array',
//   items: {
//     type: 'object',
//     properties: { name: { type: 'string' }, admin: { type: 'boolean' } },
//     required: ['name'],
//   },
// }
```

## API Overview

[`validate`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-validate) takes a value, a schema and optional [`ValidateOptions`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-ValidateOptions). It returns a [`ValidationResult`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-ValidationResult): a [`valid`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-ValidationResult-prop-valid) flag and a flat list of errors. Each error carries the [JSON Pointer](https://datatracker.ietf.org/doc/html/rfc6901) of the failing value, the keyword that rejected it as [`code`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-ValidationError-prop-code), and a readable message. A missing property is reported at the object that lacks it. Set [`collectAllErrors`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-ValidateOptions-prop-collectAllErrors) to `false` to stop at the first error. [`createValidator`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-createValidator) binds a schema and its options into a function that takes only the data.

The validator implements every Draft v4 validation keyword. The string formats it checks are listed under [`format`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-Schema-prop-format).

[`toJsonSchema`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-toJsonSchema) returns a [`Schema`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-Schema) that describes a sample. [`GenerateOptions`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-GenerateOptions) decide how far the sample is trusted: how array elements are merged, whether observed keys become required, and whether other keys are allowed.

[`parseJsonSource`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-parseJsonSource) returns a [`JsonParseResult`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-JsonParseResult). Its [`root`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-JsonParseResult-prop-root) is a tree of objects, arrays, properties and literals, each with the offsets where it starts and ends. Comments come back with their positions. A malformed document does not throw: the result's [`error`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-JsonParseResult-prop-error) names the problem and the offset where parsing stopped.

Every option, error field and type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-reference).

## Security: ReDoS Protection

A [`pattern`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-Schema-prop-pattern) or [`patternProperties`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-Schema-prop-patternProperties) regex from an untrusted schema can hang the process through catastrophic backtracking, known as [ReDoS](https://owasp.org/www-community/attacks/Regular_expression_Denial_of_Service_-_ReDoS). Screening is off by default. With `safePatterns: true`, each pattern goes through [`checkPatternSafety`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-checkPatternSafety) before a `RegExp` is built, and an unsafe one comes back as a validation error instead of running:

```typescript
import { validate, type Schema } from '@hyperfrontend/json-utils'

const untrusted: Schema = { type: 'string', pattern: '(a+)+' }

const { valid, errors } = validate('aaa', untrusted, { safePatterns: true })
// valid: false
// errors[0].code: 'pattern'
// errors[0].message: 'Unsafe regex pattern: Nested quantifiers detected ...'
```

The built-in check is a heuristic. It catches nested quantifiers, repeated identical alternatives, repeated wildcards and very large repetition bounds, and it misses subtler cases. For untrusted schemas in production, pass a checker function instead, for example one built on [safe-regex2](https://www.npmjs.com/package/safe-regex2):

```typescript
import { validate, type PatternSafetyChecker, type Schema } from '@hyperfrontend/json-utils'
import safeRegex from 'safe-regex2'

const checker: PatternSafetyChecker = (pattern) => ({
  safe: safeRegex(pattern),
  reason: 'Pattern may cause catastrophic backtracking',
})

const schema: Schema = { type: 'string', pattern: '^[a-z]+$' }
validate('hello', schema, { safePatterns: checker })
```

## Limitations

- **Draft v4 only**: keywords added by later drafts, such as const, contains and if-then-else, are not checked
- **No remote `$ref`**: only pointers into the same schema resolve, and one that points at nothing is ignored rather than reported
- **Fixed formats**: custom formats cannot be added, and a [`format`](https://www.hyperfrontend.dev/docs/libraries/utils/json/#api-Schema-prop-format) name the validator does not know passes every string

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-json-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 18   |    ✅     |
| Modern Browsers |    ✅     |
| Web Workers     |    ✅     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

### Output Formats

| Format | File                       | Tree-Shakeable |
| ------ | -------------------------- | :------------: |
| ESM    | `index.mjs`                |       ✅       |
| CJS    | `index.cjs`                |       ❌       |
| IIFE   | `bundle/index.iife.min.js` |       ❌       |
| UMD    | `bundle/index.umd.min.js`  |       ❌       |

### CDN Usage

```html
<!-- unpkg -->
<script src="https://unpkg.com/@hyperfrontend/json-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/json-utils"></script>

<script>
  const { validate, toJsonSchema } = HyperfrontendJsonUtils
</script>
```

**Global variable:** [`HyperfrontendJsonUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/json/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/json.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
