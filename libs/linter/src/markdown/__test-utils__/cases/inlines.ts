/**
 * The `inlines.md` document the Markdown parser specs read, and the tree the reference parser builds from it.
 *
 * @module markdown/__test-utils__/cases/inlines
 */

/** File name, document text and reference parser tree of this case */
export const INLINES = {
  name: 'inlines.md',
  source: `\\\\ \\a \\* \\\\\\
line &#0; &#x110000; &#128512; &#x1F600; &zzzz; &#; &amp

\`\` \`\` \` \` \`a
b\` \`unclosed

<https://a.b/?x=1> <mailto:a@b.c> <a@b.cd> <notascheme> <a-b:x>
<span class="x">t</span> <br/> <!---> <!-- c --> <?x?> <!A b> <![CDATA[y]]> </span> <1>

[link](u "double") [l2](u 'single') [l3](u (paren)) [l4](<u v> "t") [l5]() [l6]( u
"t" ) [bad](u "unclosed) [bad2](u (x(y)) [bad3](a b) ![img *a* \`c\`](i "t")
[outer [inner](i) rest](o) [![alt](i)](l) [full][ref] [collapsed][] [ref] ![iref][ref] ![icol][] ![ishort]
[missing][nope] [nope] [^undefined] [^1] [a[b]] [a\\]b]

[ref]: <https://example.com/x y> 'T'
[collapsed]: /c
"not a definition"
[icol]: /i (paren title)
[ishort]: /s
[next]:
/next-line
[titled]: /t
"title on next line"
[broken]: /b extra
[^1]: note

*em* **strong** ***both*** _u_ __uu__ *a *b* c* **a *b* c** *a **b** c* ~~a *b* c~~
foo*bar*baz foo_bar_baz _foo_bar snake_case_word *(x)* a * b * c **
~x~ ~~y~~ ~~~z~~~ ~a~~b~~c~ *x**y* **x*y**
line\x20\x20
break\\
end\\
trailing\x20\x20

https://a.b/c&amp; https://a.b/(c) www.a.b)x hhttps://x.y www.a_b.c www.a.b_c https://a.b. ahttps://a.b
a@b.c. x@y-.com q@z.co- 1@2.c/d me@a.b,c
[e](u&amp;v "t&copy;") [sp][sp] <a href=x>t</a> <b c="unclosed> <d e=> <@x.y> <br x/> <a _b:c.d-e='f' g = "h"> </1> http:// y [esc](u\\)v "t\\"q") [t2](<u>)

[ctl]: /a\u0001b

[sp]: /s "t"
[a\\]b]: /x
[p]: /a(b)c

[a[b]: /y

[q]: /a)b

[u]: /x "unclosed

[no close

</a x> <z q="never
`,
  tree: `root 1:1:0-54:1:1414
  paragraph 1:1:0-2:57:69
    text 1:1:0-1:12:11 value="\\\\ \\\\a * \\\\"
    break 1:12:11-2:1:13
    text 2:1:13-2:57:69 value="line \ufffd \ufffd 😀 😀 &zzzz; &#; &amp"
  paragraph 4:1:71-5:13:96
    inlineCode 4:1:71-4:6:76 value=" "
    text 4:6:76-4:7:77 value=" "
    inlineCode 4:7:77-4:10:80 value=" "
    text 4:10:80-4:11:81 value=" "
    inlineCode 4:11:81-5:3:86 value="a\\nb"
    text 5:3:86-5:13:96 value=" \`unclosed"
  paragraph 7:1:98-8:88:249
    link 7:1:98-7:19:116 url="https://a.b/?x=1"
      text 7:2:99-7:18:115 value="https://a.b/?x=1"
    text 7:19:116-7:20:117 value=" "
    link 7:20:117-7:34:131 url="mailto:a@b.c"
      text 7:21:118-7:33:130 value="mailto:a@b.c"
    text 7:34:131-7:35:132 value=" "
    link 7:35:132-7:43:140 url="mailto:a@b.cd"
      text 7:36:133-7:42:139 value="a@b.cd"
    text 7:43:140-7:44:141 value=" "
    html 7:44:141-7:56:153 value="<notascheme>"
    text 7:56:153-7:57:154 value=" "
    link 7:57:154-7:64:161 url="a-b:x"
      text 7:58:155-7:63:160 value="a-b:x"
    text 7:64:161-8:1:162 value="\\n"
    html 8:1:162-8:17:178 value="<span class=\\"x\\">"
    text 8:17:178-8:18:179 value="t"
    html 8:18:179-8:25:186 value="</span>"
    text 8:25:186-8:26:187 value=" "
    html 8:26:187-8:31:192 value="<br/>"
    text 8:31:192-8:32:193 value=" "
    html 8:32:193-8:38:199 value="<!--->"
    text 8:38:199-8:39:200 value=" "
    html 8:39:200-8:49:210 value="<!-- c -->"
    text 8:49:210-8:50:211 value=" "
    html 8:50:211-8:55:216 value="<?x?>"
    text 8:55:216-8:56:217 value=" "
    html 8:56:217-8:62:223 value="<!A b>"
    text 8:62:223-8:63:224 value=" "
    html 8:63:224-8:76:237 value="<![CDATA[y]]>"
    text 8:76:237-8:77:238 value=" "
    html 8:77:238-8:84:245 value="</span>"
    text 8:84:245-8:88:249 value=" <1>"
  paragraph 10:1:251-13:55:570
    link 10:1:251-10:19:269 url="u" title="double"
      text 10:2:252-10:6:256 value="link"
    text 10:19:269-10:20:270 value=" "
    link 10:20:270-10:36:286 url="u" title="single"
      text 10:21:271-10:23:273 value="l2"
    text 10:36:286-10:37:287 value=" "
    link 10:37:287-10:52:302 url="u" title="paren"
      text 10:38:288-10:40:290 value="l3"
    text 10:52:302-10:53:303 value=" "
    link 10:53:303-10:68:318 url="u v" title="t"
      text 10:54:304-10:56:306 value="l4"
    text 10:68:318-10:69:319 value=" "
    link 10:69:319-10:75:325 url=""
      text 10:70:320-10:72:322 value="l5"
    text 10:75:325-10:76:326 value=" "
    link 10:76:326-11:6:339 url="u" title="t"
      text 10:77:327-10:79:329 value="l6"
    text 11:6:339-11:26:359 value=" [bad](u \\"unclosed) "
    link 11:26:359-11:41:374 url="u" title="x(y"
      text 11:27:360-11:31:364 value="bad2"
    text 11:41:374-11:54:387 value=" [bad3](a b) "
    image 11:54:387-11:75:408 url="i" title="t" alt="img a c"
    text 11:75:408-12:8:416 value="\\n[outer "
    link 12:8:416-12:18:426 url="i"
      text 12:9:417-12:14:422 value="inner"
    text 12:18:426-12:28:436 value=" rest](o) "
    link 12:28:436-12:42:450 url="l"
      image 12:29:437-12:38:446 url="i" alt="alt"
    text 12:42:450-12:43:451 value=" "
    linkReference 12:43:451-12:54:462 identifier="ref"
      text 12:44:452-12:48:456 value="full"
    text 12:54:462-12:55:463 value=" "
    linkReference 12:55:463-12:68:476 identifier="collapsed"
      text 12:56:464-12:65:473 value="collapsed"
    text 12:68:476-12:69:477 value=" "
    linkReference 12:69:477-12:74:482 identifier="ref"
      text 12:70:478-12:73:481 value="ref"
    text 12:74:482-12:75:483 value=" "
    imageReference 12:75:483-12:87:495 alt="iref" identifier="ref"
    text 12:87:495-12:88:496 value=" "
    imageReference 12:88:496-12:97:505 alt="icol" identifier="icol"
    text 12:97:505-12:98:506 value=" "
    imageReference 12:98:506-12:107:515 alt="ishort" identifier="ishort"
    text 12:107:515-13:37:552 value="\\n[missing][nope] [nope] [^undefined] "
    footnoteReference 13:37:552-13:41:556 identifier="1"
    text 13:41:556-13:49:564 value=" [a[b]] "
    linkReference 13:49:564-13:55:570 identifier="a\\\\]b"
      text 13:50:565-13:54:569 value="a]b"
  definition 15:1:572-15:37:608 url="https://example.com/x y" title="T" identifier="ref"
  definition 16:1:609-17:19:643 url="/c" title="not a definition" identifier="collapsed"
  definition 18:1:644-18:25:668 url="/i" title="paren title" identifier="icol"
  definition 19:1:669-19:13:681 url="/s" identifier="ishort"
  definition 20:1:682-21:11:700 url="/next-line" identifier="next"
  definition 22:1:701-23:21:734 url="/t" title="title on next line" identifier="titled"
  paragraph 24:1:735-24:19:753
    text 24:1:735-24:19:753 value="[broken]: /b extra"
  footnoteDefinition 25:1:754-25:11:764 identifier="1"
    paragraph 25:7:760-25:11:764
      text 25:7:760-25:11:764 value="note"
  paragraph 27:1:766-33:11:990
    emphasis 27:1:766-27:5:770
      text 27:2:767-27:4:769 value="em"
    text 27:5:770-27:6:771 value=" "
    strong 27:6:771-27:16:781
      text 27:8:773-27:14:779 value="strong"
    text 27:16:781-27:17:782 value=" "
    emphasis 27:17:782-27:27:792
      strong 27:18:783-27:26:791
        text 27:20:785-27:24:789 value="both"
    text 27:27:792-27:28:793 value=" "
    emphasis 27:28:793-27:31:796
      text 27:29:794-27:30:795 value="u"
    text 27:31:796-27:32:797 value=" "
    strong 27:32:797-27:38:803
      text 27:34:799-27:36:801 value="uu"
    text 27:38:803-27:39:804 value=" "
    emphasis 27:39:804-27:48:813
      text 27:40:805-27:42:807 value="a "
      emphasis 27:42:807-27:45:810
        text 27:43:808-27:44:809 value="b"
      text 27:45:810-27:47:812 value=" c"
    text 27:48:813-27:49:814 value=" "
    strong 27:49:814-27:60:825
      text 27:51:816-27:53:818 value="a "
      emphasis 27:53:818-27:56:821
        text 27:54:819-27:55:820 value="b"
      text 27:56:821-27:58:823 value=" c"
    text 27:60:825-27:61:826 value=" "
    emphasis 27:61:826-27:72:837
      text 27:62:827-27:64:829 value="a "
      strong 27:64:829-27:69:834
        text 27:66:831-27:67:832 value="b"
      text 27:69:834-27:71:836 value=" c"
    text 27:72:837-27:73:838 value=" "
    delete 27:73:838-27:84:849
      text 27:75:840-27:77:842 value="a "
      emphasis 27:77:842-27:80:845
        text 27:78:843-27:79:844 value="b"
      text 27:80:845-27:82:847 value=" c"
    text 27:84:849-28:4:853 value="\\nfoo"
    emphasis 28:4:853-28:9:858
      text 28:5:854-28:8:857 value="bar"
    text 28:9:858-28:50:899 value="baz foo_bar_baz _foo_bar snake_case_word "
    emphasis 28:50:899-28:55:904
      text 28:51:900-28:54:903 value="(x)"
    text 28:55:904-29:1:918 value=" a * b * c **\\n"
    delete 29:1:918-29:4:921
      text 29:2:919-29:3:920 value="x"
    text 29:4:921-29:5:922 value=" "
    delete 29:5:922-29:10:927
      text 29:7:924-29:8:925 value="y"
    text 29:10:927-29:19:936 value=" ~~~z~~~ "
    delete 29:19:936-29:28:945
      text 29:20:937-29:21:938 value="a"
      delete 29:21:938-29:26:943
        text 29:23:940-29:24:941 value="b"
      text 29:26:943-29:27:944 value="c"
    text 29:28:945-29:29:946 value=" "
    emphasis 29:29:946-29:35:952
      text 29:30:947-29:34:951 value="x**y"
    text 29:35:952-29:36:953 value=" "
    strong 29:36:953-29:43:960
      text 29:38:955-29:41:958 value="x*y"
    text 29:43:960-30:5:965 value="\\nline"
    break 30:5:965-31:1:968
    text 31:1:968-31:6:973 value="break"
    break 31:6:973-32:1:975
    text 32:1:975-32:4:978 value="end"
    break 32:4:978-33:1:980
    text 33:1:980-33:9:988 value="trailing"
  paragraph 35:1:992-37:155:1291
    link 35:1:992-35:14:1005 url="https://a.b/c"
      text 35:1:992-35:14:1005 value="https://a.b/c"
    text 35:14:1005-35:20:1011 value="& "
    link 35:20:1011-35:35:1026 url="https://a.b/(c)"
      text 35:20:1011-35:35:1026 value="https://a.b/(c)"
    text 35:35:1026-35:36:1027 value=" "
    link 35:36:1027-35:45:1036 url="http://www.a.b)x"
      text 35:36:1027-35:45:1036 value="www.a.b)x"
    text 35:45:1036-35:79:1070 value=" hhttps://x.y www.a_b.c www.a.b_c "
    link 35:79:1070-35:90:1081 url="https://a.b"
      text 35:79:1070-35:90:1081 value="https://a.b"
    text 35:90:1081-36:1:1096 value=". ahttps://a.b\\n"
    link 36:1:1096-36:6:1101 url="mailto:a@b.c"
      text 36:1:1096-36:6:1101 value="a@b.c"
    text 36:6:1101-36:8:1103 value=". "
    link 36:8:1103-36:16:1111 url="mailto:x@y-.com"
      text 36:8:1103-36:16:1111 value="x@y-.com"
    text 36:16:1111-36:25:1120 value=" q@z.co- "
    link 36:25:1120-36:30:1125 url="mailto:1@2.c"
      text 36:25:1120-36:30:1125 value="1@2.c"
    text 36:30:1125-36:33:1128 value="/d "
    link 36:33:1128-36:39:1134 url="mailto:me@a.b"
      text 36:33:1128-36:39:1134 value="me@a.b"
    text 36:39:1134-37:1:1137 value=",c\\n"
    link 37:1:1137-37:23:1159 url="u&v" title="t©"
      text 37:2:1138-37:3:1139 value="e"
    text 37:23:1159-37:24:1160 value=" "
    linkReference 37:24:1160-37:32:1168 identifier="sp"
      text 37:25:1161-37:27:1163 value="sp"
    text 37:32:1168-37:33:1169 value=" "
    html 37:33:1169-37:43:1179 value="<a href=x>"
    text 37:43:1179-37:44:1180 value="t"
    html 37:44:1180-37:48:1184 value="</a>"
    text 37:48:1184-37:79:1215 value=" <b c=\\"unclosed> <d e=> <@x.y> "
    html 37:79:1215-37:86:1222 value="<br x/>"
    text 37:86:1222-37:87:1223 value=" "
    html 37:87:1223-37:111:1247 value="<a _b:c.d-e='f' g = \\"h\\">"
    text 37:111:1247-37:127:1263 value=" </1> http:// y "
    link 37:127:1263-37:145:1281 url="u)v" title="t\\"q"
      text 37:128:1264-37:131:1267 value="esc"
    text 37:145:1281-37:146:1282 value=" "
    link 37:146:1282-37:155:1291 url="u"
      text 37:147:1283-37:149:1285 value="t2"
  paragraph 39:1:1293-39:12:1304
    text 39:1:1293-39:12:1304 value="[ctl]: /a\\u0001b"
  definition 41:1:1306-41:13:1318 url="/s" title="t" identifier="sp"
  definition 42:1:1319-42:11:1329 url="/x" identifier="a\\\\]b"
  definition 43:1:1330-43:12:1341 url="/a(b)c" identifier="p"
  paragraph 45:1:1343-45:10:1352
    text 45:1:1343-45:10:1352 value="[a[b]: /y"
  paragraph 47:1:1354-47:10:1363
    text 47:1:1354-47:10:1363 value="[q]: /a)b"
  paragraph 49:1:1365-49:18:1382
    text 49:1:1365-49:18:1382 value="[u]: /x \\"unclosed"
  paragraph 51:1:1384-51:10:1393
    text 51:1:1384-51:10:1393 value="[no close"
  paragraph 53:1:1395-53:19:1413
    text 53:1:1395-53:19:1413 value="</a x> <z q=\\"never"
`,
}
