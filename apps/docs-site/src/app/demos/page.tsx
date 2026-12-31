import { DemosCatalogue } from '@/components/demos/demos-catalogue'
import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { DEMO_MANIFEST } from '@/lib/demo-manifest'
import { getPageMetadata } from '@/lib/metadata'

export const metadata = getPageMetadata({
  title: 'Live Demos',
  description:
    'Interactive demonstrations of independently deployed feature apps composed across frameworks and origin boundaries, each with its source.',
  path: '/demos/',
})

/**
 * The demos catalogue: every demo as a card, each live one opening on a page of its own.
 * @returns The page markup.
 */
export default function DemosPage() {
  return (
    <>
      <Header />
      <main id="main-content" className="mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
        <header className="mb-10 max-w-2xl">
          <h1 className="font-display text-4xl font-bold text-slate-900 dark:text-white">Live Demos</h1>
          <p className="mt-3 text-base text-slate-600 dark:text-slate-400">
            Each demo is a real feature app on its own origin, embedded through its generated shell. Open one to play with it and drive its
            session from the host console.
          </p>
        </header>
        <DemosCatalogue entries={DEMO_MANIFEST} />
      </main>
      <Footer />
    </>
  )
}
