import { filePage } from '@/lib/repository'

/**
 * A guide's page.
 *
 * @param slug - The guide's directory under `content/guides/`
 * @returns Site-relative route
 */
export function guideRoute(slug: string): string {
  return `/docs/guides/${slug}/`
}

/** A link the page offers, with the words it is shown with. */
export interface PageLink {
  /** What the reader opens */
  label: string
  /** Where it is */
  href: string
}

/**
 * One stop a change makes on its way from a commit to a release.
 *
 * Every line here was checked against `libs/workspace` and this repository's
 * own configuration on 1 January 2027; re-check a claim before changing it.
 */
export interface Station {
  /** Stable id */
  id: string
  /** The stop, in a word */
  name: string
  /** What the reader gets there, one sentence */
  benefit: string
  /** The command a reader types, as the guides type it */
  command: string
  /** How it does it, one sentence */
  detail: string
  /** Where this repository does it, so the claim can be checked */
  proof: PageLink
}

/** The guide a reader starts with: an empty folder to a released package, through every station. */
export const START_GUIDE_SLUG = 'from-an-empty-folder-to-a-released-package'

/** The stations, in the order a change meets them. */
export const STATIONS: readonly Station[] = [
  {
    id: 'commit',
    name: 'Commit',
    benefit: 'Checks run before the change leaves your machine.',
    command: 'npx hf hooks run pre-push',
    detail: 'Git hooks are named steps in one hooks.config.ts. A step a clone leaves out is reported as skipped, never dropped.',
    proof: { label: 'This repository’s hooks.config.ts', href: filePage('hooks.config.ts') },
  },
  {
    id: 'select',
    name: 'Select',
    benefit: 'Only what the change reaches runs, and every skip says why.',
    command: 'npx hf affected -t test',
    detail:
      'The graph follows imports file by file, with their kind: a spec’s import reaches the tests, not the build, and a type-only import reaches neither.',
    proof: { label: 'This repository’s runs, with their reasons', href: '/docs/contributing/pipeline/' },
  },
  {
    id: 'check',
    name: 'Check',
    benefit: 'Type check, lint, test, build and e2e, named once for every project.',
    command: 'npx hf run-many -t build',
    detail: 'Targets are declared once in hf.json. The e2e target installs the packed tarball, so it tests what npm will serve.',
    proof: { label: 'This repository’s hf.json', href: filePage('hf.json') },
  },
  {
    id: 'release',
    name: 'Release',
    benefit: 'Versions and changelogs come from the commits themselves.',
    command: 'npx hf run my-lib:version',
    detail: 'Conventional commits decide the bump. The version flow updates dependents, writes the changelog and commits the release.',
    proof: { label: 'Workspace’s own releases', href: '/docs/libraries/workspace/releases/' },
  },
]

/** One thing Workspace does not do, and what a reader does instead. */
export interface Omission {
  /** What is left out, in a few words */
  what: string
  /** What happens instead, one sentence */
  instead: string
}

/** What Workspace leaves out, each checked against the README's limitations and the source on 1 January 2027. */
export const LEAVES_OUT: readonly Omission[] = [
  {
    what: 'A task cache.',
    instead: 'Nothing is cached, locally or remotely: a task runs every time it is asked for, and the affected run is what keeps CI short.',
  },
  {
    what: 'A plugin ecosystem.',
    instead: 'A workspace extends hf with its own executors and generators, each a TypeScript function and a schema.',
  },
  { what: 'Other package managers.', instead: 'Installed packages are read from npm’s package-lock.json alone.' },
  { what: 'Target configurations.', instead: '--configuration is refused; a target has one shape.' },
  {
    what: 'Imports in other languages.',
    instead: 'A dependency carried only through another language reaches the whole project, and the run says so.',
  },
]

/** The commits the release example reads, as a reader would write them; the page computes what each releases. */
export const EXAMPLE_COMMITS: readonly string[] = [
  'fix(api): keep the query string',
  'feat(api): stream responses',
  'feat(api)!: drop v1',
  'docs(api): name the limits',
]

/** The version the release example starts from. */
export const EXAMPLE_VERSION = '2.4.1'
