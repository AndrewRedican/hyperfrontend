# no-internal-commentary

Keep maintainer commentary out of package documentation.

## Rule Details

Package documentation is read by people who use the package and have never seen how it was made:
its plans, its discussions, the sessions that wrote it. A sentence that cites an internal decision
by number, promises a phase, records an agreement, narrates the change that produced it, or
justifies a choice with a statistic of this repository tells that reader nothing about the package,
and tells them the page was not written for them.

The rule reads every Markdown file of a project under `libs` or `tools`, except a `CHANGELOG.md`:
paragraphs, headings, table cells, list items, link targets, and the comments inside fenced code.
It reports a phrase of one of these kinds:

| Kind      | Reported, for example                                                                      |
| --------- | ------------------------------------------------------------------------------------------ |
| Decision  | `Decision #38`, `(D8)`, a list item labelled `D15c:`, `Locked per Decision`                |
| Plan      | `Phase 4`, `milestone 3`, `task #12`, `workstream`, `coming soon`, a `Next steps` heading  |
| Agreement | `As agreed`, `we decided`, `the owner's say-so`                                            |
| Agent     | `TODO:` in prose, `handover notes`, `this pull request`, `I have refactored`               |
| Temporary | `At the time of writing`, `empty today`, `being phased out`, `temporary workaround`        |
| History   | `runs exactly as before`, `per the existing flow`, `left over from before`                 |
| Insider   | `Measured on this workspace's`, `in a sample of`, a path into an untracked planning folder |

Inline code and HTML comments are not read: a value in backticks is quoted, not asserted, and an
HTML comment never renders. In fenced code only comments are read, and a `TODO` there is a
placeholder for the reader, so it is left alone.

Each phrase is matched in the construction that makes it internal, never as a bare word: a feature's
next session, a forge owner's request, a change request that has landed, a task the runner retries,
a token not yet verified and a `handOver` call are all ordinary documentation. The rule cannot judge
meaning: an undefined house term, a sentence written from the change's point of view, or a claim
the code does not keep reads like any other prose, and stays the reviewer's to find.

The rule does not fix: the remedy is to state the fact a reader needs, or to delete the sentence.

### Why?

- **The reader cannot follow the reference.** A decision number, a phase or a plan path points at
  material that is not published.
- **It goes stale.** A dated or temporary remark is wrong the day the work it describes is done.
- **It reads as unreviewed.** Working notes in published documentation undermine trust in the rest.

## Options

None.

## Examples

### ❌ Incorrect

```markdown
Each worker runs as a forked child process (Decision #39).
```

**Error**: `"Decision #39" reads as a reference to an internal decision. Documentation says what the package does and why, not which decision chose it: state the reason as a property of the package, or remove it.`

```markdown
The bound sits above the 95th percentile in a sample of nearly a thousand paragraphs.
```

**Error**: `"in a sample of" refers to this repository, its statistics or its planning files, which a reader of the published documentation does not have. Give the reason in the reader's terms.`

### ✅ Correct

```markdown
Each worker runs as a forked child process, one at a time, because parallel workers multiply peak
memory.
```

```markdown
The bound is long enough for a signature with three parameters and short enough to read without
scrolling sideways.
```

## When Not To Use It

The rule is for documentation a package's users read. A document written for the people who plan
the work belongs outside the package.

To keep one passage, put `<!-- lint-disable-next-line workspace/no-internal-commentary -- reason -->`
on the line above it, with the reason.
