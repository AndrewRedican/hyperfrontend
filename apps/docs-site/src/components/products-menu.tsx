'use client'

import { ProductsGlyph } from '@/components/header/products-glyph'
import { HuedPackageMark } from '@/components/package/hued-package-mark'
import { ECOSYSTEM_ALTITUDES } from '@/lib/ecosystem'
import { productNavLinks } from '@/lib/navigation'
import { UMBRELLA } from '@/lib/products'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

/** Props for {@link ProductsMenu}. */
export interface ProductsMenuProps {
  /** Whether the header suggests the products as the reader's next step. */
  recommended?: boolean
}

/**
 * The header's way into the three products, and past them to the libraries.
 *
 * A disclosure rather than a menu: a button that shows and hides a short list
 * of ordinary links, which is the pattern assistive technology expects of site
 * navigation, so Tab moves through the links and no arrow-key model has to be
 * learned. Each product is shown with its anchor package's mark and its
 * proposition, so a reader can tell the three apart before choosing; the last
 * row is the focused libraries, which stand on their own and are not a fourth
 * product.
 *
 * The button carries the products' cube instead of a caret: it sets the
 * control apart from the plain links beside it and says what is inside, and
 * its faces part as the panel opens. The panel unrolls downward out of the
 * button and rolls back up into it in a quarter of a second. The motion is a
 * transition, so reversing it halfway, by a second click or Escape, turns it
 * back from wherever it is; and the closed panel is hidden from the keyboard
 * and from assistive technology as soon as it has finished closing.
 *
 * It closes on Escape (returning focus to the button), on a click outside it,
 * when focus leaves it, and when the route changes.
 * @param props - See {@link ProductsMenuProps}
 * @param props.recommended - Whether to suggest the products as the next step
 * @returns The products disclosure
 */
export function ProductsMenu({ recommended = false }: ProductsMenuProps) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const glyphId = useId().replace(/:/g, '')
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const pathname = usePathname()
  const page = pathname.replace(/\/$/, '')
  const current = productNavLinks.some((product) => page === product.href || page.startsWith(`${product.href}/`))

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!open) return undefined
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const onBlur = useCallback((event: React.FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false)
  }, [])

  return (
    <div ref={rootRef} className="relative" onBlur={onBlur}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
        data-recommended={recommended && !current ? '' : undefined}
        data-current={current ? '' : undefined}
        className="header-link header-link--trigger nav-light"
      >
        <ProductsGlyph idPrefix={`products-${glyphId}`} className="h-3.5 w-3.5 shrink-0" />
        <span className="site-nav-label site-nav-link">Solutions</span>
      </button>
      <div id={panelId} data-open={open ? '' : undefined} className="site-menu-panel">
        <ul className="space-y-0.5" role="list">
          {productNavLinks.map((product) => (
            <li key={product.id}>
              <Link
                href={product.href}
                className="site-menu-row nav-light flex items-start gap-3 px-3 py-2.5"
                aria-current={page === product.href ? 'page' : undefined}
              >
                <HuedPackageMark packageName={product.packageName} className="mt-0.5 h-6 w-6 shrink-0" />
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-white">{product.name}</span>
                  <span className="block text-xs text-slate-600 dark:text-slate-400">{product.proposition}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {/* why: the libraries are a different kind of thing from the three products, so a hairline and a quieter voice set them apart instead of a fourth row in the same style */}
        <div className="site-menu-rule" aria-hidden="true" />
        <Link
          href={UMBRELLA.librariesRoute}
          className="site-menu-row nav-light block px-3 py-2.5 text-sm text-slate-600 dark:text-slate-400"
        >
          <span className="font-medium text-slate-700 dark:text-slate-200">{ECOSYSTEM_ALTITUDES.library.heading} and utilities</span>
          <span className="block text-xs">Each adopted on its own.</span>
        </Link>
      </div>
    </div>
  )
}
