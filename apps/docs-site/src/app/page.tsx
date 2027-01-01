import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { CubeHero } from '@/components/landing/cube-hero'
import { PackagesSection } from '@/components/landing/packages-section'
import { PitchBand } from '@/components/landing/pitch-band'

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main-content" className="flex-1">
        <CubeHero />
        <PitchBand />
        <PackagesSection />
      </main>
      <Footer />
    </div>
  )
}
