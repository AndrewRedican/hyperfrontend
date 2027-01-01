'use client'

import { useEffect, useRef } from 'react'
import { noop } from '@hyperfrontend/function-utils'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { LAUNCH_FILM } from './discovery-model'

/** How often the ambient light samples the picture, in milliseconds. */
const AMBIENT_SAMPLE_MS = 120

/** How much of each new sample the ambient light takes in, so the colour follows the cut softly rather than flickering with it. */
const AMBIENT_BLEND = 0.16

/** Props for {@link LaunchFilmDialog}. */
interface LaunchFilmDialogProps {
  /** Whether the player is open */
  open: boolean
  /** Called when the viewer closes it, by the button, the backdrop, or Escape */
  onClose: () => void
}

/**
 * The launch film in a modal player.
 *
 * A native dialog, so focus is held inside it, Escape closes it, and focus
 * returns to the tile that opened it without any of that being written here.
 * The video loads nothing until the dialog opens: the tile shows the poster,
 * and the file behind it is fetched the moment playback is asked for, not
 * when the page is. Closing pauses playback rather than destroying the
 * element, so reopening resumes where the viewer left off.
 *
 * Behind the frame, the picture's own light spills onto the page: a canvas a
 * few pixels across samples the poster, then the playing film, blending each
 * sample into the last, and the stylesheet blurs it out past the frame's
 * edges. It reads the video the player already loaded, so it fetches nothing.
 * @param props - See {@link LaunchFilmDialogProps}.
 * @param props.open - Whether the player is open
 * @param props.onClose - Called when the viewer closes it
 * @returns The dialog, closed until asked for.
 */
export function LaunchFilmDialog({ open, onClose }: LaunchFilmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const ambientRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ambientRef.current
    const video = videoRef.current
    const ctx = canvas?.getContext('2d')
    if (!open || !canvas || !video || !ctx) return
    const poster = new Image()
    poster.src = LAUNCH_FILM.poster
    let painted = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const sample = () => {
      // how: HAVE_CURRENT_DATA (2) means a frame is decoded; until then the poster stands in, as it does in the player
      const source = video.readyState >= 2 ? video : poster.complete && poster.naturalWidth > 0 ? poster : null
      if (source) {
        ctx.globalAlpha = painted ? AMBIENT_BLEND : 1
        ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
        painted = true
      }
      timer = setTimeout(sample, AMBIENT_SAMPLE_MS)
    }
    sample()
    return () => clearTimeout(timer)
  }, [open])

  useEffect(() => {
    const dialog = dialogRef.current
    const video = videoRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
      // why: autoplay on open is what the viewer asked for by pressing play; the promise rejects only when the browser forbids it, and the controls are already on screen for that case
      video?.play().catch(noop)
      return
    }
    // why: Escape closes a native dialog before anything here hears of it, so the pause cannot wait on the dialog still being open
    video?.pause()
    if (dialog.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={dialogRef}
      className="launch-film"
      aria-label={LAUNCH_FILM.title}
      onClose={onClose}
      onClick={(event) => {
        // why: a click on the dialog element itself is a click on the backdrop; anything inside the frame is a click on the player
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <canvas ref={ambientRef} width={32} height={18} aria-hidden="true" className="launch-film__ambient" />
      <div className="launch-film__frame">
        <video
          ref={videoRef}
          className="launch-film__video"
          controls
          playsInline
          preload="none"
          poster={LAUNCH_FILM.poster}
          aria-label={LAUNCH_FILM.title}
        >
          <source src={LAUNCH_FILM.src} type="video/mp4" />
          Your browser cannot play this video. {LAUNCH_FILM.title}
        </video>
        <button type="button" className="launch-film__close" onClick={onClose} aria-label="Close the film">
          <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    </dialog>
  )
}
