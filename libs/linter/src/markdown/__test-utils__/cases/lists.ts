/**
 * The `lists.md` document the Markdown parser specs read, and the tree the reference parser builds from it.
 *
 * @module markdown/__test-utils__/cases/lists
 */

/** File name, document text and reference parser tree of this case */
export const LISTS = {
  name: 'lists.md',
  source: `- a

b

> - c
>
> d

- [ ] \`code\` x
- [ ] text

* [x] done

- e


- f


`,
  tree: `root 1:1:0-20:1:72
  list 1:1:0-1:4:3 ordered=false
    listItem 1:1:0-1:4:3
      paragraph 1:3:2-1:4:3
        text 1:3:2-1:4:3 value="a"
  paragraph 3:1:5-3:2:6
    text 3:1:5-3:2:6 value="b"
  blockquote 5:1:8-7:4:19
    list 5:3:10-6:2:15 ordered=false
      listItem 5:3:10-5:6:13
        paragraph 5:5:12-5:6:13
          text 5:5:12-5:6:13 value="c"
    paragraph 7:3:18-7:4:19
      text 7:3:18-7:4:19 value="d"
  list 9:1:21-10:11:46 ordered=false
    listItem 9:1:21-9:15:35 checked=false
      paragraph 9:3:23-9:15:35
        inlineCode 9:7:27-9:13:33 value="code"
        text 9:13:33-9:15:35 value=" x"
    listItem 10:1:36-10:11:46 checked=false
      paragraph 10:7:42-10:11:46
        text 10:7:42-10:11:46 value="text"
  list 12:1:48-12:11:58 ordered=false
    listItem 12:1:48-12:11:58 checked=true
      paragraph 12:7:54-12:11:58
        text 12:7:54-12:11:58 value="done"
  list 14:1:60-17:4:69 ordered=false
    listItem 14:1:60-14:4:63
      paragraph 14:3:62-14:4:63
        text 14:3:62-14:4:63 value="e"
    listItem 17:1:66-17:4:69
      paragraph 17:3:68-17:4:69
        text 17:3:68-17:4:69 value="f"
`,
}
