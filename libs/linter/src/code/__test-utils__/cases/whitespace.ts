/**
 * The `whitespace.ts` source the parser specs read, and the tree the reference parser builds from it.
 *
 * @module code/__test-utils__/cases/whitespace
 */

/** File name, source text and reference parser tree of this case */
export const WHITESPACE = {
  name: 'whitespace.ts',
  source: `const\ttab\t=\t1
const\u00a0nbsp = 2
const lineSep = 3\u2028const after = 4
const paraSep = 5\u2029const after2 = 6
const formFeed\u000c= 7
const vtab\u000b= 8
const unicodeName = ñame + $dollar + _under + café
const escaped = Abc + \\u{42}cd + \\u0041bc
const zwj = a\u200db
const space = 9\u3000+ 10
`,
  tree: `Program 0-262 sourceType="module"
  VariableDeclaration 0-13 kind=const
    VariableDeclarator 6-13
      Identifier 6-9 name="tab"
      Literal 12-13 raw="1"
  VariableDeclaration 14-28 kind=const
    VariableDeclarator 20-28
      Identifier 20-24 name="nbsp"
      Literal 27-28 raw="2"
  VariableDeclaration 29-46 kind=const
    VariableDeclarator 35-46
      Identifier 35-42 name="lineSep"
      Literal 45-46 raw="3"
  VariableDeclaration 47-62 kind=const
    VariableDeclarator 53-62
      Identifier 53-58 name="after"
      Literal 61-62 raw="4"
  VariableDeclaration 63-80 kind=const
    VariableDeclarator 69-80
      Identifier 69-76 name="paraSep"
      Literal 79-80 raw="5"
  VariableDeclaration 81-97 kind=const
    VariableDeclarator 87-97
      Identifier 87-93 name="after2"
      Literal 96-97 raw="6"
  VariableDeclaration 98-116 kind=const
    VariableDeclarator 104-116
      Identifier 104-112 name="formFeed"
      Literal 115-116 raw="7"
  VariableDeclaration 117-131 kind=const
    VariableDeclarator 123-131
      Identifier 123-127 name="vtab"
      Literal 130-131 raw="8"
  VariableDeclaration 132-182 kind=const
    VariableDeclarator 138-182
      Identifier 138-149 name="unicodeName"
      BinaryExpression 152-182 operator="+"
        BinaryExpression 152-175 operator="+"
          BinaryExpression 152-166 operator="+"
            Identifier 152-156 name="ñame"
            Identifier 159-166 name="$dollar"
          Identifier 169-175 name="_under"
        Identifier 178-182 name="café"
  VariableDeclaration 183-224 kind=const
    VariableDeclarator 189-224
      Identifier 189-196 name="escaped"
      BinaryExpression 199-224 operator="+"
        BinaryExpression 199-213 operator="+"
          Identifier 199-202 name="Abc"
          Identifier 205-213 name="Bcd"
        Identifier 216-224 name="Abc"
  VariableDeclaration 225-240 kind=const
    VariableDeclarator 231-240
      Identifier 231-234 name="zwj"
      Identifier 237-240 name="a\u200db"
  VariableDeclaration 241-261 kind=const
    VariableDeclarator 247-261
      Identifier 247-252 name="space"
      BinaryExpression 255-261 operator="+"
        Literal 255-256 raw="9"
        Literal 259-261 raw="10"
`,
}
