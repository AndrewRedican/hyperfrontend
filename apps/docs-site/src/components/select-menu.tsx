'use client'

import type { KeyboardEvent, ReactNode } from 'react'
import { useAnchoredPlacement } from '@/hooks/use-anchored-placement'
import { useEffect, useId, useRef, useState } from 'react'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/** One choice of a {@link SelectMenu}. */
export interface SelectOption {
  /** What choosing it reports */
  value: string
  /** What it is called, in the list and on the control once chosen */
  label: string
  /** A quieter note set after the label in the list */
  hint?: string
  /** Whether it is shown but cannot be chosen */
  disabled?: boolean
}

/** Props for {@link SelectMenu}. */
export interface SelectMenuProps {
  /** Every choice, in the order listed */
  options: readonly SelectOption[]
  /** The chosen value */
  value: string
  /** Called with a newly chosen value */
  onChange: (value: string) => void
  /** The id of the element that names the control, such as its visible label */
  labelledBy?: string
  /** The control's name where no visible label names it */
  label?: string
  /** An id for the control itself, so a `<label htmlFor>` can point at it */
  id?: string
  /** A mark set before the chosen label */
  icon?: ReactNode
  /** Classes on the control's box, for a width of its own */
  className?: string
  /** The edge of the control the list lines up with when both fit; `start` unless said otherwise */
  align?: 'start' | 'end'
  /** Whether the control is shown but cannot be opened */
  disabled?: boolean
}

/** How long typed characters are read as one search before the next starts a new one. */
const TYPEAHEAD_MS = 600

/** How many choices Page Up and Page Down move by. */
const PAGE = 8

/**
 * A control that shows one chosen value and opens a list to choose another.
 *
 * It is the pattern a native select follows, built so its list can be drawn
 * in the site's own surfaces in both themes: the control is a combobox that
 * keeps the focus, the list is a listbox, and the choice the keyboard is on
 * is named to assistive technology by `aria-activedescendant`. The arrows,
 * Home, End and the page keys move through the choices and typing jumps to
 * the first one that starts with what was typed; Enter, Space or Tab takes
 * the one the keyboard is on, and Escape leaves the value as it was.
 *
 * The list opens where it has room, as the share menu does, is never narrower
 * than the control, and scrolls inside itself when it is long.
 * @param props - See {@link SelectMenuProps}.
 * @param props.options - Every choice
 * @param props.value - The chosen value
 * @param props.onChange - Called with a newly chosen value
 * @param props.labelledBy - The id of the element that names the control
 * @param props.label - The control's name where nothing visible names it
 * @param props.id - An id for the control
 * @param props.icon - A mark set before the chosen label
 * @param props.className - Classes on the control's box
 * @param props.align - The edge the list lines up with
 * @param props.disabled - Whether the control cannot be opened
 * @returns The control and, while open, its list.
 * @example A version picker
 * ```tsx
 * <SelectMenu label="Version" value={version} onChange={setVersion} options={versions.map((v) => ({ value: v, label: v }))} />
 * ```
 */
export function SelectMenu({
  options,
  value,
  onChange,
  labelledBy,
  label,
  id,
  icon,
  className = '',
  align = 'start',
  disabled = false,
}: SelectMenuProps) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLUListElement>(null)
  const typed = useRef({ text: '', timer: undefined as ReturnType<typeof setTimeout> | undefined })
  const baseId = useId()
  const listId = `${baseId}-list`
  const placement = useAnchoredPlacement(open, containerRef, panelRef, { align })
  const selected = options.findIndex((option) => option.value === value)
  const current = options[selected]

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  useEffect(() => {
    if (open) panelRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  useEffect(() => () => clearTimeout(typed.current.timer), [])

  /**
   * The nearest choice that can be chosen, searching from one in a direction.
   *
   * @param from - Where the search starts
   * @param step - 1 to search down the list, -1 to search up it
   * @returns Its index, or the choice the keyboard is on where there is none that way
   */
  const reachable = (from: number, step: 1 | -1): number => {
    for (let index = from; index >= 0 && index < options.length; index += step) {
      if (options[index]?.disabled !== true) return index
    }
    return active
  }
  const show = (at: number): void => {
    setActive(at)
    setOpen(true)
  }
  const choose = (index: number): void => {
    const option = options[index]
    setOpen(false)
    if (option !== undefined && option.disabled !== true && option.value !== value) onChange(option.value)
  }
  const search = (character: string): void => {
    clearTimeout(typed.current.timer)
    typed.current.text += character.toLowerCase()
    typed.current.timer = setTimeout(() => {
      typed.current.text = ''
    }, TYPEAHEAD_MS)
    const from = open ? active : max(selected, 0)
    // why: a repeated letter steps through the choices that start with it, as a native select does
    const text = /^(.)\1*$/.test(typed.current.text) ? (typed.current.text[0] as string) : typed.current.text
    const order = options.map((_, index) => (from + (text.length === 1 ? 1 : 0) + index) % options.length)
    const found = order.find((index) => options[index]?.disabled !== true && options[index]?.label.toLowerCase().startsWith(text))
    if (found !== undefined) show(found)
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    const { key } = event
    if (key === 'Escape') {
      if (!open) return
      event.preventDefault()
      setOpen(false)
    } else if (key === 'Tab') {
      if (open) choose(active)
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      if (open) choose(active)
      else show(max(selected, 0))
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault()
      if (event.altKey && open) choose(active)
      else if (!open) show(max(selected, 0))
      else setActive(key === 'ArrowDown' ? reachable(active + 1, 1) : reachable(active - 1, -1))
    } else if (key === 'Home' || key === 'End') {
      event.preventDefault()
      show(key === 'Home' ? reachable(0, 1) : reachable(options.length - 1, -1))
    } else if (key === 'PageDown' || key === 'PageUp') {
      event.preventDefault()
      const target = key === 'PageDown' ? min(active + PAGE, options.length - 1) : max(active - PAGE, 0)
      show(key === 'PageDown' ? reachable(target, -1) : reachable(target, 1))
    } else if (key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      search(key)
    }
  }

  return (
    <div ref={containerRef} className={`select-menu ${className}`} data-open={open}>
      <button
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${baseId}-${active}` : undefined}
        aria-labelledby={labelledBy}
        aria-label={labelledBy === undefined ? label : undefined}
        disabled={disabled}
        className="select-menu__control"
        onClick={() => (open ? setOpen(false) : show(max(selected, 0)))}
        onKeyDown={onKeyDown}
      >
        {icon}
        <span className="select-menu__value">{current?.label ?? ''}</span>
        <svg className="select-menu__caret" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="m4 6 4 4 4-4" />
        </svg>
      </button>

      {open ? (
        <ul
          ref={panelRef}
          id={listId}
          role="listbox"
          aria-labelledby={labelledBy}
          aria-label={labelledBy === undefined ? label : undefined}
          tabIndex={-1}
          className="select-menu__list"
          data-side={placement.side}
          style={placement.style}
        >
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${baseId}-${index}`}
              role="option"
              aria-selected={index === selected}
              aria-disabled={option.disabled === true ? true : undefined}
              data-active={index === active}
              className="select-menu__option"
              // why: the control keeps the focus, so a press on a choice must not take it
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => {
                if (option.disabled !== true && index !== active) setActive(index)
              }}
              onClick={() => choose(index)}
            >
              <svg className="select-menu__check" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="m3.5 8.5 3 3 6-7" />
              </svg>
              <span className="select-menu__label">{option.label}</span>
              {option.hint === undefined ? null : <span className="select-menu__hint">{option.hint}</span>}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
