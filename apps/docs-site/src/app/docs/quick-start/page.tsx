import { Breadcrumb } from '@/components/breadcrumb'
import { CodeBlock } from '@/components/code-block'
import { DocsContentWrapper } from '@/components/docs-content-wrapper'
import { H1, H2 } from '@/components/heading-with-anchor'
import { StepMarker } from '@/components/step-marker'
import { getPageMetadata } from '@/lib/metadata'
import { getProduct } from '@/lib/products'
import Link from 'next/link'

export const metadata = getPageMetadata({
  title: 'Features Quick Start',
  description:
    'Get a micro-frontend feature running with @hyperfrontend/features in under 5 minutes, from install to a shell any host can embed.',
  path: '/docs/quick-start/',
})

/** Where a reader goes once the feature runs, the security model first because it says what remains theirs before they ship. */
const NEXT_STEPS = [
  {
    title: 'Security Model',
    href: '/docs/core-concepts/security',
    description: 'What the protocol enforces before you ship, and what remains yours.',
  },
  { title: 'Core Concepts', href: '/docs/core-concepts', description: 'Features, hosts, contracts, channels and the isolation model.' },
  {
    title: 'Features Architecture',
    href: getProduct('features').architectureRoute,
    description: 'How the libraries under Features compose.',
  },
  { title: 'Live Demos', href: '/demos', description: 'Independently built apps running together in one page.' },
  {
    title: 'Microfrontends from First Principles',
    href: '/articles/microfrontends-from-first-principles',
    description: 'Why this boundary, argued from scratch.',
  },
  { title: 'Nexus Library', href: '/docs/libraries/nexus', description: 'Deep dive into the messaging API.' },
] as const

export default function QuickStartPage() {
  return (
    <DocsContentWrapper>
      <Breadcrumb />

      <H1 className="font-display text-4xl font-bold tracking-tight text-slate-900 dark:text-white">Features Quick Start</H1>
      <p className="mt-4 text-lg text-slate-600 dark:text-slate-400">
        Get a micro-frontend feature running with{' '}
        <Link href={getProduct('features').docsRoute} className="text-primary-600 hover:underline dark:text-primary-400">
          @hyperfrontend/features
        </Link>{' '}
        in under 5 minutes.
      </p>

      {/* why: the cheapest failure to prevent is a team adopting an architecture that does not fit them, so the fit check sits above installation rather than in the sidebar competing as a destination */}
      {/* why: it is also the one thing on this page a reader can skip past without noticing, so it is built like the fit assessment's own verdict — the mark stands in a panel of its own and fills the height beside the words, and orients itself once on arrival. A glyph the size of the body text reads as decoration on a link; this reads as a decision. */}
      <Link
        href="/docs/is-hyperfrontend-right-for-you"
        className="mt-8 flex flex-col gap-4 overflow-hidden rounded-xl border border-primary-200 bg-primary-50/60 transition-colors hover:border-primary-400 hover:bg-primary-50 dark:border-primary-900 dark:bg-primary-950/30 dark:hover:border-primary-700 dark:hover:bg-primary-950/50 sm:flex-row sm:items-stretch sm:gap-6"
      >
        <span className="flex shrink-0 items-stretch justify-center bg-primary-100 px-6 py-5 dark:bg-primary-900/40 sm:py-6">
          <CompassIcon className="h-16 w-16 self-center text-primary-600 dark:text-primary-400 sm:h-auto sm:w-auto sm:min-h-26 sm:self-stretch" />
        </span>
        <span className="block min-w-0 flex-1 px-6 pb-5 sm:py-6 sm:pl-0 sm:pr-7">
          <span className="block font-semibold text-slate-900 dark:text-white">First, check this is the right fit</span>
          <span className="mt-1 block text-sm text-slate-600 dark:text-slate-400">
            Ten minutes now beats a rewrite later. Answer a few questions about your systems and teams to find out whether Features suits
            your situation, and what fits better if it does not.
          </span>
        </span>
      </Link>

      {/* Prerequisites */}
      <section className="mt-12">
        <H2 className="text-2xl font-bold text-slate-900 dark:text-white">Prerequisites</H2>
        <p className="mt-3 text-slate-600 dark:text-slate-400">Before you begin, ensure you have:</p>
        <ul className="mt-4 space-y-2 text-slate-600 dark:text-slate-400">
          <li className="flex items-start gap-2">
            <CheckIcon className="mt-1 h-4 w-4 shrink-0 text-green-500" />
            <span>
              <Link href="/docs/node-support" className="text-primary-600 hover:underline dark:text-primary-400">
                Node.js 22.24 or later
              </Link>{' '}
              and npm/yarn/pnpm
            </span>
          </li>
          <li className="flex items-start gap-2">
            <CheckIcon className="mt-1 h-4 w-4 shrink-0 text-green-500" />
            <span>An existing web application you want to convert into a feature (or a fresh project)</span>
          </li>
        </ul>
      </section>

      {/* Step 1 */}
      <section className="mt-12">
        <div className="flex items-center gap-3">
          <StepMarker number={1} size="md" />
          <H2 id="install-the-package" className="text-2xl font-bold text-slate-900 dark:text-white">
            Install the package
          </H2>
        </div>
        <div className="mt-4 pl-11">
          <p className="text-slate-600 dark:text-slate-400">Add the package to your project:</p>
          <CodeBlock code="npm install @hyperfrontend/features" />
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            It bundles <code>@hyperfrontend/nexus</code> and its other direct dependencies, so your app takes on no transitive install
            burden.
          </p>
        </div>
      </section>

      {/* Step 2 */}
      <section className="mt-10">
        <div className="flex items-center gap-3">
          <StepMarker number={2} size="md" />
          <H2 id="initialize-a-feature" className="text-2xl font-bold text-slate-900 dark:text-white">
            Initialize a feature
          </H2>
        </div>
        <div className="mt-4 pl-11">
          <p className="text-slate-600 dark:text-slate-400">Convert an existing application into a HyperFrontend feature:</p>
          <CodeBlock code="npx @hyperfrontend/features init" />
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            This scaffolds the <em>hostee</em> glue module, the feature side of the boundary, into your app and wires it into the entry
            file, alongside your feature contract. The vocabulary is defined in{' '}
            <Link href="/docs/core-concepts" className="text-primary-600 hover:underline dark:text-primary-400">
              Core Concepts
            </Link>
            .
          </p>
        </div>
      </section>

      {/* Step 3 */}
      <section className="mt-10">
        <div className="flex items-center gap-3">
          <StepMarker number={3} size="md" />
          <H2 id="build-a-shell" className="text-2xl font-bold text-slate-900 dark:text-white">
            Build a shell
          </H2>
        </div>
        <div className="mt-4 pl-11">
          <p className="text-slate-600 dark:text-slate-400">Generate a self-contained shell package that any host can install:</p>
          <CodeBlock code="npx @hyperfrontend/features build --protocol v4" />
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            The shell inlines the contract and bundles its dependencies, so the host installs one package and takes on no transitive deps.
            The security envelope is an explicit choice: the build bakes in whichever protocol you pass, <code>v3</code> or <code>v4</code>.
            With <code>v4</code> the host and the feature each supply the same <code>sharedKey</code> of at least 16 characters when they
            open the channel.
          </p>
        </div>
      </section>

      {/* Step 4 */}
      <section className="mt-10">
        <div className="flex items-center gap-3">
          <StepMarker number={4} size="md" />
          <H2 id="run-it" className="text-2xl font-bold text-slate-900 dark:text-white">
            Run it
          </H2>
        </div>
        <div className="mt-4 pl-11">
          <p className="text-slate-600 dark:text-slate-400">Serve your apps with the debug UI and watch the feature load:</p>
          <CodeBlock code="npx @hyperfrontend/features dev" />
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            This starts one static server per app plus an in-browser debug UI for inspecting host/hostee message traffic, display modes, and
            the security envelope.
          </p>
        </div>
      </section>

      {/* Next Steps */}
      <section className="mt-12 rounded-xl border border-slate-200 bg-slate-50 p-6 dark:border-slate-700 dark:bg-slate-800/50">
        <H2 className="text-xl font-bold text-slate-900 dark:text-white">Next Steps</H2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {NEXT_STEPS.map((step) => (
            <Link
              key={step.href}
              href={step.href}
              className="group rounded-lg border border-slate-200 bg-white p-4 transition-colors hover:border-primary-300 hover:bg-primary-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-primary-700 dark:hover:bg-primary-950/30"
            >
              <h3 className="font-semibold text-slate-900 group-hover:text-primary-600 dark:text-white dark:group-hover:text-primary-400">
                {step.title}
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{step.description}</p>
            </Link>
          ))}
        </div>
      </section>
    </DocsContentWrapper>
  )
}

type CheckIconProps = { className?: string }

function CompassIcon({ className }: CheckIconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.6} stroke="currentColor" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z" />
      {/* why: only the needle turns, and only once — the dial it turns inside is what makes the motion read as a compass finding north rather than as something still loading */}
      <path className="compass-needle" strokeLinecap="round" strokeLinejoin="round" d="m14.6 9.4-1.5 4.1-4.1 1.5 1.5-4.1 4.1-1.5Z" />
    </svg>
  )
}

function CheckIcon({ className }: CheckIconProps) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="currentColor">
      <path
        fillRule="evenodd"
        d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
        clipRule="evenodd"
      />
    </svg>
  )
}
