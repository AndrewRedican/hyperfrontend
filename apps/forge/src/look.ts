import type { ForgeMarks, ForgeTheme } from '@hyperfrontend/forge/service'

// note: The cube's three faces, drawn once for the mark in a page and once for the icon of a browser's tab; the two differ only in the top face, which a page colours with its own text and a tab cannot
const FACES = [
  '<defs><linearGradient id="hf-left" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0052d4"/><stop offset="1" stop-color="#4364f7"/></linearGradient>',
  '<linearGradient id="hf-right" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#06b6d4"/></linearGradient></defs>',
  '<path fill="url(#hf-left)" d="M1.1 6.9 10.9 12.5V24L1.1 18.4z"/><path fill="url(#hf-right)" d="M13.1 12.5 22.9 6.9v11.5L13.1 24z"/>',
].join('')

/**
 * The project's theme: the docs site's slates and blues, and its fonts where a reader has them. The pages may fetch no font, so each
 * stack falls back to the reader's own.
 */
export const THEME: ForgeTheme = {
  surface: { light: '#f8fafc', dark: '#0f172a' },
  raised: { light: '#ffffff', dark: '#1e293b' },
  sunk: { light: '#f1f5f9', dark: '#020617' },
  ink: { light: '#0f172a', dark: '#f1f5f9' },
  muted: { light: '#475569', dark: '#94a3b8' },
  line: { light: '#e2e8f0', dark: '#334155' },
  accent: { light: '#2563eb', dark: '#60a5fa' },
  onAccent: { light: '#ffffff', dark: '#0f172a' },
  heat: { light: '#c2410c', dark: '#fb923c' },
  added: { light: '#15803d', dark: '#4ade80' },
  removed: { light: '#b91c1c', dark: '#f87171' },
  notice: { light: '#a16207', dark: '#facc15' },
  syntax: {
    keyword: { light: '#7c3aed', dark: '#c4b5fd' },
    text: { light: '#15803d', dark: '#86efac' },
    number: { light: '#c2410c', dark: '#fdba74' },
    comment: { light: '#586579', dark: '#94a3b8' },
    name: { light: '#1d4ed8', dark: '#93c5fd' },
    mark: { light: '#475569', dark: '#94a3b8' },
  },
  fonts: {
    text: 'Inter, system-ui, sans-serif',
    code: '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
}

/** The project's mark, its cube seen from above: beside the trail of every page, where the top face takes the colour of the text so one drawing serves both schemes, and as the icon of a browser's tab. */
export const MARKS: ForgeMarks = {
  mark: `<svg viewBox="0 0 24 24" aria-hidden="true">${FACES}<path fill="currentColor" opacity=".6" d="M12 0l9.7 5.6L12 11.2 2.3 5.6z"/></svg>`,
  icon: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${FACES}<path fill="#64748b" d="M12 0l9.7 5.6L12 11.2 2.3 5.6z"/></svg>`,
}
