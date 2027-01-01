import type { Omission, Station } from './workspace-content'
import { H2 } from '@/components/heading-with-anchor'

/** Props for {@link ChangeRail}. */
export interface ChangeRailProps {
  /** The stations, in the order a change meets them */
  stations: readonly Station[]
  /** What Workspace leaves out */
  leavesOut: readonly Omission[]
}

/** Props for {@link StationStop}. */
interface StationStopProps {
  /** Which station */
  station: Station
  /** Its place on the line, from zero */
  index: number
}

/**
 * One station: its stop on the line, what the reader gets there, the
 * command, how it works in a sentence, and where this repository does it.
 *
 * @param props - See {@link StationStopProps}
 * @param props.station - Which station
 * @param props.index - Its place on the line, from zero
 * @returns The list item
 */
function StationStop({ station, index }: StationStopProps) {
  return (
    <li className="relative flex gap-4 md:flex-col md:gap-5">
      <span className={`wp-stop mt-0.5 shrink-0 md:mt-0 ${station.id === 'select' ? 'wp-stop-now' : ''}`} aria-hidden="true" />
      <div className="wp-card min-w-0 flex-1 p-5">
        <p className="wp-step">
          {String(index + 1).padStart(2, '0')} · {station.name}
        </p>
        <h3 className="mt-2 font-display text-lg leading-snug font-semibold text-slate-900 dark:text-white">{station.benefit}</h3>
        <p className="wp-command mt-3 overflow-x-auto px-3 py-2 text-xs whitespace-nowrap">
          <span className="wp-prompt" aria-hidden="true">
            ${' '}
          </span>
          <code>{station.command}</code>
        </p>
        <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{station.detail}</p>
        <a
          href={station.proof.href}
          className="mt-4 inline-block text-sm font-medium text-slate-800 underline-offset-4 hover:underline dark:text-slate-100"
        >
          {station.proof.label} <span aria-hidden="true">→</span>
        </a>
      </div>
    </li>
  )
}

/**
 * The life of one change, drawn as the line it travels: commit, select,
 * check, release. It is the page's own figure, in the transit-line idiom of
 * the Workspace architecture, so a reader who goes deeper meets the same
 * picture. Under it, what Workspace leaves out, stated as plainly as what it
 * does, beside the tools a reader most likely knows.
 *
 * @param props - See {@link ChangeRailProps}
 * @param props.stations - The stations
 * @param props.leavesOut - What Workspace leaves out
 * @returns The section
 */
export function ChangeRail({ stations, leavesOut }: ChangeRailProps) {
  return (
    <section aria-labelledby="workspace-line" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
      <H2 id="workspace-line" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
        One command line, commit to release
      </H2>
      <p className="mt-3 max-w-2xl text-slate-600 dark:text-slate-400">
        Every stop is an hf target or a hook step, declared once, so a laptop and CI run the same commands.
      </p>
      <ol className="wp-rail mt-10 grid grid-cols-1 gap-6 md:grid-cols-4 md:gap-5">
        {stations.map((station, index) => (
          <StationStop key={station.id} station={station} index={index} />
        ))}
      </ol>
      <aside
        aria-labelledby="workspace-leaves-out"
        className="mt-12 rounded-2xl border border-dashed border-slate-300 p-6 lg:p-8 dark:border-slate-700"
      >
        <h3 id="workspace-leaves-out" className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          What it leaves out
        </h3>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
          Nx and Turborepo decide what a change affects project by project, and lean on a task cache to avoid repeating work. hf follows
          imports file by file instead, and keeps no cache. If a remote cache is what your CI needs, they fit better.
        </p>
        <ul className="mt-5 grid gap-x-10 gap-y-3 text-sm leading-relaxed text-slate-600 md:grid-cols-2 dark:text-slate-300">
          {leavesOut.map((omission) => (
            <li key={omission.what} className="flex gap-3">
              <span aria-hidden="true" className="mt-2.5 h-px w-3 shrink-0 bg-slate-400 dark:bg-slate-500" />
              <span>
                <strong className="font-semibold text-slate-800 dark:text-slate-100">{omission.what}</strong> {omission.instead}
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </section>
  )
}
