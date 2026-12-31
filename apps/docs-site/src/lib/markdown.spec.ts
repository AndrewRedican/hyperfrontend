import { describe, expect, it } from 'vitest'
import { markdownToHtml } from './markdown'

// why: The first render loads the shiki highlighter, which outruns the default per-test timeout
const RENDER_TIMEOUT_MS = 30_000

describe('markdownToHtml', () => {
  it(
    'drops the text of an authoring comment from the rendered page',
    async () => {
      const html = await markdownToHtml(['Prose.', '', '<!-- TODO(asset): capture the pond loading -->', '', 'More prose.'].join('\n'))

      expect(html).not.toContain('TODO(asset)')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'drops the markers of an authoring comment from the rendered page',
    async () => {
      const html = await markdownToHtml(['Prose.', '', '<!-- TODO(asset): capture the pond loading -->', '', 'More prose.'].join('\n'))

      expect(html).not.toContain('<!--')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'leaves no comment behind when markers overlap',
    async () => {
      const html = await markdownToHtml('<!<!-- inner -->-- authoring note -->')

      expect(html).not.toContain('<!--')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'keeps comment syntax inside code samples, where it is sample content',
    async () => {
      const html = await markdownToHtml(['```html', '<!-- unpkg -->', '<script src="https://unpkg.com/pkg"></script>', '```'].join('\n'))

      // note: the highlighter escapes the opening angle bracket, so the comment is matched from its exclamation mark to its closing dashes
      expect(html).toContain('!-- unpkg --')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'marks an inline code span past the token length as one that may fold',
    async () => {
      const html = await markdownToHtml('Call `broker.setSecurityPolicy((event) => event.origin.endsWith(".example.com"))` once.')

      expect(html).toContain('<code data-code-wrap="fold">')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'leaves a short inline code span unmarked, so the stylesheet keeps it on one line',
    async () => {
      const html = await markdownToHtml('Call `createShell` once.')

      expect(html).toContain('<code>createShell</code>')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'never marks the code inside a fenced block, which scrolls rather than folds',
    async () => {
      const html = await markdownToHtml(
        ['```bash', 'npm install @hyperfrontend/features @hyperfrontend/nexus @hyperfrontend/network-protocol', '```'].join('\n')
      )

      expect(html).not.toContain('data-code-wrap')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'marks a cell of one word, which no width could fold',
    async () => {
      const html = await markdownToHtml(['| Exit code | When |', '| --- | --- |', '| 78 | The settings file cannot be used |'].join('\n'))

      expect(html).toContain('<td data-cell="word">78</td>')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'leaves a cell of several words unmarked, so it keeps the floor of a sentence',
    async () => {
      const html = await markdownToHtml(['| Exit code | When |', '| --- | --- |', '| 78 | The settings file cannot be used |'].join('\n'))

      expect(html).toContain('<td>The settings file cannot be used</td>')
    },
    RENDER_TIMEOUT_MS
  )

  it(
    'marks a cell of code as code rather than as a word',
    async () => {
      const html = await markdownToHtml(['| Code | Means |', '| --- | --- |', '| `backup-off` | No target is set |'].join('\n'))

      expect(html).toContain('<td data-cell="code">')
    },
    RENDER_TIMEOUT_MS
  )
})
