# HyperFrontend Documentation Site

Next.js documentation site for the HyperFrontend framework, deployed at [hyperfrontend.dev](https://hyperfrontend.dev).

---

## Quick Start

```bash
# Run all commands from the app directory (scripts resolve against its package.json)
cd apps/docs-site

# Install dependencies (self-contained node_modules; required once)
npm install

# Generate documentation content
npm run generate

# Build for production
npm run build

# Start the production server (http://localhost:3000)
npm run start
```

A production server on `localhost` draws the pipeline, downloads and size pages without their
figures, and the demos never connect: the services behind them answer only the origins the
deployed site is served from. To review the site with all of it working, serve it through the
preview, which relays those services on the site's own port:

```bash
npm run preview                      # dev server, http://localhost:3200/
npm run preview -- --demos           # also relays the deployed demos, each on a port of the review's
npm run preview -- --built --demos   # builds a static export for the review and serves it as the edge does
npm run preview -- list              # the reviews running, by name
npm run preview -- stop <name>       # stops one of them
```

A **built review** is the deployment's `next build`, exported to its own directory under
`tmp/docs-preview/`. It names the review's origin as canonical, and it carries no analytics
unless `--analytics-test-id` builds in a `G-HFTEST` test ID.
It is served with the export's `_headers` rules, as the edge serves the deployed site.
Several reviews run side by side on their own ports (`--port`, `--name`). The
[docs-site-preview skill](../../.claude/skills/docs-site-preview/SKILL.md) lists every option
and the relays' safety rules.

### Troubleshooting Local Development

Run the commands from `apps/docs-site`, not the repo root — `npm run` resolves
scripts against the current directory's `package.json`. If the server behaves
unexpectedly, rebuild before starting:

```bash
npm run build && npm run start
```

---

## Architecture Overview

The docs-site is a **Next.js 15 App Router** application with Tailwind CSS. Content is generated from source files across the monorepo at build time.

```
apps/docs-site/
├── .generated/              # Auto-generated content (gitignored)
│   ├── api/                 # TypeDoc JSON for each library
│   ├── docs/                # Extracted README.md and ARCHITECTURE.md
│   └── manifest.json        # Library metadata and generation status
├── data/
│   ├── first-party/         # Committed ledger of the registry fetches the project's own infrastructure made
│   ├── npm-downloads/       # Committed daily npm download history (NDJSON per package)
│   └── npm-releases/        # Committed publication time of every published version
├── scripts/
│   ├── generate-docs.ts     # Content generation pipeline
│   ├── refresh-first-party.ts    # Extends data/first-party from the run records, the hosting provider and the statistics service, on demand
│   ├── refresh-npm-downloads.ts  # Extends data/npm-downloads and data/npm-releases from the statistics service, on demand or in a production build
│   ├── validate-links.ts    # Build-time link validation
│   └── validate-metadata.ts # Build-time check of every rendered page's metadata
├── src/
│   ├── app/                 # Next.js App Router pages
│   ├── components/          # React components
│   │   ├── api-reference/   # TypeDoc JSON rendering components
│   │   ├── mermaid-diagram.tsx
│   │   ├── library-doc-page.tsx
│   │   └── ...
│   └── lib/                 # Utilities
│       ├── docs-loader.ts   # Content loading functions
│       ├── markdown.ts      # Markdown → HTML conversion
│       └── mermaid-utils.ts # Mermaid extraction
└── public/                  # Static assets
```

---

## Content Generation Pipeline

Documentation is automatically extracted from the monorepo via `npm run generate`:

Two kinds of source feed it. Package documentation (`README.md`, `ARCHITECTURE.md`, API
types) is read out of the libraries, because a package owns the description of itself.
Authored long-form documentation lives here instead, under `content/`:

```text
content/
  articles/      one markdown file per article, frontmatter-classified
  guides/        one directory per guide, guide.md + meta.json
```

That is the whole answer to where a new article or a new guide goes. Editorial content
is a consumer of the packages, so it never lives inside a publishable project: a change
under `content/` affects this site and nothing else.

### What Gets Generated

| Content Type          | Source                                    | Output                                                   |
| --------------------- | ----------------------------------------- | -------------------------------------------------------- |
| **API Reference**     | TypeScript source files                   | `.generated/api/{lib}/api.json`                          |
| **README**            | `libs/*/README.md`, `plugins/*/README.md` | `.generated/docs/{lib}/readme.md`                        |
| **Architecture**      | `libs/*/ARCHITECTURE.md`                  | `.generated/docs/{lib}/architecture.md`                  |
| **Root Architecture** | `ARCHITECTURE.md`                         | `.generated/docs/architecture.md`                        |
| **Contributing**      | `CONTRIBUTING.md`                         | `.generated/docs/contributing.md`                        |
| **Guides**            | `content/guides/{slug}/`                  | `.generated/guides/{slug}/guide.md`, `guides/index.json` |
| **Search index**      | Everything above + articles + navigation  | `public/search-index.json`                               |

Pages read a package's `README.md` and `ARCHITECTURE.md`, and the root documents, straight from source through the same link transform (`src/lib/document-links.ts`), so `next dev` shows an edit at once. The copies under `.generated/docs/` feed the search index. The API reference and guides render from their generated output: a JSDoc change needs `npm run generate`, and a guide change needs `npm run generate:guides`.

### Entry Point Discovery

Entry points for TypeDoc are **automatically discovered** from each library's `package.json` exports field:

```json
// libs/cryptography/package.json
{
  "exports": {
    "./browser": "./src/browser/index.js",
    "./node": "./src/node/index.js"
  }
}
// → Discovers: src/browser/index.ts, src/node/index.ts
```

No hardcoded configuration needed — add exports to `package.json` and the docs pipeline will pick them up.

### Link Transformation

Links in markdown content are automatically transformed for the docs site:

| Pattern                      | Transformation          |
| ---------------------------- | ----------------------- |
| `./README.md`                | `/`                     |
| `./ARCHITECTURE.md`          | `/docs/architecture`    |
| `libs/nexus/ARCHITECTURE.md` | `/docs/libraries/nexus` |
| `roadmap/*.md`               | GitHub blob URL         |

### Guides (Guide Units)

Guides are editorial content owned by this site, not by the packages they describe. A
guide unit is a directory `content/guides/<slug>/` holding `guide.md` plus `meta.json`
(schema: `scripts/generate-guides.types.ts`). A guide may explain
`@hyperfrontend/features`, use its APIs, and link to its reference pages without living
inside that package: association is declared in `meta.json` via `packages`, whose first
entry is the package the guide is primarily about and whose remaining entries let a
cross-cutting guide name every package it involves. Every entry must be a documented
package or the build fails. Nothing about a guide belongs in a publishable project tree,
so editing one cannot mark a library changed for CI, versioning, or publishing.

Slugs are global and flat: the directory name is the URL. Grouping folders are
deliberately absent, because `meta.json` already carries the taxonomy the site filters
and sorts on.

`prerequisites.knowledge` entries are authored sentences, so they render through
`markdownToInlineHtml`: an entry may carry a link or a code span, and nothing else. The
rest of `meta.json` stays plain text.

The compiler
(`scripts/generate-guides.ts`) validates metadata, resolves every
`<!-- snippet: region -->` placeholder from `// ref: [guide:<slug>/<region>] start|end`
marker regions inside the shipped source named by `verification.source` (plus optional
`snippetSources`), and fails the build on any malformed unit, dangling placeholder,
orphaned region, or slug collision.

Two verification lanes, both stated on the page so a reader knows what a code block is
worth:

| Lane       | Meaning                                                                                                                                     | `meta.json` requires                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `demo`     | Snippets are extracted from source that ships and runs for its own reasons (a demo app, the docs-site gallery), so they cannot silently rot | `source` (+ optional `snippetSources`) |
| `authored` | Code is written in the guide and was executed against a published package while writing                                                     | `verifiedAgainst`, `verifiedOn`        |

No test files exist to back documentation. The `authored` lane records the package
version and the date the examples were run, and the page renders both, so drift is
visible rather than hidden. Guide examples are never verified by adding specs to the
repository.

Outputs: `.generated/guides/<slug>/guide.md` (rendered at `/docs/guides/<slug>`),
`.generated/guides/index.json`, and a public machine-readable copy at
`/guides/index.json`. Library pages surface their guides from that index; there is no
hand-maintained guide registry.

#### One filtered destination, many entry points

`/docs/guides/` is the only guides destination, and both of its facets live in the query
string: `?package=<npm package name>` and `?type=<tutorial|how-to|troubleshooting|recipe>`.
The semantics are defined once in [src/lib/guide-filters.ts](src/lib/guide-filters.ts) and
every consumer goes through it: the index page's own controls, the landing page's learning
cards, each library page's guides link, and `getGuidesForPackage`, which library pages use
to list a package's guides. There is no second filtering implementation and no
package-to-guide table: association comes from each unit's `meta.json` `packages`, and the
selectable package list comes from the documentation manifest, so a package with no guides
yet is still a valid, shareable filter.

Published package READMEs link the same URL
(`https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2F<name>`), enforced
by the `lib-readme-structure` ESLint rule against `package.json`'s `name`. Because the link
addresses a filter rather than guide slugs, it is correct before a package has any guides
and begins surfacing them the moment they ship, with no README change.

A filtered view with no results is a deliberate empty state, not an error: it names the
package and offers a prefilled guide request against the `guide_request.yml` issue form
(`src/lib/guide-request.ts`), using GitHub's own field-prefill query parameters. A populated
view carries the same request as a quieter secondary action.

Fast authoring loop (skips TypeDoc):

```bash
npm run generate:guides
```

### Search index

`scripts/generate-search-index.ts` compiles a deterministic omni-search index (libraries,
API symbols, submodules, guides, articles, architecture pages, and their section anchors)
into `public/search-index.json`. The serialized shape is the contract in
`src/lib/search/search-contract.ts`; the client (`src/components/search/search-dialog.tsx`,
Ctrl/Cmd+K) fetches it lazily and searches it with `src/lib/search/search-engine.ts`:
every query word must match, by whole word, word start, or inside a word of four letters or
more. Results come in groups: packages, guides, pages, sections, API. A package leads when its
keywords name the query; an exact symbol name no package claims leads with the symbol.
`src/lib/search/search-benchmark.ts` holds the benchmark queries.
`src/lib/search/search-relevance.spec.ts` checks them against a frozen slice of the index, and
`scripts/search-benchmark.ts` against the generated one, as `npm run validate-search` in every build. The producer is replaceable: a future
`@hyperfrontend/indexer` can emit the same contract without touching the consumer.
Section anchors reproduce the page's own id algorithm (`src/lib/slug.ts`), so every
search destination resolves.

### Machine-readable documentation

Every page rendered from a markdown source publishes that source at its own URL: append
`.md` to the page route (`/docs/libraries/features` becomes `/docs/libraries/features.md`).
`src/lib/document-sources.ts` collects the corpus from what already exists (the docs
manifest, the sidebar tree, the compiled guide corpus, the article directory, the
republished workspace documents), and `scripts/generate-machine-readable.ts` writes the
files into `public/` during `npm run generate`. Both representations are rendered from the
same string, so they cannot drift.

`.txt` was rejected as the extension: Next's static export already writes each route's
React Server Component payload to `<route>.txt`. Files are emitted as static assets rather
than route handlers because the site deploys as a static export, where an asset is copied
to the output and served by path with no routing table involved. Nothing is committed:
`public/**/*.md` and `public/llms.txt` are generated, and the emitter clears them before
each run so a withdrawn document stops being served.

What a published file carries:

- the document body, after the same badge stripping, link rewriting, and comment removal
  the HTML page applies, so nothing the page withholds appears in the Markdown;
- on a package page or a secondary entry point, the API reference the page renders from
  the package's TypeDoc bundle, written by `src/lib/api-markdown.ts` as headings, fenced
  declarations and tables: a package with several entry points is grouped by entry point
  and documents each declaration once, under the most specific entry point that exports
  it; an entry point with a reference but no README publishes a counterpart too;
- every site link resolved to an absolute URL, pointing at the `.md` counterpart where one
  exists, so an agent following links stays inside the corpus;
- a footer naming the canonical page, the file itself, and `/llms.txt`.

Pages written in TSX have no markdown source and get no counterpart. `/docs/contributing`
is the case worth remembering: the workspace has a CONTRIBUTING.md, but that page is
hand-written and says something shorter, so publishing the file there would hand a reader
a different document from the one they were looking at.

The catalogues (the guides, the articles, the libraries and the utilities) are drawn from data,
as the downloads page is, so [src/lib/catalogue-documents.ts](src/lib/catalogue-documents.ts)
writes each counterpart from the list its page shows. Each catalogue's title and description are
declared once, in [src/lib/catalogues.ts](src/lib/catalogues.ts), for its page and its counterpart.

### Package changelogs

Every published package's `CHANGELOG.md` is rendered at `/docs/libraries/<slug>/releases`
(utilities under `/docs/libraries/utils/<segment>/releases`; the segment is `releases` because
`changelog` is already an entry point of `@hyperfrontend/versioning`) by `src/lib/changelog.ts`,
which parses the file the versioning flow writes (`src/lib/changelog-parse.ts`) at build
time. The file stays the one source of truth: nothing about a release is stored anywhere
else, and the page is a reading of it. In the browser the page asks the npm registry, once,
what it serves as `latest`; when that is newer than the newest release listed, a notice says
a release has been published that this build does not describe yet.

### npm download history

`/docs/downloads`, the download pills on package pages, and the ecosystem badge on the landing
page read a committed dataset under `data/npm-downloads/`: one newline-delimited JSON file per
published package, one line per UTC day, plus a `manifest.json` recording the newest day npm
had counted and when the dataset was last refreshed. A local build or a pull request's build
never reaches the network; it is a function of the committed files. The build that is deployed
is the one exception, described under [Deployment](#deployment): it first extends the committed
history with the days counted since, so the published pages start from a current history
without a commit for every day.

The site never asks npm for download counts itself. The statistics service
(`apps/statistics`) collects npm's counts on a schedule, holds the whole history and answers
`GET /v1/downloads`. The site reads it in two places. In the browser, the downloads page asks
for the days counted since the page was built, and for the trailing days npm may still revise
(`REVALIDATION_DAYS` in `src/lib/npm-downloads/model.ts`), and lays them over the built figures
(`src/components/downloads/downloads-explorer.tsx`). The answer states each package's total; when a
package on the page still adds up to something else, an older day has been corrected, and the
page asks once for the whole history. When the service cannot be reached the page keeps the
figures it was built with. On the command line, the refresh extends the committed
dataset from the same answer:

```bash
npm run refresh-downloads            # or, from the root: npx hf run docs-site:refresh-downloads
```

The refresh (`src/lib/npm-downloads/extend.ts`) makes one request, for the whole history and
not only for the days since the stored frontier: npm reports a day it has not processed yet as
zero and fills it in later, sometimes more than a week later, so an old day can change too. It
validates the whole answer before anything is written; lays each published package's answered
days over its stored ones, refusing a result that would leave a hole; and commits the run
transactionally or not at all. Commit the changed files under `data/npm-downloads/` with the refresh. The service's
origin is `STATISTICS_ORIGIN` in `src/lib/site.ts`; set `NEXT_PUBLIC_STATISTICS_ORIGIN` to
point a local site, or a local refresh, at a service running somewhere else.

The same refresh extends `data/npm-releases/releases.ndjson`, the publication time of every
version, from the service's `GET /v1/releases`. The page marks releases on its charts from that
file and reads what each version changed from the package's changelog. A refresh that cannot
read the publication history says so and leaves the file as committed.

`data/first-party/` is a ledger of the fetches the project's own infrastructure made: pipeline
installs, hosted demo containers starting, each version's size being measured. The page sets it
against npm's counts as an optional layer and never subtracts it from them. Extend it by hand
and commit the result:

```bash
npm run refresh-first-party -- --dry-run   # read every source and say what would be added
npm run refresh-first-party                # or, from the root: npx hf run docs-site:refresh-first-party
```

The collector (`scripts/refresh-first-party.ts`) reads the run-state service, the statistics
service and, through the `railway` command line when it is logged in, the hosting provider's
deployment list. A source that cannot be read is skipped and keeps the coverage it had. The
ledger is append-only, so a second run adds nothing twice. What each source's record implies is
in `src/lib/first-party/rules.ts`, and the page's Markdown counterpart states the method to
readers.

`public/llms.txt` follows the [llms.txt convention](https://llmstxt.org): an H1, a summary,
and link sections pointing at the `.md` files. Secondary entry points are left out of it on
purpose; there are 172 of them, listing them would blow the context budget the convention
exists to protect, and each is reachable under the same `.md` rule anyway. `llms-full.txt`
is deliberately not published: it would be a second, larger copy of the whole corpus with
nothing in it that the per-document files do not already serve.

Each page advertises its counterpart through `alternates.types` in its metadata, as
`<link rel="alternate" type="text/markdown">`. The files are served as
`text/plain; charset=utf-8`: browsers download `text/markdown` instead of showing it, and plain
text reads correctly in every consumer. `next.config.js` states the type for the local server
and [src/lib/edge-headers.ts](src/lib/edge-headers.ts) for the deployed site, and a spec holds
the two equal.

### Document companion

`src/components/document/document-shell.tsx` wraps every long-form document: package pages,
architecture documents, secondary entry points, guides, articles, and the republished
workspace documents all go through it, and `markdown-doc-page.tsx` composes it with the
markdown renderer for the pages whose body is one file.

The companion holds the document index and the document-level actions. Sections come from
`extractMarkdownSections` in `src/lib/slug.ts`, run on the same string the page is rendered
from, so index entries carry the anchor ids the page assigns. A document with fewer than
three sections gets the actions without an index. API reference sections are represented by
one entry rather than by every exported symbol: a package can export hundreds, and the
reference has its own filter.

It is a floating column from `DOC_INDEX_BREAKPOINT` (1400px, the `rail` screen) up, and a
disclosure above the document below it. Three columns are not squeezed into a tablet: the
docs shell is capped at `max-w-7xl`, so a third column comes out of the document's own
width rather than being added beside it.

The actions all act on the published `.md` file. Copy fetches it rather than reassembling
the document from the DOM, so the clipboard gets documentation and not chrome. The ChatGPT
and Claude handoffs pass the file's URL and a one-sentence instruction, never the document
itself: both destinations pre-fill a composer from a `q` parameter and leave the reader to
send it (Claude stopped auto-submitting in October 2025 after prompt-injection research),
long URLs are truncated along the way, and a link the model fetches stays current while a
pasted copy goes stale. Neither link carries anything about the reader.

The fit assessment's decision record uses the same shell for its index, but offers no
Markdown counterpart and no handoff: it is composed from answers held in the reader's
browser, so there is no public address to hand anyone. Its own save control keeps the icons
and chrome from `src/components/document/document-icons.tsx`, so the two surfaces read as
one pattern.

### Articles taxonomy and feed

Article frontmatter stays flat quoted scalars; list-valued fields are comma-separated
inside one quoted value (`tags`, `packages`, `related`), plus scalar `category` and
`updated`. The loader (`src/lib/articles.ts`) parses lists; unknown related slugs fail
the static build. Articles are served as an Atom feed at `/feed.xml`
(`src/lib/feed.ts` + `src/app/feed.xml/route.ts`), advertised via the layout's
`alternates.types`.

### Sharing

One share implementation serves every reader-facing page: `src/lib/share.ts` composes the
canonical URL and share text, `src/components/share/share-menu.tsx` renders the control, and
`src/components/share/share-icons.tsx` holds the destination brand marks as inline SVG so a
handful of icons costs no dependency and no extra request. Articles, how-to guides, and
tutorials mount the same component with their own title and page line, so the experience does
not depend on which kind of page the reader is on. Every mark is decorative and paired with a
visible label.

---

## Libraries Documented

The site documents exactly the publishable libraries: the projects tagged `scope:public`, whose
`package.json` is not private and whose `project.json` has `build` and `publish` targets. The
`LIBRARIES` arrays in [src/lib/content.ts](src/lib/content.ts) and
[scripts/generate-docs.ts](scripts/generate-docs.ts) list them. Two lint rules hold that list
to the workspace:

- [`workspace/docs-site-libraries`](../../tools/lint/docs/rules/docs-site-libraries.md) reports
  a publishable library the site leaves out. It also reports any package the site names that
  npm does not serve: in those arrays, in the ecosystem hierarchy, in the navigation, or on a
  library page.
- [`workspace/project-publication`](../../tools/lint/docs/rules/project-publication.md) keeps
  each project's `scope:` tag in step with whether its package publishes.

A reserved package (`scope:reserved`) holds its name for a later release. It keeps its README
in the repository and gets no page, search entry, sitemap entry or `llms.txt` line until it
publishes.

Everything a page states about a package comes from that package's own manifests, through the
generated documentation manifest: its description, version, licence, compatibility and outputs.
[scripts/package-facts.ts](scripts/package-facts.ts) reads them, so a page cannot fall behind a
release.

---

## Adding a New Library

1. **Add entry to `LIBRARIES` array** in [scripts/generate-docs.ts](scripts/generate-docs.ts):

   ```typescript
   {
     name: 'My Library',
     packageName: '@hyperfrontend/my-library',
     slug: 'my-library',
     srcPath: 'libs/my-library',
     category: 'core',
   }
   ```

2. **Create page** under `src/app/docs/libraries/*/page.tsx`:

   ```tsx
   import { LibraryDocPage } from '@/components/library-doc-page'

   export default function MyLibraryPage() {
     return <LibraryDocPage title="My Library" packageName="@hyperfrontend/my-library" slug="my-library" category="core" />
   }
   ```

3. **Add to navigation** in [src/components/sidebar.tsx](src/components/sidebar.tsx)

4. **Ensure `package.json` has exports** — entry points are auto-discovered

---

## Mermaid Diagrams

Mermaid diagrams in README.md and ARCHITECTURE.md files are rendered client-side:

1. `extractMermaidBlocks()` extracts diagram code during server rendering
2. Placeholder divs are inserted in the HTML
3. `<MermaidDiagram>` component renders diagrams on the client

The mermaid library is initialized with a custom theme matching the site's design.

---

## Code Blocks

Every fenced code block is drawn in one of two widths, decided at render time from its text: **compact** (half the document column, on columns wide enough to halve) when the longest line is 52 characters or fewer and the block has at most 6 lines, **full** otherwise. The rule lives in [src/lib/code-layout.ts](src/lib/code-layout.ts) and the widths in [src/styles/globals.css](src/styles/globals.css); a `CodeBlock` component takes a `layout` prop for the same choice.

An author overrides the classification from the fence, after the language:

````markdown
```bash layout=full
npm install @hyperfrontend/features
```
````

`layout=compact` works the same way. A wide line never widens the page: a block is capped at its column and scrolls sideways inside itself, on every surface. The `codeblock-line-width` lint rule warns, separately, about lines that would read better one entry per line.

---

## Key Components

| Component        | Purpose                                                       |
| ---------------- | ------------------------------------------------------------- |
| `LibraryDocPage` | Main library documentation layout with README + API reference |
| `ApiReference`   | Renders TypeDoc JSON with search/filter                       |
| `ReadmeContent`  | Renders markdown HTML with mermaid diagram injection          |
| `MermaidDiagram` | Client-side mermaid rendering                                 |
| `Sidebar`        | Navigation tree                                               |
| `Breadcrumb`     | Page location indicator                                       |

### API Reference Components

| Component                 | Purpose                                               |
| ------------------------- | ----------------------------------------------------- |
| `api-search-filter.tsx`   | Search input and type filter toggles                  |
| `function-signature.tsx`  | Function/method display                               |
| `type-definition.tsx`     | Interface/type alias display                          |
| `module-grouped-view.tsx` | Module-grouped API display for multi-entry-point libs |
| `copy-button.tsx`         | Copy-to-clipboard functionality                       |

---

## Build Process

```bash
npm run build
```

This runs:

1. `npm run generate` — Generate TypeDoc and extract markdown
2. `npm run validate-links` — Check for broken internal links
3. `npm run validate-search` — Hold the generated search index to the benchmark (see [Search index](#search-index))
4. `next build` — Build the Next.js application
5. `npm run validate-metadata` — Hold every rendered page's metadata to the standard (see [Page metadata](#page-metadata))
6. `npm run finish-export` — In a deployment's build, make the export what a release takes (see [Build Output](#build-output))

### Link Validation

The `validate-links.ts` script scans `.generated/**`, workspace-root `*.md`, `libs/**/*.md`,
and `content/**` (articles) during build and fails on broken internal links. Site-absolute
asset links resolve against `public/` as well as `src/app` routes.

---

## URL Structure

| URL Pattern                     | Content                       |
| ------------------------------- | ----------------------------- |
| `/`                             | Landing page                  |
| `/docs`                         | Getting Started               |
| `/docs/quick-start`             | Quick Start guide             |
| `/docs/core-concepts`           | Core Concepts                 |
| `/docs/guides`                  | Guides index (problem-first)  |
| `/docs/guides/?package={pkg}`   | Guides filtered to a package  |
| `/docs/guides/?type={type}`     | Guides filtered to a type     |
| `/docs/guides/{slug}`           | One compiled guide            |
| `/docs/libraries/{slug}`        | Library documentation         |
| `/docs/libraries/utils/{slug}`  | Utils package documentation   |
| `/docs/contributing`            | Contribution guide            |
| `/docs/api`                     | API Reference index           |
| `/architecture`                 | Architecture overview         |
| `/articles`, `/articles/{slug}` | Articles (canonical copies)   |
| `/feed.xml`                     | Articles Atom feed            |
| `/guides/index.json`            | Machine-readable guide corpus |
| `/search-index.json`            | Serialized search index       |
| `{any markdown page}.md`        | That page's Markdown source   |
| `/llms.txt`                     | Agent-facing corpus index     |

---

## Deployment

Served as a **Railway Website**, the `docs-site` service of `.railway/railway.ts`: static files
answered from Railway's edge, with no process behind them. Railway builds nothing. The
pipeline's run on `main` builds the site and its deploy task pushes the `out/` directory to the
service (`tools/pipeline/scripts/railway-deploy.mjs`), so the site that goes live is the one
the run checked. The deploy is planned whenever a merge changes what the site is built from.

### Environment

Next.js, React, Tailwind CSS and TypeDoc, at the versions `package.json` pins.

### Build Output

`HF_DOCS_DEPLOYMENT` makes a build a deployment's. The main workflow sets it to `production`;
without it, as in a pull request or locally, `npm run build` is a server build that
`npm run start` serves.

A deployment's build is a static export to `out/`, which
[scripts/finish-export.ts](scripts/finish-export.ts) then finishes:

- **The launch film is encoded to fit one file of a release.** The committed
  `public/video/hyperfrontend.mp4` is the master and is larger than Railway takes in one file,
  so the export ships an ffmpeg encode of it. The build fails without ffmpeg on the machine.
- **The edge's header rules are written to `out/_headers`** from
  [src/lib/edge-headers.ts](src/lib/edge-headers.ts): the policy headers of every answer, a
  year of immutable caching for the hashed files under `/_next/static/`, and one rule for each
  Markdown file, since the edge sets a content type only for an exact path.
- **The export is held to what one release takes**, the limits
  [src/lib/release-limits.ts](src/lib/release-limits.ts) declares. A file or an export over
  one fails the build with its path, before anything is pushed, and the release before it
  keeps serving.

To build the export locally:

```bash
HF_DOCS_DEPLOYMENT=preview npx hf run docs-site:build
```

### Checking a deployment

```bash
npm run check-deployment -- https://www.hyperfrontend.dev --shots=/tmp/site
```

[scripts/check-deployment.ts](scripts/check-deployment.ts) asks a deployment for a page of each
kind and for what crawlers and feed readers fetch, and reports every answer that is not what
the site must give: the status, the content type, the edge's headers, a page's canonical
address, the redirect from plain HTTP and, for a `www` name, the one from the bare domain.
`--film` also asks for the launch film. `--shots=<directory>` takes a picture of five pages at
a desktop and a phone size through `tool-media:shot`, each with the page's console output
beside it. The paths and the targets are two lists at the top of the script.

### Download statistics on production

The `build` script starts with `refresh-downloads --deployment`, which does nothing unless
`HF_DOCS_DEPLOYMENT` is `production`. In a production build it asks the statistics service for
the whole history, and the build then reads the committed files brought up to it.
A refresh that fails leaves the committed files as they are and lets the build continue with a
warning, so the service being unreachable costs freshness, never the deploy, and the page still
states exactly the day it is counted through. Every other build skips the step and renders the
committed history.

A merge to `main` that deploys the site therefore deploys current statistics on its own.
Between deploys nothing rebuilds the site: the downloads page asks the statistics service when
it opens and shows the days counted since the build, while the download pills and the landing
page's ecosystem total stay as built until the next production build.

The committed dataset is the durable record and the base every build starts from; extend it
with `npm run refresh-downloads` and commit the result whenever the tail of days a production
build fetches is worth folding back into the repository.

---

## Analytics & SEO

### Google Analytics (GA4, Google Ads-ready)

Analytics lives in [src/lib/analytics.ts](src/lib/analytics.ts) and the `<Analytics />` component mounted from the root layout. The production measurement ID is public, so it is a constant there, `DEPLOYED_GA_MEASUREMENT_ID`, beside the site's other public addresses. It stays empty until the property exists. The build uses `NEXT_PUBLIC_GA_MEASUREMENT_ID` when it sets one, and the constant otherwise. An empty value renders **nothing**:

- **Local development:** [`.env.development`](.env.development) sets it empty.
- **Review builds:** they set it empty too, unless built with a `G-HFTEST…` test ID (see the [docs-site-preview skill](../../.claude/skills/docs-site-preview/SKILL.md)).
- **In the browser:** measurement and its consent experience run only on the origin `NEXT_PUBLIC_SITE_URL` names, so a build served anywhere else reports nothing.

| Env var                                | Purpose                                                                              |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID`        | Overrides `DEPLOYED_GA_MEASUREMENT_ID`; empty turns analytics off.                   |
| `NEXT_PUBLIC_GOOGLE_ADS_ID`            | Optional Google Ads account ID (`AW-…`). Setting it offers the advertising category. |
| `NEXT_PUBLIC_SITE_URL`                 | Canonical origin override; defaults to `https://www.hyperfrontend.dev`.              |
| `NEXT_PUBLIC_STATISTICS_ORIGIN`        | Statistics service origin override; defaults to the deployed service.                |
| `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` | Optional Google Search Console verification token.                                   |

The property's own settings matter as much as the code; see [Configuring the GA4 property](#configuring-the-ga4-property).

### Consent Mode v2, basic mode

Measurement is consent-gated end to end:

- **Before consent:** the inline bootstrap queues the Consent Mode v2 signals (`analytics_storage`, `ad_storage`, `ad_user_data`, `ad_personalization`) as `denied`. gtag.js itself is added only after the visitor grants an optional category, so there are no Google requests at all, not even cookieless pings.
- **The model:** [src/lib/consent/consent.ts](src/lib/consent/consent.ts) holds the categories `necessary`, `analytics` and `advertising`, persisted as the single `hf-consent` localStorage key. The default is denied for every visitor worldwide, because browser locale is not a legal jurisdiction.
- **The term:** a decision, granting or refusing, lapses after `CONSENT_RENEWAL_MONTHS`, whose comment cites the Irish DPC guidance behind it, and the banner asks again.
- **The Google adapter:** [src/lib/consent/google-consent.ts](src/lib/consent/google-consent.ts) maps the categories onto the v2 signal fields.
- **The banner:** `<ConsentBanner />` offers accept and reject with equal weight, and the advertising category only when an Ads ID gives it something to control. It renders only where measurement can run. The footer's **Privacy settings** control reopens it at any time.
- **Withdrawal:** pushes a denied update, sets gtag's `ga-disable-<ID>` switch so the loaded tag sends nothing more, and deletes Google's cookies on the site ([src/lib/consent/google-cookies.ts](src/lib/consent/google-cookies.ts)). The same cleanup runs on every load without a standing grant, so a lapsed decision leaves no cookies behind.

What the visitor sees is documented on [/privacy](src/app/privacy/page.tsx), which is written against this implementation.

### Page views and addresses

Page views are reported manually (`send_page_view: false`): the route tracker fires each path's `page_view` exactly once, on load, on every App Router navigation, or the moment analytics consent arrives mid-visit, and never before the analytics grant. Query-only changes are not new pages.

Every hit's address is reduced by [src/lib/analytics-url.ts](src/lib/analytics-url.ts) to origin and path plus `utm_*` campaign tags, with ad click ids only under the advertising grant. The guides index and the demos catalogue keep their search text in `?q=`, which therefore never reaches Google. The reduced address, referrer and title are pushed with `gtag('set')` rather than `config`, because a `config` value would outrank every later navigation's.

### Tagged links

To learn which link brought visitors, tag it. Google Analytics attributes the session to the tags on its first page, and the [operator report](#operator-report) lists them under campaigns.

- **Full tags**, for newsletters, posts and ads: `https://www.hyperfrontend.dev/products/forge/?utm_source=mastodon&utm_medium=social&utm_campaign=forge-launch`. Add `utm_content` to tell two links of one campaign apart. Google's [campaign URL builder](https://ga-dev-tools.google/ga4/campaign-url-builder/) writes them.
- **A short mark**, for slides, QR codes and chat: `https://www.hyperfrontend.dev/?ref=talk-2027-01`. It is reported as campaign `talk-2027-01`, source `ref`, medium `link`. Use lower-case letters, digits and hyphens, at most 40 characters. A link with its own `utm_source` ignores its mark.

A tag value longer than `CAMPAIGN_VALUE_MAX` or holding `@` is dropped, so a mailing tool that writes the recipient's address into a tag sends nothing. Only visitors who allow analytics are counted. For ads, use tags rather than Google Ads auto-tagging: the `gclid` it adds is kept only under the advertising grant, which the site does not offer.

### Recording events

Events are **centralized** in [src/lib/analytics-events.ts](src/lib/analytics-events.ts): a small taxonomy (`demo_open`, `product_cta`, `docs_cta`, `repo_visit`, `npm_visit`, `search_open`, `share`) whose table there says what each answers. Parameters are fixed public identifiers only, never search text, feedback or personal data. Events go to the GA4 tag alone (`send_to`), never to the Ads tag. Components report through the taxonomy helpers or the `<TrackedLink>` primitive rather than calling `gtag` directly. The embedded demo apps ship no analytics of their own, so the host is the single reporter and no session double-counts.

```tsx
<TrackedLink href={product.docsRoute} event={{ kind: 'product', product: 'forge', destination: 'documentation' }}>
  Read the docs
</TrackedLink>
```

Product interest needs no event: a product page's views are its `page_view`s. A new event is a helper in the taxonomy plus its name in `MEASURED_EVENT_NAMES`; a spec holds the two together, and the operator report asks for every listed name.

### Operator report

[scripts/analytics-report.ts](scripts/analytics-report.ts) reads the property through the Google Analytics Data API, read-only, and prints visits, product interest, actions, top pages, sources by medium and campaigns for a range of days:

```bash
HF_GA_PROPERTY_ID=<numeric id> HF_GA_CREDENTIALS=~/keys/ga-report.json npx tsx scripts/analytics-report.ts --since 7d
npx tsx scripts/analytics-report.ts --help
```

The key file must live outside the checkout; the command refuses one inside it, and never prints the key, the token or Google's raw answers. Labels Google returns are made printable before they reach the terminal, since anyone can send hits to a measurement ID. The counts cover consented visitors only.

### Configuring the GA4 property

These settings live in Google's admin console, not in the repository:

1. **Data stream → Enhanced measurement:** turn off _page changes based on browser history events_ (the route tracker sends those page views, so leaving it on counts each twice), _site search_ and _form interactions_. Outbound clicks repeat `repo_visit` and `npm_visit`.
2. **Data retention:** set to the value of `GA_DATA_RETENTION_MONTHS` in [src/lib/analytics.ts](src/lib/analytics.ts), which `/privacy` states.
3. **Custom definitions:** register event-scoped custom dimensions for `demo_slug`, `demo_mode`, `product`, `destination`, `cta`, `link_location`, `package_name` and `share_platform`. Until they exist, the report marks the sections that need them as unavailable.
4. **Google signals** and **ads personalization:** leave off. The site shows no ads and its advertising category stays unoffered.
5. **Report access:** give a service account the Viewer role on the property only (Admin → Property access management), with the Google Analytics Data API enabled in its Cloud project.

### Sitemap coverage guard

`npm run validate-sitemap` (part of `npm run build`) enumerates every static `src/app/**/page.tsx` route and fails the build when one is missing from `sitemap.xml`. Pages the sidebar navigation does not link must be added to the static list in [src/app/sitemap.ts](src/app/sitemap.ts); deliberate exclusions go in the commented allowlist in [scripts/validate-sitemap.ts](scripts/validate-sitemap.ts).

A URL carries `lastmod` only where its content carries a date: a guide's verification day, an article's last update, a changelog's newest release. The build's own time would mark every page changed by every deploy.

### Page metadata

Every page's title, description, canonical address and link cards are composed in [src/lib/metadata.ts](src/lib/metadata.ts): a hand-written page calls `getPageMetadata({ title, description, path })`, every other kind of page has its own helper, and `workspace/docs-site-page-metadata` reports a page that writes its metadata out by hand. A page's description is written for the search result and the link card that show it: one or two whole sentences of 70 to 160 characters that read alone, never cut. Where each page's comes from:

| Page                            | Its description                                                        |
| ------------------------------- | ---------------------------------------------------------------------- |
| Hand-written                    | `description` in its `getPageMetadata` call                            |
| Guide                           | `description` in `content/guides/<slug>/meta.json`, checked on compile |
| Article                         | `description` in its frontmatter; `heroAlt` describes `heroImage`      |
| Package                         | The README's description line, which `package.json` mirrors            |
| Entry point, architecture       | The opening sentences of the README or `ARCHITECTURE.md` it renders    |
| Changelog, size, rule catalogue | A sentence its helper writes from the package name                     |

`npm run validate-metadata` (part of `npm run build`, after `next build`) reads every prerendered page under `.next/server/app`, so it checks a pull request's server build as well as a deployment's export. It fails when an indexed page lacks its own title, description or canonical address, has a description outside the bounds or cut short, carries an incomplete or mismatched Open Graph or Twitter card, or shares its title or description with another page. A card's images must be served by the site as PNG or JPEG (the formats every link preview documents), at the size the card states, and an article or a package page must not borrow the site's own card. An article's card is drawn on every build by [scripts/generate-article-cards.ts](scripts/generate-article-cards.ts), which fits the article's `heroImage` whole into the preview frame over a blurred spread of itself, so a card never falls behind its hero. A package's card is recorded by the media tool from the same identity as its readme banner (`scenes/package-cards.scene.ts` in `tools/media`), and [src/lib/social-cards.ts](src/lib/social-cards.ts) names both addresses. A `noindex` page and the not-found page are held only to their own title and address. The standard is stated once, in [src/lib/page-description.ts](src/lib/page-description.ts) and [src/lib/page-metadata-audit.ts](src/lib/page-metadata-audit.ts).

### Discoverability guard

`npm run validate-discoverability` (part of `npm run build`, after `validate-ids`) reads the same prerendered pages and the prerendered `sitemap.xml`, and fails the build when what a crawler fetches disagrees with itself:

- a link leads to no page, to a file the site does not serve, or to an element id the target page does not render;
- a link to a page is not written in the trailing-slash form the page names canonical, or goes through the bare domain;
- the sitemap lists a page that is missing, `noindex` or canonical elsewhere, or leaves out an indexed page that names itself canonical;
- a listed page is not linked from the nearest listed page above it in the served HTML, so a list a page renders only in the browser fails;
- an indexed page has no `<h1>` or more than one;
- JSON-LD does not parse, or a breadcrumb trail or item list in it names something that is not an indexed page;
- a page advertises a Markdown alternate the site does not serve.

Markdown is rendered with each heading's id and each page link's canonical form already written ([src/lib/rehype-discoverable.ts](src/lib/rehype-discoverable.ts)). The breadcrumb links only the steps where a page answers and names them as the navigation does ([src/lib/breadcrumb-trail.ts](src/lib/breadcrumb-trail.ts)). The standard is stated in [src/lib/discoverability-audit.ts](src/lib/discoverability-audit.ts).

---

## Roadmap

For planned features and pending work, see the [documentation roadmap](../../roadmap/docs-site-action-plan.md).
