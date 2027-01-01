'use client'

import { LAUNCH_FILM } from '@/components/landing/discovery-model'
import { LaunchFilmDialog } from '@/components/landing/launch-film-dialog'
import { useState } from 'react'

/**
 * The launch film as a tile: its poster, what it is and how long it runs.
 * Pressing it opens the landing's own player, which fetches nothing until it
 * opens, so the tile costs the page one still.
 * @returns The tile and its closed player.
 */
export function FilmTile() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fx-card group relative flex h-full min-h-56 w-full flex-col justify-end overflow-hidden rounded-2xl border text-left focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary-500"
      >
        <img
          src={LAUNCH_FILM.poster}
          alt=""
          width={1920}
          height={1080}
          loading="lazy"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-[1.03]"
        />
        <span aria-hidden="true" className="absolute inset-0 bg-linear-to-t from-slate-950/85 via-slate-950/25 to-transparent" />
        <span className="relative flex items-center gap-3 p-5">
          <span
            aria-hidden="true"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/90 text-slate-900 shadow-lg transition-transform motion-safe:group-hover:scale-105"
          >
            <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5" fill="currentColor">
              <path d="M8 5.5v13l10.5-6.5z" />
            </svg>
          </span>
          <span className="min-w-0">
            <span className="block font-display font-semibold text-white">Independent rooms, one building</span>
            <span className="block text-sm text-white/75">
              {LAUNCH_FILM.title} · {LAUNCH_FILM.duration}
            </span>
          </span>
        </span>
      </button>
      <LaunchFilmDialog open={open} onClose={() => setOpen(false)} />
    </>
  )
}
