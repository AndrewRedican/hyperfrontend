'use client'

import { HuedPackageMark } from '@/components/package/hued-package-mark'
import { ECOSYSTEM_ALTITUDES } from '@/lib/ecosystem'
import { productNavLinks } from '@/lib/navigation'
import { UMBRELLA } from '@/lib/products'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useCallback, useEffect, useId, useRef, useState } from 'react'

/** Props for the inline icon components. */
type IconProps = { className?: string }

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
 * It closes on Escape (returning focus to the button), on a click outside it,
 * when focus leaves it, and when the route changes.
 * @returns The products disclosure
 */
export function ProductsMenu() {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const pathname = usePathname()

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
        className="site-nav-link inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
      >
        Products
        <ChevronIcon className={`h-3.5 w-3.5 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      {open ? (
        <div
          id={panelId}
          className="absolute left-1/2 top-full z-60 mt-3 w-[22rem] -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900"
        >
          <ul className="space-y-0.5" role="list">
            {productNavLinks.map((product) => (
              <li key={product.id}>
                <Link
                  href={product.href}
                  className="flex items-start gap-3 rounded-lg px-3 py-2.5 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-current={pathname.replace(/\/$/, '') === product.href ? 'page' : undefined}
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
          <Link
            href={UMBRELLA.librariesRoute}
            className="mt-1 flex items-center justify-between rounded-lg border-t border-slate-200 px-3 pb-2 pt-3 text-sm text-slate-600 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:text-white"
          >
            <span>
              <span className="font-medium">{ECOSYSTEM_ALTITUDES.library.heading} and utilities</span>
              <span className="block text-xs">Each adopted on its own.</span>
            </span>
            <ArrowIcon className="h-4 w-4 shrink-0" />
          </Link>
        </div>
      ) : null}
    </div>
  )
}

function ChevronIcon({ className }: IconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  )
}

function ArrowIcon({ className }: IconProps) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
    </svg>
  )
}
