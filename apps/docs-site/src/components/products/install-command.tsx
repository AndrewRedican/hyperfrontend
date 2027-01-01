'use client'

import { useEffect, useRef, useState } from 'react'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/** How long the copied state holds before the control returns to rest, in milliseconds. */
const CONFIRM_MS = 2000

/** What the control says it did, or could not do. */
type CopyState = 'rest' | 'copied' | 'selected'

/** Props for {@link InstallCommand}. */
export interface InstallCommandProps {
  /** The command exactly as a reader runs it, without the prompt */
  command: string
  /** Extra classes for the row, for its spacing in the page */
  className?: string
}

/**
 * The command that installs a solution, set as a line of terminal input with
 * a copy control beside it.
 *
 * The command stays selectable text, so a reader who would rather select it
 * can. The control copies it whole, and the confirmation is announced as well
 * as drawn. Where the clipboard refuses (an insecure origin, a denied
 * permission), the command is selected instead and the control says so, so
 * the reader is one keystroke from copying it themselves. Nothing is tracked.
 * @param props - See {@link InstallCommandProps}
 * @param props.command - The command as a reader runs it
 * @param props.className - Extra classes for the row
 * @returns The command and its copy control
 */
export function InstallCommand({ command, className = '' }: InstallCommandProps) {
  const [state, setState] = useState<CopyState>('rest')
  const codeRef = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    []
  )

  const settle = (next: CopyState) => {
    setState(next)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('rest'), CONFIRM_MS)
  }

  const selectCommand = () => {
    const node = codeRef.current
    const selection = typeof window === 'undefined' ? null : window.getSelection()
    if (node === null || selection === null) return
    const range = document.createRange()
    range.selectNodeContents(node)
    selection.removeAllRanges()
    selection.addRange(range)
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command)
      settle('copied')
    } catch {
      selectCommand()
      settle('selected')
    }
  }

  const label = state === 'copied' ? 'Copied' : state === 'selected' ? 'Selected: press Ctrl+C or ⌘C' : 'Copy'

  return (
    <div
      className={`solution-install inline-flex max-w-full items-center gap-1 rounded-xl bg-slate-100 py-1 pr-1 pl-4 font-mono text-[0.84rem] text-slate-700 ring-1 ring-slate-900/5 ring-inset dark:bg-slate-800/70 dark:text-slate-200 dark:ring-white/10 ${className}`}
    >
      <span aria-hidden="true" className="mr-1.5 text-slate-400 select-none dark:text-slate-500">
        $
      </span>
      <code ref={codeRef} className="min-w-0 py-1.5 whitespace-normal [overflow-wrap:anywhere]">
        {command}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy the install command: ${command}`}
        className="solution-install__copy ml-1 inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-lg px-2.5 font-sans text-xs font-medium text-slate-500 transition-colors hover:bg-white hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-primary-500 focus-visible:outline-hidden dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
      >
        {state === 'copied' ? <CheckMark /> : <CopyMark />}
        <span className={state === 'rest' ? 'sr-only sm:not-sr-only' : ''}>{state === 'selected' ? 'Selected' : label}</span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {state === 'rest' ? '' : label}
      </span>
    </div>
  )
}

/**
 * Two overlapping sheets: copy.
 * @returns The mark
 */
function CopyMark() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      aria-hidden="true"
    >
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" />
      <path d="M10.5 3.2V3a1 1 0 0 0-1-1H3.6a1.1 1.1 0 0 0-1.1 1.1v5.9a1 1 0 0 0 1 1h.2" />
    </svg>
  )
}

/**
 * A tick: done.
 * @returns The mark
 */
function CheckMark() {
  return (
    <svg
      viewBox="0 0 16 16"
      className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  )
}
