import { CodeBlock } from '@/components/code-block'
import { canonicalHref } from '@/lib/canonical-href'

/** The feature team's side of the package's quick start, as its README writes it. */
const FEATURE_CODE = `import { createFeature } from '@hyperfrontend/features/hostee'

const feature = createFeature({
  name: 'clock',
  contract: { emitted: [{ type: 'tick' }], accepted: [{ type: 'set-timezone' }] },
})

await feature.ready()
feature.on('set-timezone', ({ tz }) => render(tz))
setInterval(() => feature.send('tick', Date.now()), 1000)`

/** The host team's side of the same quick start. */
const HOST_CODE = `import { builtInDisplayModes, createShell, DisplayMode } from '@hyperfrontend/features/host'

const shell = createShell({
  modes: builtInDisplayModes,
  url: 'https://features.example.com/clock',
  container: '#clock-slot',
  displayMode: DisplayMode.Embedded,
})

shell.on('tick', (time) => console.log('feature said', time))
shell.open()
shell.send('set-timezone', { tz: 'UTC' })`

/** The messages the example's contract declares, as they cross between the two panels. */
const CROSSINGS = [
  { type: 'tick', from: 'feature', label: 'feature → host' },
  { type: 'set-timezone', from: 'host', label: 'host → feature' },
] as const

/** What the contract and the frame guarantee around that code, each linked to where the architecture explains it. */
const GUARANTEES = [
  {
    title: 'Enforced on both sides',
    body: 'A send outside the contract throws, a payload that fails its schema is dropped, and an incompatible version refuses the connection.',
    href: '/docs/libraries/features/architecture#opening-a-session',
  },
  {
    title: 'The host owns the frame',
    body: 'Embedded, dialog, popup or standalone, sized by the host in exact pixels. A mode the feature never declared is a type error.',
    href: '/docs/libraries/features/architecture#display-modes',
  },
  {
    title: 'Liveness you can act on',
    body: 'A heartbeat judged in four states tells the host a feature fell silent, and a polite close lets it send unsaved work first.',
    href: '/docs/libraries/features/architecture#liveness',
  },
  {
    title: 'One package per feature',
    body: 'hf build bundles the runtime, the contract and the feature’s URL into a shell package that installs nothing else.',
    href: '/docs/libraries/features/architecture#shell-generation',
  },
] as const

/**
 * The contract as code: the feature team's app and the host team's page as
 * two turns of one conversation, offset to either side, with the two messages
 * their contract declares crossing the gap between them, and what the runtime
 * guarantees around those few lines.
 *
 * The code is the package's own quick start, word for word, so the page shows
 * nothing the README does not already stand behind.
 * @returns The section body.
 */
export function ContractExample() {
  return (
    <>
      <div className="mt-10 flex flex-col">
        <CodePanel team="Feature team" where="in the feature app" code={FEATURE_CODE} className="lg:mr-[22%]" />
        <div className="relative flex justify-center py-5 lg:py-6" aria-label="What crosses the boundary">
          <span aria-hidden="true" className="fx-wire absolute inset-y-0 left-1/2 border-l border-dashed" />
          <ul className="relative flex flex-wrap justify-center gap-3 sm:gap-6">
            {CROSSINGS.map((crossing) => (
              <li
                key={crossing.type}
                className="flex items-center gap-2 rounded-full bg-white py-1 pr-3 pl-1 shadow-sm ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700"
              >
                <span className="fx-msg rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold">{crossing.type}</span>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  <span aria-hidden="true" className="fx-ink mr-1">
                    {crossing.from === 'feature' ? '↓' : '↑'}
                  </span>
                  {crossing.label}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <CodePanel team="Host team" where="in the host page" code={HOST_CODE} className="lg:ml-[22%]" />
      </div>
      <ul className="mt-8 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
        {GUARANTEES.map((guarantee, index) => (
          <li key={guarantee.title} className="flex gap-3">
            <span className="fx-ink mt-0.5 shrink-0 font-mono text-xs font-semibold">{`0${index + 1}`}</span>
            <span className="min-w-0">
              <a href={canonicalHref(guarantee.href)} className="group font-display font-semibold text-slate-900 dark:text-white">
                {guarantee.title}
                <span aria-hidden="true" className="ml-1 inline-block text-slate-400 transition-transform group-hover:translate-x-0.5">
                  →
                </span>
              </a>
              <span className="mt-1 block text-sm leading-relaxed text-slate-600 dark:text-slate-400">{guarantee.body}</span>
            </span>
          </li>
        ))}
      </ul>
    </>
  )
}

/** Props for {@link CodePanel}. */
interface CodePanelProps {
  /** Whose code it is */
  team: string
  /** Where the code runs */
  where: string
  /** The code */
  code: string
  /** Extra classes, for the panel's offset */
  className?: string
}

/**
 * One team's side of the example: who writes it, where it runs, and the code.
 * @param props - See {@link CodePanelProps}.
 * @param props.team - Whose code it is
 * @param props.where - Where the code runs
 * @param props.code - The code
 * @param props.className - Extra classes
 * @returns The panel.
 */
function CodePanel({ team, where, code, className = '' }: CodePanelProps) {
  return (
    <div className={`fx-card flex min-w-0 flex-col rounded-2xl border p-3 sm:p-5 ${className}`}>
      <p className="flex items-baseline gap-2">
        <span className="font-mono text-[11px] font-medium tracking-[0.16em] text-slate-700 uppercase dark:text-slate-200">{team}</span>
        <span className="text-xs text-slate-500 dark:text-slate-400">{where}</span>
      </p>
      <CodeBlock code={code} language="typescript" layout="full" className="mt-3 flex-1" />
    </div>
  )
}
