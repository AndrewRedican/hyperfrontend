# helpers

Read what a lint rule needs from a file beyond the syntax tree it is handed, with the same functions the packaged rules use.

They give the tokens and comments around a node, scopes and variables, the properties of a JSON document, line and column positions, globs, a fix merged from several edits, and the parse of another file.

## Usage

```typescript
import { defineRule } from '@hyperfrontend/linter'
import { findVariable, scopeAnalysisOf, scopeOf } from '@hyperfrontend/linter/helpers'

export default defineRule({
  id: 'local/no-shadowed-name',
  language: 'code',
  fixable: false,
  create: (context) => ({
    Identifier(node) {
      if (node.name !== 'name') return
      const scope = scopeOf(scopeAnalysisOf(context), node)
      if (findVariable(scope, 'name') === null) return
      const message = 'Rename the local "name".'
      context.report({ start: node.start, end: node.end, message })
    },
  }),
})
```

Scope analysis is computed once per file and shared by every rule that asks for it, so calling [`scopeAnalysisOf`](https://www.hyperfrontend.dev/docs/libraries/linter/helpers/#api-scopeAnalysisOf) from several listeners costs one analysis.
