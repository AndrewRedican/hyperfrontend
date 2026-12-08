'use client'

import type { SizeReportView, SizeVersion } from '@/lib/size/report'
import { STATISTICS_ORIGIN } from '@/lib/site'
import { readSizeReport, readSizeVersions } from '@/lib/size/report'
import { formatRows, formatSize } from '@/lib/size/views'
import { useEffect, useState } from 'react'
import { abs, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { SizeTreemap } from './size-treemap'

/** Props for {@link SizeAnalysis}. */
export interface SizeAnalysisProps {
  /** The package's full name */
  packageName: string
}

/** What the page shows while it asks, and when it cannot. */
type Loading = 'loading' | 'unavailable'

/**
 * Asks the statistics service for a JSON answer.
 *
 * @param path - The path below the service's origin
 * @param signal - Aborts the request when the page is left
 * @returns The parsed body of a 200, or null for any other answer
 */
async function ask(path: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`${STATISTICS_ORIGIN}${path}`, { signal })
  return response.status === 200 ? response.json() : null
}

/**
 * A figure and its change from the previous version's.
 *
 * @param now - This version's figure, or null
 * @param before - The previous verified version's, or null
 * @param format - How the figure is written
 * @returns The figure, and the change where both are known
 */
function withChange(now: number | null, before: number | null, format: (value: number) => string): string {
  if (now === null) return 'n/a'
  if (before === null || before === now) return format(now)
  return `${format(now)} (${now > before ? '+' : '-'}${format(abs(now - before))})`
}

/**
 * The size analysis of one package: the headline strip with its version
 * picker, the formats table, the treemap, every export alone and the history.
 *
 * The page is a static shell; everything here is asked of the statistics
 * service in the browser, as the live downloads are. The exports section's
 * anchor is in the shell, so a link to it lands before the data does.
 * @param props - See {@link SizeAnalysisProps}.
 * @param props.packageName - The package's full name
 * @returns The analysis, or a line saying why there is none yet.
 */
export function SizeAnalysis({ packageName }: SizeAnalysisProps) {
  const [versions, setVersions] = useState<SizeVersion[] | Loading>('loading')
  const [selected, setSelected] = useState<string | null>(null)
  const [report, setReport] = useState<SizeReportView | Loading>('loading')

  useEffect(() => {
    const controller = new AbortController()
    ask(`/v1/sizes/${packageName}`, controller.signal).then(
      (body) => {
        const listed = (readSizeVersions(body) ?? []).filter((entry) => entry.state === 'verified')
        setVersions(listed)
        setSelected(listed[0]?.version ?? null)
      },
      // why: a service that cannot be reached leaves the shell and says so, the same answer for every way a request fails
      () => setVersions('unavailable')
    )
    return () => controller.abort()
  }, [packageName])

  useEffect(() => {
    if (selected === null) return
    const controller = new AbortController()
    setReport('loading')
    ask(`/v1/sizes/${packageName}/${selected}`, controller.signal).then(
      (body) => setReport(readSizeReport(body) ?? 'unavailable'),
      () => setReport('unavailable')
    )
    return () => controller.abort()
  }, [packageName, selected])

  const listed = typeof versions === 'string' ? [] : versions
  const index = listed.findIndex((entry) => entry.version === selected)
  const current = listed[index] ?? null
  const previous = listed[index + 1] ?? null
  const shown = typeof report === 'string' ? null : report
  const note =
    versions === 'loading'
      ? 'Asking the statistics service for the measured versions…'
      : versions === 'unavailable'
        ? 'The statistics service could not be reached; the analysis shows here once it answers.'
        : listed.length === 0
          ? 'No version of this package has a verified size report yet. Each version is measured once it is on npm.'
          : report === 'loading'
            ? 'Loading the report…'
            : report === 'unavailable'
              ? 'The report of this version could not be read.'
              : null

  return (
    <div className="mt-8 space-y-12">
      {note !== null && <p className="text-slate-600 dark:text-slate-400">{note}</p>}

      {current !== null && (
        <section aria-labelledby="size-headline">
          <h2 id="size-headline" className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            At a glance
          </h2>
          <label className="mt-3 flex items-center gap-2 text-sm">
            Version
            <select
              className="rounded-md border border-slate-300 bg-transparent px-2 py-1 dark:border-slate-600"
              value={selected ?? ''}
              onChange={(event) => setSelected(event.target.value)}
            >
              {listed.map((entry) => (
                <option key={entry.version} value={entry.version}>
                  {entry.version}
                </option>
              ))}
            </select>
          </label>
          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              [
                current.headline?.kind === 'packed' ? 'Packed size (headline)' : 'Minified size',
                current.headline?.bytes ?? null,
                previous?.headline?.bytes ?? null,
                formatSize,
              ],
              ['Packed', current.packed, previous?.packed ?? null, formatSize],
              ['Unpacked', current.unpacked, previous?.unpacked ?? null, formatSize],
              ['Files', current.files, previous?.files ?? null, (value: number) => `${value}`],
            ].map(([label, now, before, format]) => (
              <div key={label as string}>
                <dt className="text-sm text-slate-600 dark:text-slate-400">{label as string}</dt>
                <dd className="font-mono text-lg text-slate-900 dark:text-white">
                  {withChange(now as number | null, before as number | null, format as (value: number) => string)}
                </dd>
              </div>
            ))}
          </dl>
          {previous !== null && previous.format !== current.format && (
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              {`${previous.version} was measured by an earlier analyser (format ${previous.format}, now ${current.format}): the changes compare two methods as well as two versions.`}
            </p>
          )}
        </section>
      )}

      {shown !== null && (
        <section aria-labelledby="size-formats">
          <h2 id="size-formats" className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Formats
          </h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th scope="col" rowSpan={2}>
                    Format
                  </th>
                  <th scope="colgroup" colSpan={3}>
                    As shipped
                  </th>
                  <th scope="colgroup" colSpan={3}>
                    As loaded
                  </th>
                </tr>
                <tr>
                  {['raw', 'gzip', 'brotli', 'minified', 'min+gzip', 'min+brotli'].map((name) => (
                    <th key={name} scope="col" className="font-normal text-slate-600 dark:text-slate-400">
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono">
                {formatRows(shown).map((row) => (
                  <tr key={row.label}>
                    <th scope="row" className="font-sans font-medium">{`${row.label} (${row.files})`}</th>
                    {row.shipped.map((value, column) => (
                      <td key={`s${column}`}>{formatSize(value)}</td>
                    ))}
                    {(row.loaded ?? [null, null, null]).map((value, column) => (
                      <td key={`l${column}`}>{value === null ? '' : formatSize(value)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            The loaded columns add up files minified one by one, which is not the size of any bundle: what a bundler keeps of each entry is
            under Exports.
          </p>
        </section>
      )}

      {shown !== null && (
        <section aria-labelledby="size-treemap">
          <h2 id="size-treemap" className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            Where the bytes are
          </h2>
          <div className="mt-4">
            <SizeTreemap report={shown} />
          </div>
        </section>
      )}

      <section id="exports" aria-labelledby="size-exports">
        <h2 id="size-exports" className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
          Exports
        </h2>
        <p className="mt-2 text-slate-600 dark:text-slate-400">
          Each export imported alone, bundled with rollup and minified with terser, as a share of its whole entry: this is how far a bundler
          can shake the package.
        </p>
        {shown?.entries.map((entry) =>
          entry.bundle === null || entry.exports === null ? null : (
            <div key={entry.subpath} className="mt-6 overflow-x-auto">
              <h3 className="font-mono text-lg text-slate-900 dark:text-white">{`${entry.subpath}: ${formatSize(entry.bundle.min)} minified, ${formatSize(entry.bundle.minGzip)} min+gzip`}</h3>
              <table className="mt-2 w-full text-left text-sm">
                <thead>
                  <tr>
                    <th scope="col">Export</th>
                    <th scope="col">minified</th>
                    <th scope="col">min+gzip</th>
                    <th scope="col">share of the entry</th>
                    <th scope="col">files kept</th>
                  </tr>
                </thead>
                <tbody className="font-mono">
                  {[...entry.exports]
                    .sort((left, right) => right.min - left.min)
                    .map((item) => (
                      <tr key={item.name}>
                        <th scope="row">{item.name}</th>
                        <td>{formatSize(item.min)}</td>
                        <td>{formatSize(item.minGzip)}</td>
                        <td>{`${((item.min / max(entry.bundle?.min ?? 1, 1)) * 100).toFixed(0)}%`}</td>
                        <td>{item.files.length}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>

      {listed.length > 0 && (
        <section aria-labelledby="size-history">
          <h2 id="size-history" className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            History
          </h2>
          <table className="mt-4 w-full text-left text-sm">
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Headline</th>
                <th scope="col">Packed</th>
                <th scope="col">Analyser format</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {listed.map((entry) => (
                <tr key={entry.version}>
                  <th scope="row">{entry.version}</th>
                  <td>{entry.headline === null ? 'n/a' : formatSize(entry.headline.bytes)}</td>
                  <td>{entry.packed === null ? 'n/a' : formatSize(entry.packed)}</td>
                  <td>{entry.format}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}
