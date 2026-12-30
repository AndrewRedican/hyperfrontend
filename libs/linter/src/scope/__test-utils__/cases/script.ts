/**
 * The `script.ts` source the scope specs read, and the scopes the reference scope manager finds in it.
 *
 * @module scope/__test-utils__/cases/script
 */

/** File name, source text and the scopes the reference scope manager records for this case */
export const SCRIPT = {
  name: 'script.ts',
  source: `var top = 1
top = 2
undeclared = 3
function outer(param = inner) {
  var inner = param
  return arguments
}
const arrowValue = () => top
yield 1
function declared(a = outer): void
for (let i = 0; i < 1; i++) {
  {
    var fromBlock = i
  }
}
`,
  scopes: `S0 global Program 0-242 up=- strict=0
  V top defs=Variable@4 ids=4 t=0 v=1 refs=4,12,133
  V outer defs=FunctionName@44 ids=44 t=0 v=1 refs=167
  V arrowValue defs=Variable@114 ids=114 t=0 v=1 refs=114
  V declared defs=FunctionName@154 ids=154 t=0 v=1 refs=
  V fromBlock defs=Variable@222 ids=222 t=0 v=1 refs=222
  R 4 top w v init=1 we=10 => S0:top
  R 12 top w v init=0 we=18 => S0:top
  R 20 undeclared w v init=0 we=33 => ext
  R 114 arrowValue w v init=1 we=127 => S0:arrowValue
S1 function FunctionDeclaration 35-107 up=0 strict=0
  V arguments defs= ids= t=1 v=1 refs=96
  V param defs=Parameter@50 ids=50 t=0 v=1 refs=50,81
  V inner defs=Variable@73 ids=73 t=0 v=1 refs=73
  R 50 param w v init=1 we=58 => S1:param
  R 58 inner r v init=0 we=- => ext
  R 73 inner w v init=1 we=81 => S1:inner
  R 81 param r v init=0 we=- => S1:param
  R 96 arguments r v init=0 we=- => ext
  T 58
S2 function ArrowFunctionExpression 127-136 up=0 strict=0
  R 133 top r v init=0 we=- => S0:top
  T 133
S3 function TSDeclareFunction 145-179 up=0 strict=0
  V arguments defs= ids= t=1 v=1 refs=
  V a defs=Parameter@163 ids=163 t=0 v=1 refs=163
  R 163 a w v init=1 we=167 => S3:a
  R 167 outer r v init=0 we=- => S0:outer
  T 167
S4 for ForStatement 180-241 up=0 strict=0
  V i defs=Variable@189 ids=189 t=0 v=1 refs=189,196,203,234
  R 189 i w v init=1 we=193 => S4:i
  R 196 i r v init=0 we=- => S4:i
  R 203 i rw v init=0 we=- => S4:i
  T 222
S5 block BlockStatement 208-241 up=4 strict=0
  T 222,234
S6 block BlockStatement 212-239 up=5 strict=0
  R 222 fromBlock w v init=1 we=234 => S0:fromBlock
  R 234 i r v init=0 we=- => S4:i
  T 222,234
`,
}
