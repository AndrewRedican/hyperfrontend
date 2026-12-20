import type { SizeDocs } from './docs'
import type { EntryView } from './entries'
import type { Sizes } from './metrics'
import type { SizeReportView, SizeVersion } from './report'
import { CATEGORY_LABELS, categoryOf, contentsTree } from './contents'
import { API_KIND_LABELS, exportDocs } from './docs'
import { codeEntries, entryViews, vendoredShare } from './entries'
import { formatDay, formatShare, formatSize, headlineText } from './format'
import { formatRows } from './formats'
import { publishedSizes } from './metrics'

/**
 * A version's size analysis as Markdown: everything the page draws and every
 * row it folds away, in tables, for a clipboard or an assistant.
 */

/** Where the Markdown's links lead. */
export interface MarkdownOrigins {
  /** The site's origin, which every documentation link is resolved against. */
  readonly site: string
  /** The address the report was read from. */
  readonly report: string
}

/**
 * A table, as Markdown. Its first columns hold names and are set to the left; every column after them holds figures and is set to the
 * right.
 *
 * @param head - The column headings
 * @param rows - The cells of each row
 * @param names - How many columns hold names
 * @returns The table's lines
 */
function table(head: readonly string[], rows: readonly (readonly string[])[], names = 1): string[] {
  const line = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`
  return [line(head), line(head.map((_, index) => (index < names ? '---' : '---:'))), ...rows.map(line)]
}

/**
 * Three figures as three cells.
 *
 * @param sizes - A thing's three figures, or null
 * @returns The cells, a dash each where there is no figure
 */
function cells(sizes: Sizes | null): string[] {
  return sizes === null ? ['–', '–', '–'] : sizes.map(formatSize)
}

/**
 * A name as code, linked where it has a page.
 *
 * @param name - What is written as code
 * @param href - Its page, or null
 * @returns The Markdown
 */
function named(name: string, href: string | null): string {
  return href === null ? `\`${name}\`` : `[\`${name}\`](${href})`
}

/**
 * The section of one entry point: what its bundle keeps of other packages, what it leaves external, and each export alone.
 *
 * @param entry - The entry point
 * @param docs - The package's documentation index
 * @param site - The site's origin
 * @returns The section's lines
 */
function entrySection(entry: EntryView, docs: SizeDocs, site: string): string[] {
  const vendored = (entry.composition?.parts ?? []).filter((part) => part.owner !== null)
  const lines = ['', `### \`${entry.specifier}\``, '']
  if (vendored.length > 0) {
    lines.push(`Vendored: ${vendored.map((part) => `\`${part.owner}\` (${formatShare(part.share, 1)})`).join(', ')}.`, '')
  }
  if (entry.external !== null && entry.external.length > 0) {
    lines.push(`External imports: ${entry.external.map((specifier) => `\`${specifier}\``).join(', ')}.`, '')
  }
  if (entry.exports.length === 0) return lines
  const rows = entry.exports.map((item) => {
    const found = exportDocs(docs, entry.subpath, item.name)
    return [
      named(item.name, found.href === null ? null : `${site}${found.href}`),
      found.kind === null ? '–' : API_KIND_LABELS[found.kind],
      ...cells(item.sizes),
    ]
  })
  return [...lines, ...table(['Export', 'Kind', 'min', 'min + gzip', 'min + brotli'], rows, 2)]
}

/**
 * A version's size analysis as Markdown.
 *
 * @param report - The version's size analysis
 * @param versions - Every measured version, newest first
 * @param docs - The package's documentation index
 * @param origins - See {@link MarkdownOrigins}.
 * @returns The document
 *
 * @example
 * ```typescript
 * reportMarkdown(report, versions, docs, { site: 'https://www.hyperfrontend.dev', report: 'https://stats.hyperfrontend.dev/v1/sizes/@hyperfrontend/forge/0.7.0' }).split('\n')[0]
 * // => '# Size of @hyperfrontend/forge 0.7.0'
 * ```
 */
export function reportMarkdown(report: SizeReportView, versions: readonly SizeVersion[], docs: SizeDocs, origins: MarkdownOrigins): string {
  const entries = entryViews(report)
  const code = codeEntries(entries)
  const day = formatDay(versions.find((version) => version.version === report.version)?.publishedAt ?? null)
  const entryRows = code.map((entry) => {
    const page = docs.entries[entry.subpath]?.href ?? null
    return [
      named(entry.specifier, page === null ? null : `${origins.site}${page}`),
      ...cells(entry.sizes),
      formatShare(vendoredShare(entry.composition), 1),
      `${entry.exports.length}`,
    ]
  })
  const kindRows = contentsTree(report).children.map((node) => [node.label, `${node.files}`, ...cells(node.sizes)])
  const formats = formatRows(report).map((row) => [row.label, `${row.files}`, ...cells(row.published), ...cells(row.minified)])
  const files = [...report.files]
    .sort((left, right) => right.raw - left.raw || left.path.localeCompare(right.path))
    .map((file) => [`\`${file.path}\``, CATEGORY_LABELS[categoryOf(file)], ...cells(publishedSizes(file))])
  const history = versions.map((version) => [
    version.version,
    formatDay(version.publishedAt) ?? '–',
    version.headline === null ? '–' : `${headlineText(version.headline)}${version.headline.kind === 'packed' ? ' packed' : ''}`,
    version.packed === null ? '–' : formatSize(version.packed),
    version.unpacked === null ? '–' : formatSize(version.unpacked),
    version.files === null ? '–' : `${version.files}`,
  ])
  const tools = report.toolchain
  return [
    `# Size of ${report.name} ${report.version}`,
    '',
    `${day === null ? '' : `Published ${day}. `}Report: ${origins.report}`,
    '',
    '## Publish size',
    '',
    ...table(['Packed', 'Unpacked', 'Files'], [[formatSize(report.packed), formatSize(report.unpacked), `${report.fileCount}`]], 0),
    '',
    ...table(['Kind', 'Files', 'raw', 'gzip', 'brotli'], kindRows),
    '',
    '## Entry points',
    '',
    'Each entry point bundled alone with every export kept, then minified. Vendored is the share of the bundle that is a copy of another package.',
    '',
    ...(entryRows.length === 0
      ? ['No entry point of this version bundles to code.']
      : table(['Entry point', 'min', 'min + gzip', 'min + brotli', 'Vendored', 'Exports'], entryRows)),
    '',
    '## Exports',
    '',
    'Each export bundled alone. Exports share code, so their sizes do not add up to the entry point.',
    ...code.flatMap((entry) => entrySection(entry, docs, origins.site)),
    '',
    '## Formats',
    '',
    'Published is every file of a format as the tarball holds it. Minified is the same code after terser, file by file, each browser bundle counted once.',
    '',
    ...table(['Format', 'Files', 'raw', 'gzip', 'brotli', 'min', 'min + gzip', 'min + brotli'], formats),
    '',
    '## Files',
    '',
    ...table(['File', 'Kind', 'raw', 'gzip', 'brotli'], files, 2),
    '',
    '## Versions',
    '',
    ...table(['Version', 'Published', 'Bundle (min)', 'Packed', 'Unpacked', 'Files'], history, 2),
    ...(tools === null
      ? []
      : [
          '',
          '## Method',
          '',
          `Measured with rollup ${tools.rollup}, terser ${tools.terser} and Node.js ${tools.node}; gzip at level 9, brotli at quality 11.`,
        ]),
    '',
  ].join('\n')
}
