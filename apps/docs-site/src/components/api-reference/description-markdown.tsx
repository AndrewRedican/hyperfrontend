'use client'

import { CODE_WRAP_ATTRIBUTE, CODE_WRAP_FOLD, isFoldableCodeSpan } from '@/lib/code-span'
import { useRuntimeCode } from './runtime-context'

/**
 * Simple markdown-to-HTML converter for JSDoc descriptions.
 * @param markdown - The markdown text to convert
 * @returns HTML string
 */
function simpleMarkdownToHtml(markdown: string): string {
  if (!markdown) return ''

  let html = markdown.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  // why: code spans are set aside behind placeholders while bold and italic run, so an asterisk inside one, as in a regex such as (a*)*, stays literal
  const codeSpans: string[] = []
  html = html.replace(/`([^`]+)`/g, (_, code: string) => {
    const fold = isFoldableCodeSpan(code) ? ` ${CODE_WRAP_ATTRIBUTE}="${CODE_WRAP_FOLD}"` : ''
    codeSpans.push(`<code class="bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded-sm"${fold}>${code}</code>`)
    return `${codeSpans.length - 1}`
  })

  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')

  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>')

  html = html.replace(/(\d+)/g, (_, index: string) => codeSpans[Number(index)])

  const lines = html.split('\n')
  const result: string[] = []
  let inBulletList = false
  let inNumberedList = false
  let listItems: string[] = []

  const flushList = () => {
    if (inBulletList) {
      result.push('<ul class="list-disc list-inside mt-2 space-y-1">')
      for (const item of listItems) {
        result.push(`<li>${item}</li>`)
      }
      result.push('</ul>')
    } else if (inNumberedList) {
      result.push('<ol class="list-decimal list-inside mt-2 space-y-1">')
      for (const item of listItems) {
        result.push(`<li>${item}</li>`)
      }
      result.push('</ol>')
    }
    inBulletList = false
    inNumberedList = false
    listItems = []
  }

  for (const line of lines) {
    const trimmed = line.trim()
    const numberedMatch = trimmed.match(/^(\d+)\.\s+(.*)$/)

    if (trimmed.startsWith('- ')) {
      if (inNumberedList) flushList()
      if (!inBulletList) {
        inBulletList = true
        listItems = []
      }
      listItems.push(trimmed.slice(2))
    } else if (numberedMatch) {
      if (inBulletList) flushList()
      if (!inNumberedList) {
        inNumberedList = true
        listItems = []
      }
      listItems.push(numberedMatch[2])
    } else {
      flushList()

      if (trimmed === '') {
        if (
          result.length > 0 &&
          !result[result.length - 1].endsWith('</p>') &&
          !result[result.length - 1].endsWith('</ul>') &&
          !result[result.length - 1].endsWith('</ol>')
        ) {
          result.push('<br />')
        }
      } else {
        result.push(trimmed)
      }
    }
  }

  flushList()

  return result.join(' ')
}

interface DescriptionMarkdownProps {
  /** The markdown text to render */
  text: string
  /** Additional CSS classes */
  className?: string
  /** Render as a span inside a line of other content, rather than as a block of its own */
  inline?: boolean
}

/**
 * Renders JSDoc description text with markdown support.
 * @param props - Component props
 * @param props.text - The markdown text to render
 * @param props.className - Additional CSS classes
 * @param props.inline - Render as a span inside a line of other content
 * @returns React element or null if text is empty
 * @example
 * ```tsx
 * <DescriptionMarkdown
 *   text="Steps:\n1. Initialize\n2. Connect\n- Option A\n- Option B"
 *   className="text-sm text-slate-600"
 * />
 * ```
 */
export function DescriptionMarkdown({ text, className = '', inline = false }: DescriptionMarkdownProps) {
  // why: the code of a description imports one platform's entry point, and on a page of an isomorphic package it follows the runtime the page shows; its prose keeps naming paths as written
  const shown = useRuntimeCode(text, true)
  if (!shown) return null

  const html = simpleMarkdownToHtml(shown)

  // why: a description beside a property name is part of that line, and a block element inside it is not what the markup says it is
  if (inline) {
    return <span className={`description-markdown ${className}`} dangerouslySetInnerHTML={{ __html: html }} />
  }
  return <div className={`description-markdown ${className}`} dangerouslySetInnerHTML={{ __html: html }} />
}
