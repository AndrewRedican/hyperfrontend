# lib-readme-api-inventory

Report the hand-kept copies of the API reference in a README under a publishable library's sources.

## Rule Details

The documentation site renders the API reference of an entry below its README: every export with
its signature and documentation. A README that lists the exports again adds a copy that drifts from
the source. The rule reports these shapes in a README under a publishable library's `src`:

| Shape              | Reported                                                                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------- |
| Inventory heading  | A section titled `API`, `Exports`, `Key Interfaces`, `Factory Functions`, `Entry Points` and the like |
| Heading per export | A heading that is one export's name, such as `` `Queue<T>` `` or `createQueue()`                      |
| Described table    | A table whose columns after the first only describe the export or entry each row opens with           |
| Definition list    | A list whose items each define the export or entry they open with: the name alone, or a colon or dash |
| Roll-call          | A sentence that names five exports, or five of the package's entries, one after another               |
| Copied declaration | A fenced TypeScript block of nothing but the package's own interface and type declarations            |
| Hand count         | A count of five or more of the package's surface, such as "twenty-four exports" or "ten entry points" |

A described table has column titles such as `Purpose`, `Description` or `What it does`. A table
that compares exports along a dimension of its own (what each reader accepts, which steps each
preset runs, what each field expands into) puts facts side by side that the reference spreads over
several pages, so it is documentation, not a copy. In the same way, a list item that opens a
sentence with an export ("`excludedClients` first after the probes") says how the export is used,
and is left alone.

A README of an entry may name the entries nested beneath that entry, which it gathers: the README
of `./core` may say it re-exports `/core/fs` and `/core/path`. A count the same sentence goes on to
enumerate after a colon is checked where it stands, and is left alone too.

A sub-module README is read against the exports of its entry. An isomorphic package's shared README,
`src/channel/README.md` beside `./browser/channel` and `./node/channel`, is read against both. A
source-folder README, under `src` but beside no entry, is read against the whole package.

The rule does not fix.

### Why?

- **The copy drifts.** A list kept by hand misses the next export, and a copied declaration keeps
  the old signature after the source changes.
- **The reference is already on the page.** A reader who wants the list scrolls down to it.

## Options

| Option        | Type     | Default | Description                                                                 |
| ------------- | -------- | ------- | --------------------------------------------------------------------------- |
| `minItems`    | `number` | `3`     | The fewest rows or items naming an export or entry that make an inventory   |
| `minRollCall` | `number` | `5`     | The fewest distinct exports or entries one sentence names before it reports |

## Examples

### ❌ Incorrect

```markdown
| Export                        | Purpose                                   |
| ----------------------------- | ----------------------------------------- |
| [`createShell`](#createShell) | Build a shell handle from a modes map.    |
| [`mountEmbedded`](#mount)     | Mount a feature in an inline container.   |
| [`ShellHandle`](#ShellHandle) | Type of the handle `createShell` returns. |
```

**Error**: ``3 of the 3 rows open with an export (`createShell`, `mountEmbedded`, `ShellHandle`): a hand-kept copy of the API reference the site renders below this README. Remove the list; name an export in prose where the sentence says something about it.``

### ✅ Correct

```markdown
| Reader              | Accepts                                                 |
| ------------------- | ------------------------------------------------------- |
| [`asPort`](#asPort) | Decimal digits from 1 to 65535, with no sign or padding |
| [`asUrl`](#asUrl)   | An absolute `https` URL without credentials             |
| [`asText`](#asText) | Any text that is not empty                              |
```

## When Not To Use It

When a library's READMEs are not rendered beside a generated reference, a list of its exports may
be the only one there is.
