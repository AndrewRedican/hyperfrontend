import type { ReactNode } from 'react'
import { Caps, Connector, FigureFrame } from './figure-kit'

/** One file the build reads or writes, and what it holds. */
interface File {
  /** Its name */
  name: string
  /** What it holds */
  holds?: string
}

/** What the build reads from the feature project. */
const INPUTS: readonly File[] = [
  { name: 'feature.config.*', holds: 'name · version · url · display · permissions · protocol' },
  { name: '*.contract.{json,ts,js}' },
]

/** What the generators stage. */
const STAGED: readonly File[] = [
  { name: 'entry source', holds: 'contract inlined · types narrowed to the declared modes' },
  { name: 'package.json' },
  { name: 'README.md', holds: 'usage · protocol · permissions' },
  { name: 'metadata.json' },
]

/** What the build publishes. */
const OUTPUTS: readonly File[] = [{ name: 'ESM + CJS bundle', holds: 'dependencies inlined' }, { name: 'npm pack → tarball' }]

/** Props for {@link Column}. */
interface ColumnProps {
  /** What the column is */
  title: ReactNode
  /** Its files */
  files: readonly File[]
  /** Whether it is the product's own step */
  own?: boolean
}

/**
 * One stage of the build as a card listing its files.
 *
 * @param props - See {@link ColumnProps}
 * @param props.title - What the stage is
 * @param props.files - Its files
 * @param props.own - Whether it is the product's own step
 * @returns The card
 */
function Column({ title, files, own = false }: ColumnProps) {
  return (
    <div className={`pa-station flex min-w-0 flex-1 flex-col rounded-xl border px-3.5 py-3 ${own ? 'pa-own' : ''}`}>
      <Caps>{title}</Caps>
      <ul className="mt-2 flex flex-col gap-2">
        {files.map((file) => (
          <li key={file.name} className="flex gap-2">
            <svg viewBox="0 0 12 14" className="pa-file mt-0.5 h-3.5 w-3 shrink-0" aria-hidden="true">
              <path d="M1.5 1.5h6l3 3v8h-9zM7.5 1.5v3h3" />
            </svg>
            <div className="min-w-0">
              <div className="font-mono text-[0.78rem] font-semibold text-slate-900 dark:text-white">{file.name}</div>
              {file.holds ? <div className="text-xs leading-snug text-slate-500 dark:text-slate-400">{file.holds}</div> : null}
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * `hf build` as three stages of files: what the feature project holds, what
 * the generators stage from it, and what is packed for a host, ending in the
 * one package a host installs.
 *
 * @returns The figure
 */
export function FeaturesShellBuild() {
  return (
    <FigureFrame label="hf build. From the feature project's config and contract, the generators stage the entry source, package.json, README.md and metadata.json; the build bundles ESM and CJS with dependencies inlined and packs a tarball; the host installs that one package and calls createFeatureShell().">
      <div className="flex flex-col items-stretch @2xl:flex-row">
        <Column title="feature project" files={INPUTS} />
        <Connector />
        <Column own title="hf build · generators" files={STAGED} />
        <Connector />
        <Column title="publishable artifact" files={OUTPUTS} />
      </div>
      <Connector down dashed label="the host installs one package" />
      <div className="pa-station mx-auto max-w-xs rounded-xl border px-3.5 py-2.5 text-center">
        <Caps>host app</Caps>
        <code className="mt-1 block font-mono text-[0.8rem] font-semibold text-slate-900 dark:text-white">createFeatureShell()</code>
      </div>
    </FigureFrame>
  )
}
