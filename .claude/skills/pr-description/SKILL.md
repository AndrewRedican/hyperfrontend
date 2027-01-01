---
name: pr-description
description: Write a pull request's title and description to PR.md by comparing the current branch against main. Use when creating a pull request, writing or revising a PR description, drafting PR copy, or generating PR.md. Takes the why from the conversation that produced the branch and the what from its commits, opens with the value in plain words, states each fact once, and cuts the draft before writing it.
---

# PR Description

The reader has no context and reads top down. The opening tells them what merging does; each section after it owns one kind of fact, so nothing is said twice.

## Paths

| Role     | Path                               |
| -------- | ---------------------------------- |
| Template | `.github/PULL_REQUEST_TEMPLATE.md` |
| Output   | `PR.md` (repo root, untracked)     |

## Gather

1. **The conversation** that produced the branch, and any session it names: the decisions, what forced each, and the evidence that it works. Commits hold only the what.
2. The full commit list. Branches here often carry 50 to 100 commits.

```bash
git log main..HEAD --oneline
git diff main --stat
```

3. A file's diff only where the commits and the stat leave the what unclear: `git diff main -- <path>`.

## Sections

Each fact lives in the one section that owns it.

| Section                              | Owns                                                                                           | Length                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `## Description`                     | The opening, then the decisions a reviewer would question, each with what forced it            | Opening ≤ 3 sentences; ≤ 200 words in all |
| `## Type of Change`                  | The matching emoji labels from the template's list                                             | One line                                  |
| `## Changes Made`                    | Where to look: one bullet per area a reviewer inspects, naming the area and what changed in it | ≤ 8 bullets, one line each                |
| `## Testing`                         | Evidence the change works that a reviewer cannot see in the diff                               | ≤ 4 bullets                               |
| `## Additional Notes`                | What a reviewer or the merger must act on: a deploy order, a follow-up, a known remainder      | Only when there is one                    |
| `## Checklist`, `## CLA Requirement` | The template's text, unchanged                                                                 | As given                                  |
| `## AI Assistance`                   | `Claude was used to write code changes and this PR description under my direct supervision.`   | As given                                  |

**Remove** every other section that has nothing to own, heading and comments with it: Related Issue (no issue in the commits or branch name), Screenshots/Videos (no visual change), and any of the above left empty.

## The Opening

What the repository, its users or its operators gain once this merges, in plain words.

| Rule          | Means                                                                          |
| ------------- | ------------------------------------------------------------------------------ |
| Own words     | Say what changes for someone; never a list of features or commits              |
| No code names | No file, function, route, package or commit type; those belong in Changes Made |
| Stands alone  | A reader who stops here knows what merging does and why it is worth it         |

✓ `Visitors now meet HyperFrontend as three solutions, named and linked the same way on every page, and a shared link shows a card for the page it points to.`
✗ `This branch settles the vocabulary first. Then the surfaces a visitor meets follow from it: header, landing, navigation, footer, feedback, badges…`

## Decisions

Only a decision a reviewer would otherwise question, in one or two sentences: what was chosen and what forced it.

✓ `The routes move to /solutions with no redirects: they went live a day earlier, and keeping both would leave two names for one page.`
✗ `Bumped glob, tried an override, reverted it, then moved the gate.` (activity, not a decision)

Name only what ships; describe internal tracking in plain words.

## Title

Title Case, ≤ 72 characters, no conventional-commit prefix, covering the whole branch. Print it before writing the file: `PR Title: <title>`. It never goes inside `PR.md`.

## Edit Before Writing

Reread the draft as its editor, then cut:

- A fact stated in two sections: keep it where the table says it belongs.
- A sentence the diff already says plainly.
- Activity: what was tried, in what order.
- Any placeholder or template comment still standing.

## Checklist

- [ ] Every decision in the description traces to the conversation
- [ ] The opening is ≤ 3 sentences, in plain words, with no code names, and stands alone
- [ ] No fact appears in two sections
- [ ] The section lengths in the table hold
- [ ] Empty sections removed; no placeholder left
- [ ] Title printed, Title Case, no prefix; not in `PR.md`
