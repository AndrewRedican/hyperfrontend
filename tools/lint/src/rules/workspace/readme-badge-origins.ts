/**
 * Every badge a README or `FUNDING.md` shows is drawn by one of the repository's own services, so
 * a third-party badge does not come back unnoticed. An image is a badge when a known badge service
 * serves it, or when it is an `.svg` served neither by the repository's own assets nor by those
 * services; an address starting with a prefix the options list is let through. Linting the
 * workspace's own README also reads the docs site's list of badge hosts, without running it, and
 * holds it to the services the badges come from.
 *
 * @module rules/workspace/readme-badge-origins
 */

import type { MarkdownNode, Node, RuleContext } from '@hyperfrontend/linter'
import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { addressesOf } from '@hyperfrontend/forge/hosts'
import { parseURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { defineRule } from '@hyperfrontend/linter'
import { childrenOf, parseCode } from '@hyperfrontend/linter/helpers'
import { BADGE_ORIGINS } from '@hyperfrontend/package/readme/badges'
import { HOST_LAYOUT } from '@hyperfrontend/pipeline/host'
import { workspaceRootOf } from '@hyperfrontend/workspace/lint'

/** The rule's options. */
interface Options {
  /** Address prefixes whose images may be served by anyone. */
  readonly exceptions?: readonly string[]
  /** The workspace-relative file whose `BADGE_HOSTS` must name every badge service's host, read when the workspace's README is linted. */
  readonly badgeHostsFile?: string
}

/** An image as a document writes it. */
interface Image {
  /** The address. */
  readonly url: string
  /** The 1-based line. */
  readonly line: number
  /** The 0-based column. */
  readonly column: number
  /** The offset of the line's first character. */
  readonly offset: number
}

/** The services that serve badges of any project: an image they serve is a badge whatever its path. */
const BADGE_SERVICES = ['img.shields.io', 'codecov.io', 'badgen.net', 'bundlephobia.com', 'packagephobia.com']

/** The documentation site, which serves the repository's own media. */
const SITE_HOST = 'www.hyperfrontend.dev'

/** The files a badge may be shown in. */
const DOCUMENTS = ['README.md', 'FUNDING.md']

/** The repository's addresses on its host. */
const ADDRESSES = addressesOf(HOST_LAYOUT.repository)

/** Where the host answers the bytes of the repository's files, up to the revision. */
const RAW_PREFIX = ((sample: string | null): string | null => (sample === null ? null : sample.slice(0, sample.length - 'main/x'.length)))(
  ADDRESSES.raw({ revision: { kind: 'branch', name: 'main' }, path: 'x' })
)

/**
 * The images of a document, outside fenced code: Markdown images, and HTML `src` and every candidate of a `srcset`.
 *
 * @param text - The document
 * @returns The images in document order
 */
function images(text: string): Image[] {
  const found: Image[] = []
  let fenced = false
  let offset = 0
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.trimStart().startsWith('```')) fenced = !fenced
    else if (!fenced) {
      const written = [
        ...[...line.matchAll(/!\[[^\]]*\]\(([^)\s]+)/g)].map((match) => match[1] as string),
        ...[...line.matchAll(/src=["']([^"']+)["']/g)].map((match) => match[1] as string),
        ...[...line.matchAll(/srcset=["']([^"']+)["']/g)].flatMap((match) =>
          (match[1] as string).split(',').map((candidate) => candidate.trim().split(/\s+/)[0] as string)
        ),
      ]
      for (const url of written) found.push({ url, line: index + 1, column: line.indexOf(url), offset })
    }
    offset += line.length + 1
  })
  return found
}

/**
 * Whether an address is served by the repository's own assets: a file page or a file's bytes on its host, or the documentation site.
 *
 * @param url - The address
 * @param host - Its hostname
 * @returns True for the repository's own
 */
function isOwnAsset(url: string, host: string): boolean {
  return host === SITE_HOST || ADDRESSES.read(url)?.kind === 'file' || (RAW_PREFIX !== null && url.startsWith(RAW_PREFIX))
}

/**
 * Whether an image is a badge that none of the repository's services draws.
 *
 * @param url - The image's address
 * @param exceptions - Prefixes let through
 * @returns True for a badge from elsewhere
 */
function isForeignBadge(url: string, exceptions: readonly string[]): boolean {
  const parsed = parseURL(url)
  if (parsed === null || exceptions.some((prefix) => url.startsWith(prefix))) return false
  if (BADGE_ORIGINS.includes(parsed.origin)) return false
  if (BADGE_SERVICES.includes(parsed.hostname)) return true
  return parsed.pathname.toLowerCase().endsWith('.svg') && !isOwnAsset(url, parsed.hostname)
}

/**
 * What is wrong with the docs site's list of badge hosts, read without running the file.
 *
 * @param text - The file
 * @returns Each problem, none when the list names every service's host in literals alone
 */
export function badgeHostsProblems(text: string): string[] {
  const program = parseCode(text, '.ts').tree
  const declarations: Node[] = []
  const visit = (node: Node): void => {
    if (node.kind === 'VariableDeclarator' && node.id?.kind === 'Identifier' && node.id.name === 'BADGE_HOSTS') declarations.push(node)
    for (const child of childrenOf(node)) visit(child)
  }
  if (program !== null) visit(program)
  const list = declarations[0]?.init
  if (list?.kind !== 'ArrayExpression') return ['declares no BADGE_HOSTS array']
  const elements = list.elements as readonly (Node | null)[]
  const hosts = elements.flatMap((element) => (element?.kind === 'Literal' && typeof element.value === 'string' ? [element.value] : []))
  const loose = elements.length - hosts.length
  const missing = BADGE_ORIGINS.map((origin) => parseURL(origin)?.hostname ?? origin).filter((host) => !hosts.includes(host))
  return [
    ...(loose === 0 ? [] : [`BADGE_HOSTS holds ${loose} element(s) that are not string literals`]),
    ...missing.map((host) => `BADGE_HOSTS lacks ${host}, which serves the repository's badges`),
  ]
}

export default defineRule<Options | undefined, MarkdownNode>({
  id: 'workspace/readme-badge-origins',
  language: 'markdown',
  fixable: false,
  create(context: RuleContext<Options | undefined, MarkdownNode>) {
    const path = context.file.path
    if (!DOCUMENTS.includes(basename(path))) return {}
    const exceptions = context.options?.exceptions ?? []
    const hostsFile = context.options?.badgeHostsFile
    const workspaceRoot = workspaceRootOf(dirname(path))
    return {
      root() {
        for (const image of images(context.file.text)) {
          if (!isForeignBadge(image.url, exceptions)) continue
          context.report({
            start: image.offset + image.column,
            at: { line: image.line, column: image.column, endLine: image.line, endColumn: image.column + image.url.length },
            message: `Badges come from the repository's own services (${BADGE_ORIGINS.join(', ')}); ${image.url} is served by another. Draw it there, or list its address prefix as an exception.`,
          })
        }
        if (hostsFile === undefined || workspaceRoot === null || dirname(path) !== workspaceRoot || basename(path) !== 'README.md') return
        const file = join(workspaceRoot, hostsFile)
        const problems = existsSync(file) ? badgeHostsProblems(readFileSync(file, 'utf8')) : ['is missing']
        for (const problem of problems)
          context.report({ start: 0, at: { line: 1, column: 0, endLine: 1, endColumn: 0 }, message: `${hostsFile} ${problem}` })
      },
    }
  },
})
