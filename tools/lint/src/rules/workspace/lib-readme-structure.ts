/**
 * A publishable library README carries the structure the site and the registry render: the
 * scoped title, the badge block, the opening description, the line of links to the package's
 * pages, the required sections in order, and a Key Features list shaped as labelled bullets.
 *
 * @module rules/workspace/lib-readme-structure
 */

import type { MarkdownNode, RuleContext } from '@hyperfrontend/linter'
import { existsSync } from 'node:fs'
import { basename, dirname, join, posix, relative, sep } from 'node:path'
import { defineRule } from '@hyperfrontend/linter'
import { libraryBadges } from '@hyperfrontend/package/readme/badges'
import { libraryLinksLine } from '@hyperfrontend/package/readme/links'
import { isPublishableLibrary, readPackageFile, readProjectFile, workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { parseGroups } from './shared/isomorphic.ts'
import { keyFeatureFindings } from './shared/key-features.ts'
import { badgeBlock, shortDescription, shownBadges } from './shared/readme.ts'

/** A heading and the content under it. */
interface Section {
  /** The heading level. */
  readonly level: number
  /** The heading text. */
  readonly title: string
  /** The 1-based line of the heading. */
  readonly startLine: number
  /** The 1-based line the section ends on. */
  readonly endLine: number
  /** The content under the heading, trimmed. */
  readonly content: string
}

/** A heading before its section is delimited. */
interface Heading {
  /** The heading level. */
  readonly level: number
  /** The heading text. */
  readonly title: string
  /** The 1-based line of the heading. */
  readonly startLine: number
}

/** A required section that was found, by its place among the level-two sections. */
interface Found {
  /** The name shown in messages. */
  readonly name: string
  /** The section's index among the level-two sections. */
  readonly index: number
}

/** A section the README must carry, by the pattern its heading matches. */
interface Required {
  /** What the heading must match. */
  readonly pattern: RegExp
  /** The name shown in messages. */
  readonly name: string
}

const SCOPE = '@hyperfrontend/'
const LIBRARIES_DIR = 'libs'

/** The level-two sections, in order. */
const REQUIRED_SECTIONS: readonly Required[] = [
  { pattern: /^what is @hyperfrontend\//i, name: 'What is @hyperfrontend/<name>?' },
  { pattern: /^why use @hyperfrontend\//i, name: 'Why Use @hyperfrontend/<name>?' },
  { pattern: /^installation$/i, name: 'Installation' },
  { pattern: /^quick start$/i, name: 'Quick Start' },
  { pattern: /^api overview$/i, name: 'API Overview' },
  { pattern: /^compatibility$/i, name: 'Compatibility' },
]

const KEY_FEATURES = /^key features$/i
const KEY_FEATURES_PARENT = /^what is/i

/**
 * The sections of a document: every ATX heading with the content up to the next heading of its
 * level or above.
 *
 * @param lines - The document's lines
 * @returns The sections in order
 */
function sectionsOf(lines: readonly string[]): Section[] {
  const headings: Heading[] = []
  lines.forEach((line, index) => {
    let level = 0
    while (level < line.length && level < 6 && line[level] === '#') level += 1
    if (level > 0 && line[level] === ' ') headings.push({ level, title: line.slice(level + 1).trim(), startLine: index + 1 })
  })
  return headings.map((heading, index) => {
    const next = headings.slice(index + 1).find((candidate) => candidate.level <= heading.level)
    const endLine = next === undefined ? lines.length : next.startLine - 1
    return { ...heading, endLine, content: lines.slice(heading.startLine, endLine).join('\n').trim() }
  })
}

/** A span of lines, 0-based, `end` exclusive. */
interface LineSpan {
  /** The first line. */
  readonly start: number
  /** The line after the last. */
  readonly end: number
}

/**
 * Whether a line of the opening is, or was, a line of links to the site: the current form, or
 * one of the `• 👉 See` lines it replaced.
 *
 * @param line - The line being read
 * @returns True when it opens on the pointing hand, bulleted or not
 */
function isLinkLine(line: string): boolean {
  const text = line.trim()
  return (text.startsWith('•') ? text.slice(1).trimStart() : text).startsWith('👉')
}

/**
 * Where the links line goes, and what it replaces: the run of link lines the opening already has,
 * blank lines between them included, or else the point just after the description.
 *
 * @param lines - The README's lines
 * @param descriptionLine - The 1-based line of the description, if there is one
 * @returns The lines to replace, or null when there is nowhere to put it
 */
function linksPlace(lines: readonly string[], descriptionLine: number | null): LineSpan | null {
  const heading = lines.findIndex((line) => line.startsWith('## '))
  const opening = heading === -1 ? lines.length : heading
  const found: number[] = []
  for (let index = 0; index < opening; index += 1) if (isLinkLine(lines[index])) found.push(index)
  if (found.length > 0) return { start: found[0], end: found[found.length - 1] + 1 }
  return descriptionLine === null ? null : { start: descriptionLine, end: descriptionLine }
}

export default defineRule<undefined, MarkdownNode>({
  id: 'workspace/lib-readme-structure',
  language: 'markdown',
  fixable: true,
  create(context: RuleContext<undefined, MarkdownNode>) {
    const path = context.file.path
    const root = dirname(path)
    if (basename(path) !== 'README.md' || !isPublishableLibrary(root)) return {}
    return {
      root(node) {
        const { start, end } = node.position
        const whole = {
          start: start.offset,
          end: end.offset,
          at: { line: start.line, column: start.column, endLine: end.line, endColumn: end.column },
        }
        const report = (message: string): void => context.report({ ...whole, message })
        const content = context.file.text
        const lines = content.split(/\r?\n/)
        const title = lines.find((line) => line.startsWith('# '))
        if (title === undefined) report('README must start with a title in format: # @hyperfrontend/<package-name>')
        else if (!title.slice(2).trim().startsWith(SCOPE) || title.slice(2).trim().length <= SCOPE.length) {
          report(`README title must be in format '# @hyperfrontend/<package-name>'. Found: '${title.slice(2).trim()}'`)
        }
        const badges = badgeBlock(content)
        if (badges === null) report('README must have a badges block with centered paragraphs (<p align="center">)')
        else {
          const shown = shownBadges(badges.text)
          const own = { project: readProjectFile(root)?.name ?? null, package: readPackageFile(root)?.name ?? null }
          // why: a package is isomorphic once any of its entry points is, which its project.json declares
          const isomorphic = parseGroups(readProjectFile(root)?.metadata?.['isomorphic']).length > 0
          const carried = libraryBadges(typeof own.package === 'string' ? own.package : '', isomorphic)
          for (const badge of carried) {
            const found = shown.filter((entry) => entry.badge === badge)
            if (found.length === 0) report(`Missing required badge: ${badge.name}`)
            const expected = badge.scope === 'project' ? own.project : badge.scope === 'package' ? own.package : null
            for (const { subject } of found) {
              if (expected !== null && subject !== expected)
                report(`The ${badge.name} names ${String(subject)}; this README's ${badge.scope} is ${expected}`)
            }
          }
          for (const { badge } of shown) {
            if (!carried.includes(badge)) report(`The ${badge.name} is not among the badges this package's README carries`)
          }
        }
        const description = shortDescription(content, badges?.endLine ?? 0)
        if (description === null) report('README must have a short description paragraph after the badges block')
        const packageName = readPackageFile(root)?.name
        const workspace = workspaceRootOf(root)
        // why: without a package name there is no guides filter to link and lib-pkg-fields reports the gap; outside libs/ the site has no page to link
        const slug =
          typeof packageName === 'string' && packageName !== '' && workspace !== null
            ? relative(join(workspace, LIBRARIES_DIR), root).split(sep).join(posix.sep)
            : '..'
        if (typeof packageName === 'string' && !slug.startsWith('..')) {
          const expected = libraryLinksLine({ docsSlug: slug, packageName, architecture: existsSync(join(root, 'ARCHITECTURE.md')) })
          const place = linksPlace(lines, description?.line ?? null)
          const current = place === null ? [] : lines.slice(place.start, place.end)
          if (current.length !== 1 || current[0] !== expected) {
            const message = `README must link the package's pages on the site in one line after its description, reading: ${expected}. Architecture is linked exactly when the package has an ARCHITECTURE.md. Run lint with --fix to write it.`
            if (place === null) report(message)
            else {
              const offsetOf = (line: number): number => lines.slice(0, line).reduce((sum, text) => sum + text.length + 1, 0)
              const insert = place.start === place.end
              const fix = {
                start: offsetOf(place.start),
                end: insert ? offsetOf(place.start) : offsetOf(place.end) - 1,
                text: insert ? `\n${expected}\n` : expected,
              }
              context.report({ ...whole, message, fix })
            }
          }
        }
        const sections = sectionsOf(lines)
        const level2 = sections.filter((section) => section.level === 2)
        const found: Found[] = []
        for (const required of REQUIRED_SECTIONS) {
          const section = level2.find((candidate) => required.pattern.test(candidate.title))
          if (section === undefined) {
            report(`README must have section: '${required.name}'`)
            continue
          }
          found.push({ name: required.name, index: level2.indexOf(section) })
          if (section.content === '') report(`README section '${required.name}' must have content`)
        }
        found.forEach((current, index) => {
          const next = found[index + 1]
          if (next !== undefined && current.index > next.index) {
            report(
              `README section '${current.name}' should appear before '${next.name}' (expected order: What is, Why Use, Installation, Quick Start, API Overview, Compatibility)`
            )
          }
        })
        const parent = level2.find((section) => KEY_FEATURES_PARENT.test(section.title))
        if (parent === undefined) return
        const features = sections.find(
          (section) =>
            section.level === 3 &&
            section.startLine > parent.startLine &&
            section.startLine < parent.endLine &&
            KEY_FEATURES.test(section.title)
        )
        if (features === undefined) {
          report(`README must have subsection 'Key Features' under '${parent.title}'`)
          return
        }
        if (!features.content.split(/\r?\n/).some((line) => line.trimStart().startsWith('- **')))
          report("Key Features section must have a bullet list (lines starting with '- **')")
        let offset = 0
        const offsets = lines.map((line) => {
          const at = offset
          offset += line.length + 1
          return at
        })
        for (const problem of keyFeatureFindings(lines, features.startLine, features.endLine)) {
          context.report({ start: offsets[problem.line - 1], message: problem.message, at: { line: problem.line, column: 0 } })
        }
      },
    }
  },
})
