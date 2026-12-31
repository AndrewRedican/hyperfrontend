import { Footer } from '@/components/footer'
import { Header } from '@/components/header'
import { LandingDiscoverySection } from '@/components/landing-discovery-section'
import { CubeHero } from '@/components/landing/cube-hero'
import { PackagesSection } from '@/components/landing/packages-section'

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main id="main-content" className="flex-1">
        <CubeHero />
        <LandingDiscoverySection />
        <PackagesSection />
      </main>
      <Footer />
    </div>
  )
}
