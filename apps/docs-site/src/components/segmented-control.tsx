'use client'

import type { KeyboardEvent } from 'react'
import { useRef } from 'react'

/** One choice of a {@link SegmentedControl}. */
export interface SegmentedOption<Value extends string> {
  /** What choosing it reports */
  value: Value
  /** What it is called */
  label: string
}

/** Props for {@link SegmentedControl}. */
export interface SegmentedControlProps<Value extends string> {
  /** Every choice, in the order drawn; a control is for a handful, all in view at once */
  options: readonly SegmentedOption<Value>[]
  /** The chosen value */
  value: Value
  /** Called with a newly chosen value */
  onChange: (value: Value) => void
  /** The control's name to assistive technology */
  label: string
  /** Classes on the control's box */
  className?: string
}

/**
 * A row of choices of which exactly one is on, all in view at once.
 *
 * It is a radio group: one tab stop, on the chosen choice, and the arrow keys
 * move the choice as they move the focus, wrapping at either end.
 * @param props - See {@link SegmentedControlProps}.
 * @param props.options - Every choice
 * @param props.value - The chosen value
 * @param props.onChange - Called with a newly chosen value
 * @param props.label - The control's name
 * @param props.className - Classes on the control's box
 * @returns The control.
 * @example Choosing how sizes are compressed
 * ```tsx
 * <SegmentedControl label="Compression" value={compression} onChange={setCompression} options={[{ value: 'none', label: 'None' }, { value: 'gzip', label: 'Gzip' }]} />
 * ```
 */
export function SegmentedControl<Value extends string>({ options, value, onChange, label, className = '' }: SegmentedControlProps<Value>) {
  const groupRef = useRef<HTMLDivElement>(null)

  const onKeyDown = (event: KeyboardEvent): void => {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    const index = (options.findIndex((option) => option.value === value) + step + options.length) % options.length
    const next = options[index]
    if (next === undefined) return
    onChange(next.value)
    groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[index]?.focus()
  }

  return (
    <div ref={groupRef} role="radiogroup" aria-label={label} className={`segmented ${className}`} onKeyDown={onKeyDown}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          tabIndex={option.value === value ? 0 : -1}
          className="segmented__option"
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
