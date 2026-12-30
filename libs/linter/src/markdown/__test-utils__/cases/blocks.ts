/**
 * The `blocks.md` document the Markdown parser specs read, and the tree the reference parser builds from it.
 *
 * @module markdown/__test-utils__/cases/blocks
 */

/** File name, document text and reference parser tree of this case */
export const BLOCKS = {
  name: 'blocks.md',
  source: `# Title ##\x20\x20\x20

Setext
===

## Table of *Contents*\x20\x20

A paragraph\x20\x20
wrapped here.\x20\x20\x20
Third line with trailing spaces\x20\x20\x20

- item one

  \`\`\`ts
  const a = 1
  \`\`\`

- [ ] task
1. ordered

> quoted **bold** _em_ \`code\` [t](u "x") ![a](i) <b>x</b> &amp; \\* ~~gone~~ https://x.y/z [^1] <!-- c --> [ref] [t2][ref]

[^1]: note

| a | b |
| - | :-: |
| c | d |

[ref]: https://example.com "T"

<p align="center">
  <img src="x">
</p>

***

    indented code

\`\`\`\`markdown
\`\`\`
nested
\`\`\`
\`\`\`\`

Last \`line\` here.
`,
  tree: `root 1:1:0-46:1:501
  heading 1:1:0-1:14:13 depth=1
    text 1:3:2-1:8:7 value="Title"
  heading 3:1:15-4:4:25 depth=1
    text 3:1:15-3:7:21 value="Setext"
  heading 6:1:27-6:25:51 depth=2
    text 6:4:30-6:13:39 value="Table of "
    emphasis 6:13:39-6:23:49
      text 6:14:40-6:22:48 value="Contents"
  paragraph 8:1:53-10:35:118
    text 8:1:53-8:12:64 value="A paragraph"
    break 8:12:64-9:1:67
    text 9:1:67-9:14:80 value="wrapped here."
    break 9:14:80-10:1:84
    text 10:1:84-10:32:115 value="Third line with trailing spaces"
  list 12:1:120-18:11:171 ordered=false
    listItem 12:1:120-16:6:159
      paragraph 12:3:122-12:11:130
        text 12:3:122-12:11:130 value="item one"
      code 14:3:134-16:6:159 lang="ts" value="const a = 1"
    listItem 18:1:161-18:11:171 checked=false
      paragraph 18:7:167-18:11:171
        text 18:7:167-18:11:171 value="task"
  list 19:1:172-19:11:182 ordered=true start=1
    listItem 19:1:172-19:11:182
      paragraph 19:4:175-19:11:182
        text 19:4:175-19:11:182 value="ordered"
  blockquote 21:1:184-21:122:305
    paragraph 21:3:186-21:122:305
      text 21:3:186-21:10:193 value="quoted "
      strong 21:10:193-21:18:201
        text 21:12:195-21:16:199 value="bold"
      text 21:18:201-21:19:202 value=" "
      emphasis 21:19:202-21:23:206
        text 21:20:203-21:22:205 value="em"
      text 21:23:206-21:24:207 value=" "
      inlineCode 21:24:207-21:30:213 value="code"
      text 21:30:213-21:31:214 value=" "
      link 21:31:214-21:41:224 url="u" title="x"
        text 21:32:215-21:33:216 value="t"
      text 21:41:224-21:42:225 value=" "
      image 21:42:225-21:49:232 url="i" alt="a"
      text 21:49:232-21:50:233 value=" "
      html 21:50:233-21:53:236 value="<b>"
      text 21:53:236-21:54:237 value="x"
      html 21:54:237-21:58:241 value="</b>"
      text 21:58:241-21:68:251 value=" & * "
      delete 21:68:251-21:76:259
        text 21:70:253-21:74:257 value="gone"
      text 21:76:259-21:77:260 value=" "
      link 21:77:260-21:90:273 url="https://x.y/z"
        text 21:77:260-21:90:273 value="https://x.y/z"
      text 21:90:273-21:91:274 value=" "
      footnoteReference 21:91:274-21:95:278 identifier="1"
      text 21:95:278-21:96:279 value=" "
      html 21:96:279-21:106:289 value="<!-- c -->"
      text 21:106:289-21:107:290 value=" "
      linkReference 21:107:290-21:112:295 identifier="ref"
        text 21:108:291-21:111:294 value="ref"
      text 21:112:295-21:113:296 value=" "
      linkReference 21:113:296-21:122:305 identifier="ref"
        text 21:114:297-21:116:299 value="t2"
  footnoteDefinition 23:1:307-23:11:317 identifier="1"
    paragraph 23:7:313-23:11:317
      text 23:7:313-23:11:317 value="note"
  table 25:1:319-27:10:350 align=[null,"center"]
    tableRow 25:1:319-25:10:328
      tableCell 25:1:319-25:5:323
        text 25:3:321-25:4:322 value="a"
      tableCell 25:5:323-25:10:328
        text 25:7:325-25:8:326 value="b"
    tableRow 27:1:341-27:10:350
      tableCell 27:1:341-27:5:345
        text 27:3:343-27:4:344 value="c"
      tableCell 27:5:345-27:10:350
        text 27:7:347-27:8:348 value="d"
  definition 29:1:352-29:31:382 url="https://example.com" title="T" identifier="ref"
  html 31:1:384-33:5:423 value="<p align=\\"center\\">\\n  <img src=\\"x\\">\\n</p>"
  thematicBreak 35:1:425-35:4:428
  code 37:1:430-37:18:447 value="indented code"
  code 39:1:449-43:5:481 lang="markdown" value="\`\`\`\\nnested\\n\`\`\`"
  paragraph 45:1:483-45:18:500
    text 45:1:483-45:6:488 value="Last "
    inlineCode 45:6:488-45:12:494 value="line"
    text 45:12:494-45:18:500 value=" here."
`,
}
