/**
 * The `commonjs.cjs` source the parser specs read, and the tree the reference parser builds from it.
 *
 * @module code/__test-utils__/cases/commonjs
 */

/** File name, source text and reference parser tree of this case */
export const COMMONJS = {
  name: 'commonjs.cjs',
  source: `const fs = require('fs')
exports.fs = fs
`,
  tree: `Program 0-41 sourceType="module"
  VariableDeclaration 0-24 kind=const
    VariableDeclarator 6-24
      Identifier 6-8 name="fs"
      CallExpression 11-24
        Identifier 11-18 name="require"
        Literal 19-23 raw="'fs'"
  ExpressionStatement 25-40
    AssignmentExpression 25-40 operator="="
      MemberExpression 25-35
        Identifier 25-32 name="exports"
        Identifier 33-35 name="fs"
      Identifier 38-40 name="fs"
`,
}
