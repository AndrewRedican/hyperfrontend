/** The colours of one scheme of the pages, each a CSS colour. */
export interface Palette {
  /** The page behind everything. */
  readonly background: string
  /** The background of a card, a code block or a hovered row. */
  readonly soft: string
  /** The body text. */
  readonly text: string
  /** Secondary text: labels, sizes, descriptions, the footer. */
  readonly muted: string
  /** Borders and rules. */
  readonly line: string
  /** Links and the focus ring. */
  readonly link: string
  /** The background of a primary button. */
  readonly action: string
  /** The text of a primary button. */
  readonly actionText: string
  /** A diff's added line. */
  readonly added: string
  /** A diff's removed line. */
  readonly removed: string
  /** A diff's hunk header. */
  readonly hunk: string
}

/** The font stacks of the pages, each a CSS `font-family`. The pages may fetch no font, so each falls back to the reader's own. */
export interface Fonts {
  /** The body text. */
  readonly body: string
  /** The instance's name and the headings. */
  readonly display: string
  /** Code, files and clone addresses. */
  readonly mono: string
}

/** The project's mark, drawn in CSS alone since the pages may load no image from elsewhere. */
export interface Brand {
  /** The stripe across the top of every page, a CSS `background`. */
  readonly stripe: string
  /** The faces of the mark beside the instance's name, a CSS `background` cut to a hexagon. */
  readonly mark: string
}

/** Everything that sets the look of the pages: the stylesheet's rules read these values and name no colour or font of their own. */
export interface Theme {
  /** The scheme a reader gets by default. */
  readonly light: Palette
  /** The scheme a reader gets whose system prefers a dark one. */
  readonly dark: Palette
  /** The font stacks. */
  readonly fonts: Fonts
  /** The project's mark. */
  readonly brand: Brand
}

/** The project's theme: the docs site's blues and slates, its fonts, and the faces of its cube. */
export const THEME: Theme = {
  light: {
    background: '#fff',
    soft: '#f8fafc',
    text: '#0f172a',
    muted: '#475569',
    line: '#e2e8f0',
    link: '#2563eb',
    action: '#2563eb',
    actionText: '#fff',
    added: '#dafbe1',
    removed: '#ffebe9',
    hunk: '#ddf4ff',
  },
  dark: {
    background: '#0f172a',
    soft: '#1e293b',
    text: '#f1f5f9',
    muted: '#94a3b8',
    line: '#334155',
    link: '#60a5fa',
    action: '#3b82f6',
    actionText: '#fff',
    added: '#12361f',
    removed: '#4a1d1d',
    hunk: '#12314a',
  },
  fonts: {
    body: 'Inter,system-ui,sans-serif',
    display: 'Lexend,Inter,system-ui,sans-serif',
    mono: '"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,monospace',
  },
  brand: {
    stripe: 'linear-gradient(90deg,#0063f7,#4f46e5,#06b6d4)',
    // how: three sectors of a conic gradient are the cube's three faces seen from above: the charcoal top, the indigo right and the blue left
    mark: 'conic-gradient(from 300deg,#4a5568 0 120deg,#4f46e5 120deg,#06b6d4 240deg,#0a2540 240deg,#0063f7 360deg)',
  },
}

/**
 * Writes a palette as the custom properties the rules read.
 *
 * @param palette - The scheme's colours.
 * @returns The declarations, without braces.
 */
function properties(palette: Palette): string {
  return [
    `--bg:${palette.background}`,
    `--soft:${palette.soft}`,
    `--text:${palette.text}`,
    `--muted:${palette.muted}`,
    `--line:${palette.line}`,
    `--link:${palette.link}`,
    `--action:${palette.action}`,
    `--action-text:${palette.actionText}`,
    `--add:${palette.added}`,
    `--del:${palette.removed}`,
    `--hunk:${palette.hunk}`,
  ].join(';')
}

/**
 * Writes the stylesheet of this instance's pages, served in place of the library's own.
 *
 * It replaces the library's stylesheet whole, so it also holds the rules the pages need to work at all: the layout of a file and its line
 * numbers, the colours of a diff, the alignment of a README's table cells. Its selectors are the class names the library's pages write.
 * The pages' policy lets a stylesheet fetch nothing, so the sheet names no address.
 *
 * @param theme - The colours, fonts and mark.
 * @returns The CSS served at `/-/forge.css`, one rule or group of rules a line.
 * @example A darker link in the light scheme
 * stylesheet({ ...THEME, light: { ...THEME.light, link: '#1d4ed8' } })
 */
export function stylesheet(theme: Theme): string {
  return [
    `:root{color-scheme:light dark;${properties(theme.light)};--sans:${theme.fonts.body};--display:${theme.fonts.display};--mono:${theme.fonts.mono};--stripe:${theme.brand.stripe};--mark:${theme.brand.mark}}`,
    `@media (prefers-color-scheme:dark){:root{${properties(theme.dark)}}}`,
    'body{margin:0 auto;max-width:72rem;padding:0 1.25rem;font:16px/1.6 var(--sans);color:var(--text);background:var(--bg)}',
    'body::before{content:"";position:fixed;inset:0 0 auto;height:3px;background:var(--stripe)}',
    'a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}',
    ':focus-visible{outline:2px solid var(--link);outline-offset:2px}',
    'h1,h2{font-family:var(--display);font-weight:600;letter-spacing:-.02em}h1{font-size:1.75rem;line-height:1.2;margin:1.5rem 0 1rem}',
    'h2{font-size:1.15rem;margin:2.25rem 0 .75rem;padding-bottom:.4rem;border-bottom:1px solid var(--line)}',
    'header.site,footer.site{display:flex;gap:1.25rem;align-items:center;justify-content:space-between}',
    'header.site{padding:1.25rem 0 1rem;border-bottom:1px solid var(--line)}',
    'footer.site{flex-wrap:wrap;justify-content:flex-start;border-top:1px solid var(--line);margin-top:3rem;padding:1.25rem 0 2rem;font-size:.9rem}',
    'footer.site a{color:var(--muted)}main{min-height:55vh}',
    '.site-name{display:inline-flex;align-items:center;gap:.6rem;font:600 1.15rem/1 var(--display);letter-spacing:-.01em;color:var(--text)}',
    '.site-name:hover{text-decoration:none}',
    '.site-name::before{content:"";width:1.5rem;height:1.5rem;clip-path:polygon(50% 0,93.3% 25%,93.3% 75%,50% 100%,6.7% 75%,6.7% 25%);background:var(--mark)}',
    'header.site nav a{border:1px solid var(--line);border-radius:.5rem;padding:.35rem .9rem;font-size:.9rem;font-weight:500;color:var(--text)}',
    'header.site nav a:hover{border-color:var(--link);text-decoration:none}',
    'code,pre{font:13px/1.5 var(--mono)}pre{overflow:auto;padding:.75rem 1rem;background:var(--soft);border:1px solid var(--line);border-radius:.5rem}',
    'table{border-collapse:collapse}td,th{padding:.45rem .75rem;border-bottom:1px solid var(--line);text-align:left;vertical-align:top}',
    'th{font-size:.8rem;font-weight:600;color:var(--muted)}tr:hover td{background:var(--soft)}',
    '.a-l{text-align:left}.a-c{text-align:center}.a-r{text-align:right}',
    '.note{color:var(--muted);background:var(--soft);border:1px dashed var(--line);border-radius:.75rem;padding:1.25rem 1.5rem}',
    '.description{color:var(--muted)}',
    '.visibility,span.access{font-size:.75rem;font-weight:500;color:var(--muted);border:1px solid var(--line);border-radius:1rem;padding:.05rem .6rem}',
    'ul.repositories,ul.providers{list-style:none;padding:0;border:1px solid var(--line);border-radius:.75rem;overflow:hidden}',
    'ul.repositories li,ul.providers li{display:flex;flex-wrap:wrap;gap:.6rem;align-items:baseline;padding:.85rem 1.1rem;border-bottom:1px solid var(--line)}',
    'ul.repositories li:last-child,ul.providers li:last-child{border-bottom:0}ul.repositories li:hover,ul.providers li:hover{background:var(--soft)}',
    'ul.repositories a,ul.providers a{font-weight:600}',
    'ul.access{list-style:none;padding:0;color:var(--muted)}ul.access:empty::after{content:"No repository yet."}',
    'h1.repository{font-size:1.4rem}nav.repository,nav.pages,nav.path{display:flex;gap:.75rem;margin:.75rem 0}nav.path{gap:.25rem}',
    'nav.repository{gap:.25rem;border-bottom:1px solid var(--line)}nav.repository a{padding:.5rem .9rem;border-radius:.5rem .5rem 0 0;font-weight:500;color:var(--muted)}',
    'nav.repository a:hover{color:var(--text);background:var(--soft);text-decoration:none}',
    'table.tree,table.commits,table.refs,table.tokens{width:100%}.size,.time{text-align:right;color:var(--muted);white-space:nowrap}',
    'tr.dir a{font-weight:600}.clone code,pre.clone{user-select:all}',
    '.blob{display:flex;border:1px solid var(--line);border-radius:.5rem;overflow:hidden}.blob pre{margin:0;border:0;border-radius:0}',
    '.blob .lines{text-align:right;user-select:none;flex:none}.blob .lines a{color:var(--muted)}.blob .code{flex:1}',
    '.diff .add{background:var(--add)}.diff .del{background:var(--del)}.diff .hunk{color:var(--muted);background:var(--hunk)}.diff .meta{font-weight:600}',
    '.diff span{display:inline-block;min-width:100%}',
    'section.readme{margin-top:1.5rem;border:1px solid var(--line);border-radius:.75rem;padding:0 1.25rem 1.25rem}section.readme img{max-width:100%}',
    'dl.commit,dl.profile{display:grid;grid-template-columns:max-content 1fr;gap:.4rem 1.5rem}dl.commit dd,dl.profile dd{margin:0}',
    'dl.commit dt,dl.profile dt{font-size:.85rem;color:var(--muted)}dl.profile dd{overflow-wrap:anywhere}',
    'pre.message{white-space:pre-wrap}pre.token{user-select:all;border-color:var(--link)}',
    'form.token{display:flex;gap:.75rem;flex-wrap:wrap;align-items:end}form.token label{display:flex;flex-direction:column;gap:.25rem;font-size:.85rem;color:var(--muted)}',
    'input,select{font:inherit;padding:.4rem .6rem;border:1px solid var(--line);border-radius:.5rem;color:var(--text);background:var(--bg)}',
    'button{font:inherit;font-weight:500;padding:.45rem 1rem;border:1px solid var(--action);border-radius:.5rem;color:var(--action-text);background:var(--action);cursor:pointer}',
    'button:hover{filter:brightness(1.1)}table.tokens button,form.sign-out button{padding:.25rem .75rem;border-color:var(--line);color:var(--text);background:transparent}',
    'table.tokens button:hover,form.sign-out button:hover{border-color:var(--link);filter:none}form.sign-out{margin-top:2.5rem}',
    '',
  ].join('\n')
}
