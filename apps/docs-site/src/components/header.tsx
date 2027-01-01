import { TrackedLink } from '@/components/analytics/tracked-link'
import { productHues } from '@/components/brand-cube/product-hues'
import { BrandLink } from '@/components/header/brand-link'
import { SearchControl } from '@/components/search/search-dialog'
import { CUBE_MODEL } from '@/lib/brand-cube/geometry'
import { cubePaletteCss } from '@/lib/brand-cube/palette'
import { ADDRESSES } from '@/lib/repository'
import Link from 'next/link'
import { docLayout } from '../lib/doc-layout'
import { navVisibility } from '../lib/nav-visibility'
import { mainNavLinks } from '../lib/navigation'
import { MobileMenu } from './mobile-menu'
import { ProductsMenu } from './products-menu'
import { ThemeToggle } from './theme-toggle'

/**
 * The header's own colours: the cube's, for the mark, and the published
 * mark's outline, per theme. Declared on the header so the drawings refer to
 * properties, and the theme class picks them with no script.
 */
const HEADER_CSS = [
  cubePaletteCss('.site-header', productHues()),
  `.site-header{--brand-outline:${CUBE_MODEL.palettes.light.outline}}`,
  `.dark .site-header{--brand-outline:${CUBE_MODEL.palettes.dark.outline}}`,
].join('')

/** Props for {@link Header}. */
export interface HeaderProps {
  /**
   * Width classes for the bar's inner row, for a page whose own shell is wider
   * than the default. Defaults to {@link docLayout.bar}.
   */
  width?: string
  /**
   * Whether the bar stands above the landing stage, where the staged demo's
   * hue enters its links from below and tints the rule beneath it. Off
   * everywhere else, so the chrome is the same colour on every other page.
   */
  staged?: boolean
}

export function Header({ width = docLayout.bar, staged = false }: HeaderProps = {}) {
  return (
    <header
      className={`site-header sticky top-0 z-50 border-b border-slate-200 bg-white/70 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/70 ${staged ? 'site-header--staged' : ''}`}
    >
      <style>{HEADER_CSS}</style>
      {/* note: The bar tracks the width of the page beneath it, or the logo and the search control stop lining up with the content they sit above. */}
      <div className={`flex h-16 items-center justify-between ${width} ${docLayout.gutter}`}>
        <div className="flex items-center gap-4">
          <MobileMenu staged={staged} />
          <BrandLink />
        </div>

        {/* why: One nav list feeds the header, the mobile menu, and the sitemap, so a new destination cannot reach one and miss the others */}
        <nav aria-label="Main" className={`items-center gap-6 lg:gap-8 ${navVisibility.headerLinks}`}>
          {/* why: the products lead the row because each is a way in of its own; the drawer lists the same three in its tree below the breakpoint */}
          <ProductsMenu />
          {mainNavLinks.map((link) => (
            <NavLink key={link.href} href={link.href}>
              {link.slug}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-3 sm:gap-4">
          <SearchControl />
          <div className={navVisibility.headerControls}>
            <ThemeToggle />
          </div>
          <TrackedLink
            href={ADDRESSES.repository.base}
            event={{ kind: 'repo', location: 'header' }}
            external
            ariaLabel="HyperFrontend on GitHub"
            className="text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
          >
            <GitHubIcon className="h-6 w-6" />
          </TrackedLink>
        </div>
      </div>
    </header>
  )
}

type NavLinkProps = { href: string; children: React.ReactNode }

function NavLink({ href, children }: NavLinkProps) {
  return (
    <Link
      href={href}
      className="site-nav-link text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
    >
      {children}
    </Link>
  )
}

type IconProps = { className?: string }

function GitHubIcon({ className }: IconProps) {
  return (
    <svg className={className} fill="currentColor" viewBox="0 0 24 24">
      <path
        fillRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
        clipRule="evenodd"
      />
    </svg>
  )
}
