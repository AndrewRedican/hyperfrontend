/**
 * Library coordinates the guide compiler needs from the docs generation config.
 */
export interface LibrarySource {
  /** Display name */
  name: string
  /** npm package name */
  packageName: string
  /** Generated-content slug */
  slug: string
  /** Source path relative to workspace root */
  srcPath: string
}

/**
 * How a guide's code examples were proven correct.
 *
 * `demo` extracts them from source that ships and runs for its own reasons, so
 * they cannot silently rot. `authored` means the examples were executed against
 * a published package while the guide was written: correct on that date, at
 * that version, and honest with the reader about both.
 */
export interface GuideVerification {
  /** Verification lane */
  kind: 'demo' | 'authored'
  /** Workspace-relative path to the shipped source carrying the snippet regions (required when kind is 'demo') */
  source?: string
  /** Package and version the examples were run against, e.g. '@hyperfrontend/nexus@2.0.1' (required when kind is 'authored') */
  verifiedAgainst?: string
  /** ISO date the examples were last executed (required when kind is 'authored') */
  verifiedOn?: string
}

/**
 * An `apis` entry pairing a package with one of its exported symbols.
 */
export interface GuideApiRef {
  /** npm package name */
  package: string
  /** Exported symbol name, verified against the TypeDoc output */
  symbol: string
}

/**
 * What a reader needs before starting a guide.
 */
export interface GuidePrerequisites {
  /** Slugs of guides to complete first */
  guides?: string[]
  /** Free-form knowledge assumptions */
  knowledge?: string[]
}

/**
 * Onward links from a guide.
 */
export interface GuideRelated {
  /** Slugs of related guides */
  guides?: string[]
  /** Site routes to reference material */
  reference?: string[]
  /** Site routes to explanation material */
  explanation?: string[]
}

/**
 * A place in this repository where what a guide sets up runs for real, as a `meta.json` names it.
 */
export interface GuideSourceLink {
  /** Short label naming what the code is, e.g. 'Log service' */
  label: string
  /** Workspace-relative path of the file or directory, forward slashes */
  path: string
}

/**
 * A {@link GuideSourceLink} with the address its path has on the repository's host.
 */
export interface ResolvedGuideSourceLink extends GuideSourceLink {
  /** Absolute address of the file or directory page on the main branch */
  href: string
}

/**
 * Guide metadata schema (guide-meta v1), authored as `meta.json` beside `guide.md`.
 */
export interface GuideMeta {
  /** Schema version; currently always 1 */
  schemaVersion: number
  /**
   * Diátaxis-aligned document type.
   *
   * `tutorial` teaches through a progressive lesson that leaves the reader
   * with something built. `how-to` takes a reader who already has a task from
   * their problem to a working outcome. `troubleshooting` is narrower than it
   * sounds here: it means diagnosing HyperFrontend itself, when an API,
   * runtime, or configuration is not behaving as documented. Teaching someone
   * to use a HyperFrontend package against a problem their own application
   * has is a `how-to`, however error-shaped the title. `recipe` is a short,
   * copyable answer to a narrow question.
   */
  type: 'tutorial' | 'how-to' | 'troubleshooting' | 'recipe'
  /** Guide title, matching the guide.md H1 */
  title: string
  /** The reader problem this guide solves; primary index and discovery text */
  problem: string
  /** The sentence a search result and a link card show under the guide's title: what the reader gets from it, written to be read alone, within the snippet budget of src/lib/page-description.ts */
  description: string
  /** What the reader has working at the end */
  outcome: string
  /** Editorial priority */
  priority: 'P0' | 'P1' | 'P2'
  /** npm packages this guide concerns; the first entry is the one it is primarily about. A cross-cutting guide lists every package it involves. */
  packages: string[]
  /** How the guide's code examples are proven to execute */
  verification: GuideVerification
  /** Additional workspace-relative files holding snippet regions (beyond verification.source) */
  snippetSources?: string[]
  /** Slug of the shipped demo this guide is built on, for demo-backed guides */
  demo?: string
  /** Code of this repository that runs what the guide sets up, as a worked example to read beside it */
  sourceLinks?: GuideSourceLink[]
  /** Reader skill level */
  complexity?: 'beginner' | 'intermediate' | 'advanced'
  /** Estimated completion time in minutes */
  estMinutes?: number
  /** Symbols this guide teaches, verified against generated API data */
  apis?: GuideApiRef[]
  /** What a reader needs before starting */
  prerequisites?: GuidePrerequisites
  /** Onward links */
  related?: GuideRelated
  /** Additional discovery keywords */
  keywords?: string[]
}

/**
 * A discovered guide unit: one `apps/docs-site/content/guides/<slug>/` directory.
 */
export interface GuideUnit {
  /** Global guide slug (the directory name) */
  slug: string
  /** Absolute path to the unit directory */
  dir: string
  /** Absolute path to meta.json */
  metaPath: string
  /** Absolute path to guide.md */
  guidePath: string
}

/**
 * A snippet region extracted from between `ref: [guide:<slug>/<region>]` markers.
 */
export interface SnippetRegion {
  /** Dedented code between the markers */
  code: string
  /** Workspace-relative source path */
  sourcePath: string
  /** First content line (1-based, after the start marker) */
  startLine: number
  /** Last content line (1-based, before the end marker) */
  endLine: number
}

/**
 * One guide's entry in the compiled corpus index.
 */
export interface GuideIndexEntry {
  /** Global guide slug */
  slug: string
  /** Site route */
  route: string
  /** Diátaxis-aligned document type */
  type: GuideMeta['type']
  /** Guide title */
  title: string
  /** The reader problem this guide solves */
  problem: string
  /** The guide's search and link-card description */
  description: string
  /** What the reader has working at the end */
  outcome: string
  /** Editorial priority */
  priority: GuideMeta['priority']
  /** npm packages this guide concerns; the first entry is the one it is primarily about */
  packages: string[]
  /** Symbols this guide teaches, verified against generated API data; how a package page tells a guide that demonstrates the package from one that only involves it. Absent from an index compiled before the field existed */
  apis?: GuideApiRef[]
  /** How the guide's code examples are proven to execute */
  verification: GuideVerification
  /** Slug of the shipped demo this guide is built on, if any */
  demo?: string
  /** Code of this repository that runs what the guide sets up, each with its address */
  sourceLinks?: ResolvedGuideSourceLink[]
  /** Reader skill level */
  complexity?: GuideMeta['complexity']
  /** Estimated completion time in minutes */
  estMinutes?: number
  /** What a reader needs before starting */
  prerequisites?: GuidePrerequisites
  /** Onward links */
  related?: GuideRelated
  /** Additional discovery keywords */
  keywords: string[]
  /** Section headings (H2 and H3) of the compiled guide, in document order, so a reader can search what a guide covers without the corpus shipping its bodies */
  headings: string[]
}

/**
 * The compiled guide corpus index, emitted to `.generated/guides/index.json`
 * and published at `/guides/index.json`.
 */
export interface GuideIndex {
  /** Index schema version; currently always 1 */
  schemaVersion: number
  /** ISO timestamp of the compiling run */
  generatedAt: string
  /** Every compiled guide, slug-sorted */
  guides: GuideIndexEntry[]
}
