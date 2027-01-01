import type { ForgeDuty } from './forge-content'
import { H2 } from '@/components/heading-with-anchor'
import { PackageIcon } from '@/components/package/package-icon'
import { LEAVES_OUT, SENDS, SERVES } from './forge-content'
import { ForgeGlyphIcon } from './forge-glyph'

/** Props for {@link DutyColumn}. */
interface DutyColumnProps {
  /** The column's heading */
  heading: string
  /** Its duties */
  duties: readonly ForgeDuty[]
  /** Which side of the process it stands on, so its wires reach the process */
  side: 'in' | 'out'
}

/**
 * One side of the anatomy: the duties of one direction, each wired to the
 * process in the middle on a wide screen.
 *
 * @param props - See {@link DutyColumnProps}
 * @param props.heading - The column's heading
 * @param props.duties - Its duties
 * @param props.side - Which side it stands on
 * @returns The column
 */
function DutyColumn({ heading, duties, side }: DutyColumnProps) {
  const wire = side === 'in' ? 'forge-wire-in' : 'forge-wire-out'
  return (
    <div>
      <h3 className="font-mono text-xs font-semibold tracking-[0.16em] text-slate-500 uppercase dark:text-slate-400">{heading}</h3>
      <ul className="mt-4 grid gap-3">
        {duties.map((duty) => (
          <li
            key={duty.title}
            className={`forge-duty ${wire} relative rounded-xl border border-slate-200 bg-white/80 p-4 dark:border-slate-800 dark:bg-slate-900/60`}
          >
            <p className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
              <span className="forge-ink">
                <ForgeGlyphIcon glyph={duty.glyph} />
              </span>
              {duty.title}
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{duty.detail}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Props for {@link ForgeAnatomy}. */
export interface ForgeAnatomyProps {
  /** Forge's npm package, whose mark the process wears */
  packageName: string
}

/**
 * What one Forge instance does, drawn as the process it is: who it serves on
 * one side, what it sends out on the other, and beneath it, said as plainly,
 * what it leaves to other tools.
 *
 * @param props - See {@link ForgeAnatomyProps}
 * @param props.packageName - Forge's npm package, whose mark the process wears
 * @returns The section
 */
export function ForgeAnatomy({ packageName }: ForgeAnatomyProps) {
  return (
    <section aria-labelledby="forge-anatomy" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
      <div className="max-w-2xl">
        <H2 id="forge-anatomy" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          One process, one disk
        </H2>
        <p className="mt-3 text-lg text-slate-600 dark:text-slate-300">
          No database server and no container platform. It does the part of a Git platform that protects your work, and leaves out the rest.
        </p>
      </div>
      <div className="mt-10 grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1fr)_13rem_minmax(0,1fr)] lg:gap-12">
        <div className="lg:order-2">
          <div className="forge-core relative mx-auto flex max-w-xs flex-col items-center rounded-2xl border-2 px-6 py-8 text-center">
            <span className="forge-ink grid h-12 w-12 place-items-center rounded-xl bg-[color-mix(in_srgb,var(--cube-forge-ink)_14%,transparent)]">
              <PackageIcon packageName={packageName} className="h-7 w-7" />
            </span>
            <p className="mt-4 font-mono text-sm font-semibold text-slate-900 dark:text-white">forge serve</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Node.js and Git
              <br />
              one data directory
            </p>
          </div>
        </div>
        <div className="lg:order-1">
          <DutyColumn heading="Serves" duties={SERVES} side="in" />
        </div>
        <div className="lg:order-3">
          <DutyColumn heading="Sends on" duties={SENDS} side="out" />
        </div>
      </div>
      <aside
        aria-labelledby="forge-leaves-out"
        className="mt-12 rounded-2xl border border-dashed border-slate-300 p-6 lg:p-8 dark:border-slate-700"
      >
        <h3 id="forge-leaves-out" className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          What it leaves out
        </h3>
        <ul className="mt-4 grid gap-x-10 gap-y-3 text-sm leading-relaxed text-slate-600 md:grid-cols-2 dark:text-slate-300">
          {LEAVES_OUT.map((omission) => (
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
