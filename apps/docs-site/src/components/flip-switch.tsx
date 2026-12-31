'use client'

import type { CSSProperties, KeyboardEvent, Ref } from 'react'
import type { SegmentedOption } from './segmented-control'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Props for {@link FlipSwitch}. */
export interface FlipSwitchProps<Value extends string> {
  /** Every choice, in the order drawn: two, or a handful at most */
  options: readonly SegmentedOption<Value>[]
  /** The chosen value */
  value: Value
  /** Called with a newly chosen value */
  onChange: (value: Value) => void
  /** What the choice is of, read before the chosen label to assistive technology */
  label: string
  /** Classes on the switch */
  className?: string
  /** The switch's button, for a caller that watches where it is */
  buttonRef?: Ref<HTMLButtonElement>
}

/**
 * A switch that shows every choice and moves to the next wherever it is pressed.
 *
 * Every label stays in view and a raised thumb slides under the chosen one, so
 * the reader sees both what is on and what pressing gives. It is one button:
 * a press anywhere, Enter or Space moves to the next choice, wrapping after
 * the last, and the arrow keys move towards their side without wrapping.
 * @param props - See {@link FlipSwitchProps}.
 * @param props.options - Every choice
 * @param props.value - The chosen value
 * @param props.onChange - Called with a newly chosen value
 * @param props.label - What the choice is of
 * @param props.className - Classes on the switch
 * @param props.buttonRef - The switch's button
 * @returns The switch.
 * @example Choosing the runtime an import is written for
 * ```tsx
 * <FlipSwitch label="Runtime" value={runtime} onChange={setRuntime} options={[{ value: 'browser', label: 'Browser' }, { value: 'node', label: 'Node.js' }]} />
 * ```
 */
export function FlipSwitch<Value extends string>({ options, value, onChange, label, className = '', buttonRef }: FlipSwitchProps<Value>) {
  const index = max(
    0,
    options.findIndex((option) => option.value === value)
  )
  const chosen = options[index]
  const next = options[(index + 1) % options.length]

  const choose = (at: number): void => {
    const option = options[at]
    if (option !== undefined && option.value !== value) onChange(option.value)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    choose(index + step)
  }

  // why: the thumb's place is the chosen column of an even grid, so CSS moves it without measuring a label
  const geometry = { '--flip-index': index, '--flip-count': options.length } as CSSProperties

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`flip-switch ${className}`}
      style={geometry}
      aria-label={`${label}: ${chosen?.label ?? ''}`}
      title={next === undefined || next === chosen ? undefined : `Switch to ${next.label}`}
      onClick={() => choose((index + 1) % options.length)}
      onKeyDown={onKeyDown}
    >
      <span className="flip-switch__thumb" aria-hidden="true" />
      {options.map((option) => (
        <span key={option.value} className="flip-switch__option" data-chosen={option.value === value} aria-hidden="true">
          {option.label}
        </span>
      ))}
    </button>
  )
}
