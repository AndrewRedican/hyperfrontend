/**
 * The `edges.md` document the Markdown parser specs read, and the tree the reference parser builds from it.
 *
 * @module markdown/__test-utils__/cases/edges
 */

/** File name, document text and reference parser tree of this case */
export const EDGES = {
  name: 'edges.md',
  source: `# A ##\x20\x20\x20

# B\x20\x20\x20

## C *c*\x20\x20

## D #

#E

---\x20\x20\x20

\`\`\`ts\x20\x20\x20
code
\`\`\`\x20\x20\x20

para line
| h1 | h2 |
| -- | -- |
| a | b |
next

-     five

-

  after blank

- a
lazy
> q
lazy2

1) one
2) two

* x
+ y

Text
***

<div>
raw

<img src="a">

  <!-- lint-disable workspace/x -->

text <!-- inline --> end

[a]

[a]: /u

<https://a.b> <x@y.z> www.ex.com/p. http://ex.com/a_b_ (http://p.q).

~one~ ~~two~~ ~~~three~~~ *a**b* **a*b** _x_y _x_ y

foo\\
bar\x20\x20
baz

\`\` a \` b \`\` \` c \`

&copy; &#65; &#x42; &bogus;

* * *
- - -

![alt *em*](u.png "t")

[^1]: x
    continued

[^1] [^2]
`,
  tree: `root 1:1:0-77:1:567
  heading 1:1:0-1:10:9 depth=1
    text 1:3:2-1:4:3 value="A"
  heading 3:1:11-3:7:17 depth=1
    text 3:3:13-3:4:14 value="B"
  heading 5:1:19-5:11:29 depth=2
    text 5:4:22-5:6:24 value="C "
    emphasis 5:6:24-5:9:27
      text 5:7:25-5:8:26 value="c"
  heading 7:1:31-7:7:37 depth=2
    text 7:4:34-7:5:35 value="D"
  paragraph 9:1:39-9:3:41
    text 9:1:39-9:3:41 value="#E"
  thematicBreak 11:1:43-11:7:49
  code 13:1:51-15:7:71 lang="ts" value="code"
  paragraph 17:1:73-17:10:82
    text 17:1:73-17:10:82 value="para line"
  table 18:1:83-21:5:121 align=[null,null]
    tableRow 18:1:83-18:12:94
      tableCell 18:1:83-18:6:88
        text 18:3:85-18:5:87 value="h1"
      tableCell 18:6:88-18:12:94
        text 18:8:90-18:10:92 value="h2"
    tableRow 20:1:107-20:10:116
      tableCell 20:1:107-20:5:111
        text 20:3:109-20:4:110 value="a"
      tableCell 20:5:111-20:10:116
        text 20:7:113-20:8:114 value="b"
    tableRow 21:1:117-21:5:121
      tableCell 21:1:117-21:5:121
        text 21:1:117-21:5:121 value="next"
  list 23:1:123-25:2:136 ordered=false
    listItem 23:1:123-23:11:133
      code 23:3:125-23:11:133 value="five"
    listItem 25:1:135-25:2:136
  paragraph 27:3:140-27:14:151
    text 27:3:140-27:14:151 value="after blank"
  list 29:1:153-30:5:161 ordered=false
    listItem 29:1:153-30:5:161
      paragraph 29:3:155-30:5:161
        text 29:3:155-30:5:161 value="a\\nlazy"
  blockquote 31:1:162-32:6:171
    paragraph 31:3:164-32:6:171
      text 31:3:164-32:6:171 value="q\\nlazy2"
  list 34:1:173-35:7:186 ordered=true start=1
    listItem 34:1:173-34:7:179
      paragraph 34:4:176-34:7:179
        text 34:4:176-34:7:179 value="one"
    listItem 35:1:180-35:7:186
      paragraph 35:4:183-35:7:186
        text 35:4:183-35:7:186 value="two"
  list 37:1:188-37:4:191 ordered=false
    listItem 37:1:188-37:4:191
      paragraph 37:3:190-37:4:191
        text 37:3:190-37:4:191 value="x"
  list 38:1:192-38:4:195 ordered=false
    listItem 38:1:192-38:4:195
      paragraph 38:3:194-38:4:195
        text 38:3:194-38:4:195 value="y"
  paragraph 40:1:197-40:5:201
    text 40:1:197-40:5:201 value="Text"
  thematicBreak 41:1:202-41:4:205
  html 43:1:207-44:4:216 value="<div>\\nraw"
  html 46:1:218-46:14:231 value="<img src=\\"a\\">"
  html 48:1:233-48:36:268 value="  <!-- lint-disable workspace/x -->"
  paragraph 50:1:270-50:25:294
    text 50:1:270-50:6:275 value="text "
    html 50:6:275-50:21:290 value="<!-- inline -->"
    text 50:21:290-50:25:294 value=" end"
  paragraph 52:1:296-52:4:299
    linkReference 52:1:296-52:4:299 identifier="a"
      text 52:2:297-52:3:298 value="a"
  definition 54:1:301-54:8:308 url="/u" identifier="a"
  paragraph 56:1:310-56:69:378
    link 56:1:310-56:14:323 url="https://a.b"
      text 56:2:311-56:13:322 value="https://a.b"
    text 56:14:323-56:15:324 value=" "
    link 56:15:324-56:22:331 url="mailto:x@y.z"
      text 56:16:325-56:21:330 value="x@y.z"
    text 56:22:331-56:23:332 value=" "
    link 56:23:332-56:35:344 url="http://www.ex.com/p"
      text 56:23:332-56:35:344 value="www.ex.com/p"
    text 56:35:344-56:37:346 value=". "
    link 56:37:346-56:54:363 url="http://ex.com/a_b"
      text 56:37:346-56:54:363 value="http://ex.com/a_b"
    text 56:54:363-56:57:366 value="_ ("
    link 56:57:366-56:67:376 url="http://p.q"
      text 56:57:366-56:67:376 value="http://p.q"
    text 56:67:376-56:69:378 value=")."
  paragraph 58:1:380-58:52:431
    delete 58:1:380-58:6:385
      text 58:2:381-58:5:384 value="one"
    text 58:6:385-58:7:386 value=" "
    delete 58:7:386-58:14:393
      text 58:9:388-58:12:391 value="two"
    text 58:14:393-58:27:406 value=" ~~~three~~~ "
    emphasis 58:27:406-58:33:412
      text 58:28:407-58:32:411 value="a**b"
    text 58:33:412-58:34:413 value=" "
    strong 58:34:413-58:41:420
      text 58:36:415-58:39:418 value="a*b"
    text 58:41:420-58:47:426 value=" _x_y "
    emphasis 58:47:426-58:50:429
      text 58:48:427-58:49:428 value="x"
    text 58:50:429-58:52:431 value=" y"
  paragraph 60:1:433-62:4:447
    text 60:1:433-60:4:436 value="foo"
    break 60:4:436-61:1:438
    text 61:1:438-61:4:441 value="bar"
    break 61:4:441-62:1:444
    text 62:1:444-62:4:447 value="baz"
  paragraph 64:1:449-64:18:466
    inlineCode 64:1:449-64:12:460 value="a \` b"
    text 64:12:460-64:13:461 value=" "
    inlineCode 64:13:461-64:18:466 value="c"
  paragraph 66:1:468-66:28:495
    text 66:1:468-66:28:495 value="© A B &bogus;"
  thematicBreak 68:1:497-68:6:502
  thematicBreak 69:1:503-69:6:508
  paragraph 71:1:510-71:23:532
    image 71:1:510-71:23:532 url="u.png" title="t" alt="alt em"
  footnoteDefinition 73:1:534-74:14:555 identifier="1"
    paragraph 73:7:540-74:14:555
      text 73:7:540-74:14:555 value="x\\ncontinued"
  paragraph 76:1:557-76:10:566
    footnoteReference 76:1:557-76:5:561 identifier="1"
    text 76:5:561-76:10:566 value=" [^2]"
`,
}
