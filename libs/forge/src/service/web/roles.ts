import type { IconName } from './icons'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** What a file is for, read from its path alone. A heuristic: it says nothing of what the file holds. */
export type Role = 'prose' | 'source' | 'test' | 'settings' | 'automation' | 'data' | 'asset' | 'legal' | 'generated'

/** What each role is called on a page. */
export const ROLE_LABELS: Readonly<Record<Role, string>> = /*#__PURE__*/ freeze({
  prose: 'Documentation',
  source: 'Source',
  test: 'Tests',
  settings: 'Settings',
  automation: 'Automation',
  data: 'Data',
  asset: 'Assets',
  legal: 'Legal',
  generated: 'Generated',
})

// note: How much a file of each role helps someone new to a repository, before its name and its depth are weighed.
const ROLE_HELP: Readonly<Record<Role, number>> = /*#__PURE__*/ freeze({
  prose: 0.9,
  source: 0.5,
  legal: 0.35,
  test: 0.3,
  automation: 0.25,
  data: 0.2,
  settings: 0.2,
  asset: 0.15,
  generated: 0,
})

const LOCKS = /*#__PURE__*/ createSet([
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
  'cargo.lock',
  'go.sum',
  'composer.lock',
  'gemfile.lock',
  'poetry.lock',
  'uv.lock',
])
const GENERATED_DIRECTORIES = /*#__PURE__*/ createSet([
  'dist',
  'build',
  'out',
  'generated',
  'vendor',
  'node_modules',
  '__snapshots__',
  'coverage',
])
const AUTOMATION_DIRECTORIES = /*#__PURE__*/ createSet(['.github', '.gitlab', '.circleci', '.husky', 'scripts', 'ci'])
const AUTOMATION_NAMES = /*#__PURE__*/ createSet(['makefile', 'dockerfile', 'justfile', 'jenkinsfile', '.gitlab-ci.yml', 'procfile'])
const TEST_DIRECTORIES = /*#__PURE__*/ createSet(['test', 'tests', '__tests__', 'e2e', 'spec', '__mocks__', '__fixtures__', 'fixtures'])
const PROSE_DIRECTORIES = /*#__PURE__*/ createSet(['docs', 'doc', 'documentation', 'guides'])
const ASSET_DIRECTORIES = /*#__PURE__*/ createSet(['assets', 'public', 'static', 'images', 'img', 'fonts', 'media'])
const PROSE_NAMES = /*#__PURE__*/ createSet([
  'readme',
  'changelog',
  'contributing',
  'authors',
  'history',
  'news',
  'todo',
  'security',
  'code_of_conduct',
])
const LEGAL_STEMS = /*#__PURE__*/ freeze(['license', 'licence', 'copying', 'notice', 'patents', 'unlicense'])
const PROSE_ENDINGS = /*#__PURE__*/ createSet(['md', 'markdown', 'mdx', 'txt', 'rst', 'adoc'])
const SETTINGS_ENDINGS = /*#__PURE__*/ createSet([
  'json',
  'jsonc',
  'json5',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'env',
  'properties',
])
const DATA_ENDINGS = /*#__PURE__*/ createSet(['csv', 'tsv', 'sql', 'xml', 'ndjson', 'parquet'])
const AUTOMATION_ENDINGS = /*#__PURE__*/ createSet(['sh', 'bash', 'zsh', 'ps1', 'bat', 'cmd'])
const PICTURE_ENDINGS = /*#__PURE__*/ createSet(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp'])
const ASSET_ENDINGS = /*#__PURE__*/ createSet([
  'woff',
  'woff2',
  'ttf',
  'otf',
  'eot',
  'mp3',
  'mp4',
  'webm',
  'wav',
  'pdf',
  'zip',
  'gz',
  'tar',
])

// note: What a name holds when the file is where someone new would start.
const STARTERS = /*#__PURE__*/ freeze([
  'guide',
  'start',
  'intro',
  'overview',
  'tutorial',
  'usage',
  'install',
  'architecture',
  'contributing',
])

// note: Names of files that record and do not explain, which help someone new less than their role says.
const LEDGERS = /*#__PURE__*/ createSet(['changelog', 'history', 'news', 'authors', 'security', 'code_of_conduct', 'todo'])

// note: Names a newcomer is helped by, each with what the file is.
const KNOWN_NAMES = /*#__PURE__*/ createMap<string, string>([
  ['readme', 'Start here'],
  ['changelog', 'What changed, by version'],
  ['contributing', 'How to contribute'],
  ['architecture', 'How it is built'],
  ['security', 'Reporting a vulnerability'],
  ['code_of_conduct', 'Code of conduct'],
  ['license', 'Licence'],
  ['licence', 'Licence'],
  ['copying', 'Licence'],
  ['notice', 'Legal notice'],
  ['authors', 'Who wrote it'],
  ['package.json', 'Package manifest'],
  ['tsconfig.json', 'TypeScript settings'],
  ['makefile', 'Build recipes'],
  ['dockerfile', 'Container image'],
  ['cargo.toml', 'Package manifest'],
  ['pyproject.toml', 'Package manifest'],
  ['go.mod', 'Module manifest'],
  ['.gitignore', 'Paths Git ignores'],
  ['.gitattributes', 'How Git treats paths'],
  ['.editorconfig', 'Editor settings'],
])

// note: What a file is by the ending of its name, where no name above says more.
const KNOWN_ENDINGS = /*#__PURE__*/ createMap<string, string>([
  ['ts', 'TypeScript'],
  ['tsx', 'TypeScript'],
  ['mts', 'TypeScript'],
  ['cts', 'TypeScript'],
  ['js', 'JavaScript'],
  ['jsx', 'JavaScript'],
  ['mjs', 'JavaScript'],
  ['cjs', 'JavaScript'],
  ['json', 'JSON'],
  ['jsonc', 'JSON'],
  ['yaml', 'YAML'],
  ['yml', 'YAML'],
  ['toml', 'TOML'],
  ['md', 'Markdown'],
  ['markdown', 'Markdown'],
  ['html', 'HTML'],
  ['css', 'CSS'],
  ['sh', 'Shell script'],
  ['py', 'Python'],
  ['rs', 'Rust'],
  ['go', 'Go'],
  ['java', 'Java'],
  ['rb', 'Ruby'],
  ['c', 'C'],
  ['h', 'C header'],
  ['cpp', 'C++'],
  ['sql', 'SQL'],
  ['txt', 'Text'],
  ['svg', 'SVG picture'],
  ['png', 'Picture'],
  ['jpg', 'Picture'],
  ['jpeg', 'Picture'],
  ['gif', 'Picture'],
  ['webp', 'Picture'],
  ['lock', 'Lock file'],
])

/**
 * Reads the ending of a name, without regard to case: what follows its last dot, or nothing for a name without one or that starts with
 * its only dot.
 *
 * @param name - One path segment.
 * @returns The ending in lower case, or the empty text.
 *
 * @example A file with two dots
 * ```typescript
 * endingOf('index.spec.TS') // => 'ts'
 * ```
 */
export function endingOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase()
}

/**
 * Reads the role of a file's own name, once its directories have said nothing.
 *
 * @param name - The file's name, in lower case.
 * @returns What it is for, as one of the roles a listing groups by.
 */
function roleOfName(name: string): Role {
  const ending = endingOf(name)
  const stem = ending === '' ? name : name.slice(0, name.length - ending.length - 1)
  if (LOCKS.has(name) || ending === 'map' || ending === 'snap' || name.includes('.min.') || name.includes('.generated.')) return 'generated'
  if (LEGAL_STEMS.some((legal) => stem === legal || stem.startsWith(`${legal}-`) || stem.startsWith(`${legal}.`))) return 'legal'
  if (AUTOMATION_NAMES.has(name) || AUTOMATION_ENDINGS.has(ending)) return 'automation'
  if (name.includes('.spec.') || name.includes('.test.') || stem.endsWith('_test')) return 'test'
  if (PICTURE_ENDINGS.has(ending) || ASSET_ENDINGS.has(ending)) return 'asset'
  if (DATA_ENDINGS.has(ending)) return 'data'
  if (PROSE_ENDINGS.has(ending) || PROSE_NAMES.has(stem)) return 'prose'
  if (name.startsWith('.') || SETTINGS_ENDINGS.has(ending) || name.includes('.config.')) return 'settings'
  return 'source'
}

/**
 * Reads the role a directory's name gives to itself and to everything below it, when it gives one.
 *
 * @param name - The directory's name, in lower case.
 * @returns The role, or `null` for a directory that says nothing.
 */
function roleOfDirectory(name: string): Role | null {
  if (GENERATED_DIRECTORIES.has(name)) return 'generated'
  if (AUTOMATION_DIRECTORIES.has(name)) return 'automation'
  if (TEST_DIRECTORIES.has(name)) return 'test'
  if (PROSE_DIRECTORIES.has(name)) return 'prose'
  if (ASSET_DIRECTORIES.has(name)) return 'asset'
  return name === 'data' ? 'data' : null
}

/**
 * Reads what a path is for, from its segments alone: the first directory on the way that names a role decides it, and otherwise the
 * file's own name and ending do. A directory nothing is known of is source, as most are.
 *
 * @param path - The segments, the entry's own name last.
 * @param directory - Whether the entry is a directory.
 * @returns What it is for, as one of the roles a listing groups by.
 *
 * @example A lock file, and a test below `src`
 * ```typescript
 * roleOf(['package-lock.json'], false) // => 'generated'
 * roleOf(['src', 'parse.spec.ts'], false) // => 'test'
 * ```
 */
export function roleOf(path: readonly string[], directory: boolean): Role {
  const names = path.map((segment) => segment.toLowerCase())
  for (const name of directory ? names : names.slice(0, -1)) {
    const role = roleOfDirectory(name)
    if (role !== null) return role
  }
  const own = names[names.length - 1] ?? ''
  if (directory) return own.startsWith('.') ? 'settings' : 'source'
  return roleOfName(own)
}

/**
 * Says what a file is for where its name is one a reader meets in many repositories, with or without an ending.
 *
 * @param name - The file's name.
 * @returns A few words, or the empty text for a name that says nothing by itself.
 *
 * @example A known name and an unknown one
 * ```typescript
 * purposeOf('CHANGELOG.md') // => 'What changed, by version'
 * purposeOf('parse.ts') // => ''
 * ```
 */
export function purposeOf(name: string): string {
  const lower = name.toLowerCase()
  const ending = endingOf(lower)
  return KNOWN_NAMES.get(lower) ?? KNOWN_NAMES.get(ending === '' ? lower : lower.slice(0, lower.length - ending.length - 1)) ?? ''
}

/**
 * Says what kind of thing a file is, as the head of its own page states it: by its ending where the ending is a known one, and else by
 * what its name is for.
 *
 * @param name - The file's name.
 * @returns A few words, or the empty text where nothing is known.
 *
 * @example A source file, a manifest and a name without an ending
 * ```typescript
 * kindOf('parse.ts') // => 'TypeScript'
 * kindOf('package.json') // => 'JSON'
 * kindOf('LICENSE') // => 'Licence'
 * ```
 */
export function kindOf(name: string): string {
  return KNOWN_ENDINGS.get(endingOf(name.toLowerCase())) ?? purposeOf(name)
}

/**
 * Tells whether a file's name ends as a picture a browser shows.
 *
 * @param name - The file's name.
 * @returns `true` for a PNG, a JPEG, a GIF or a WebP.
 *
 * @example An ending in capitals
 * ```typescript
 * isPicture('logo.PNG') // => true
 * ```
 */
export function isPicture(name: string): boolean {
  return ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(endingOf(name))
}

/**
 * Weighs how likely a file helps someone new to the repository, from 0 to 1: its role, a name that is an entry or a guide, and how near
 * the root it is. It reads the path and nothing of the content.
 *
 * @param path - The file's segments.
 * @returns The weight; a README at the root is 1.
 *
 * @example A README at the root, and a source file three directories down
 * ```typescript
 * helpOf(['README.md']) // => 1
 * helpOf(['src', 'core', 'parse', 'token.ts']) // => 0.2857…
 * ```
 */
export function helpOf(path: readonly string[]): number {
  const role = roleOf(path, false)
  const name = (path[path.length - 1] ?? '').toLowerCase()
  const ending = endingOf(name)
  const stem = ending === '' ? name : name.slice(0, name.length - ending.length - 1)
  if (role === 'generated') return 0
  const base = ROLE_HELP[role]
  const named =
    stem === 'readme'
      ? 1
      : LEDGERS.has(stem)
        ? base * 0.6
        : STARTERS.some((starter) => stem.includes(starter))
          ? base + 0.15
          : stem === 'index' || stem === 'main'
            ? base + 0.1
            : base
  return (named > 1 ? 1 : named) / (1 + 0.25 * (path.length - 1))
}

/**
 * Chooses the icon of an entry of a tree.
 *
 * @param path - The entry's segments.
 * @param type - `tree`, `blob`, or `commit` for a submodule.
 * @param mode - The entry's mode as Git writes it.
 * @returns The icon's name.
 *
 * @example A symbolic link
 * ```typescript
 * iconOf(['GUIDE'], 'blob', '120000') // => 'link'
 * ```
 */
export function iconOf(path: readonly string[], type: string, mode: string): IconName {
  if (type === 'tree') return 'directory'
  if (type === 'commit') return 'module'
  if (mode === '120000') return 'link'
  const role = roleOf(path, false)
  return role === 'prose' || role === 'legal'
    ? 'prose'
    : role === 'source' || role === 'test'
      ? 'source'
      : role === 'settings'
        ? 'settings'
        : 'file'
}
