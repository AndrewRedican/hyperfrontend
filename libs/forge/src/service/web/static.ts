import type { Route } from '@hyperfrontend/server'
import type { ForgeSite } from '../settings'
import { createHash } from 'node:crypto'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { route } from '@hyperfrontend/server'

/** What crawlers are told when the settings give no text of their own: the instance's own space, and every route whose answers are bytes, diffs or Git's. */
export const DEFAULT_ROBOTS = [
  'User-agent: *',
  'Disallow: /-/',
  'Disallow: /*/*/raw/',
  'Disallow: /*/*/commit/',
  'Disallow: /*/*/commits/',
  'Disallow: /*/*/compare/',
  'Disallow: /*/*/info/',
  'Disallow: /*/*/git-upload-pack',
  'Disallow: /*/*/git-receive-pack',
  '',
].join('\n')

/** The stylesheet every page links, unless the instance was given one of its own. Its selectors are the pages' class names. */
export const DEFAULT_STYLESHEET = [
  'body{margin:0 auto;max-width:72rem;padding:0 1rem;font:16px/1.5 system-ui,sans-serif;color:#1f2328;background:#fff}',
  'a{color:#0b57d0;text-decoration:none}a:hover{text-decoration:underline}',
  'header.site,footer.site{display:flex;gap:1rem;justify-content:space-between;padding:1rem 0}',
  'header.site{border-bottom:1px solid #d0d7de}footer.site{border-top:1px solid #d0d7de;margin-top:2rem;justify-content:flex-start}',
  '.site-name{font-weight:600}',
  'code,pre{font:13px/1.45 ui-monospace,monospace}pre{overflow:auto;padding:.75rem;background:#f6f8fa;border-radius:6px}',
  'table{border-collapse:collapse}td,th{padding:.25rem .75rem;border-bottom:1px solid #d0d7de;text-align:left;vertical-align:top}',
  '.a-l{text-align:left}.a-c{text-align:center}.a-r{text-align:right}',
  '.note{color:#59636e}.description{color:#59636e}.visibility,.access{font-size:.8rem;color:#59636e;border:1px solid #d0d7de;border-radius:1rem;padding:0 .5rem}',
  'ul.repositories{list-style:none;padding:0}ul.repositories li{padding:.5rem 0;border-bottom:1px solid #d0d7de}',
  'h1.repository{font-size:1.25rem}nav.repository,nav.pages,nav.path{display:flex;gap:.75rem;margin:.75rem 0}nav.path{gap:.25rem}',
  'table.tree,table.commits,table.refs,table.tokens{width:100%}.size,.time{text-align:right;color:#59636e;white-space:nowrap}',
  'tr.dir a{font-weight:600}.clone code,pre.clone{user-select:all}',
  '.blob{display:flex}.blob pre{margin:0;border-radius:0}.blob .lines{text-align:right;user-select:none;flex:none}.blob .lines a{color:#59636e}.blob .code{flex:1}',
  '.diff .add{background:#dafbe1}.diff .del{background:#ffebe9}.diff .hunk{color:#59636e;background:#ddf4ff}.diff .meta{font-weight:600}',
  '.diff span{display:inline-block;min-width:100%}',
  'section.readme{margin-top:1.5rem;border:1px solid #d0d7de;border-radius:6px;padding:0 1rem 1rem}section.readme img{max-width:100%}',
  'dl.commit,dl.profile{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem}dl.commit dd,dl.profile dd{margin:0}',
  'pre.message{white-space:pre-wrap}form.token{display:flex;gap:.75rem;flex-wrap:wrap;align-items:end}',
  '',
].join('\n')

/**
 * Builds the two static answers of an instance: `/robots.txt`, the settings' text or the default, and `/-/forge.css`, the consumer's
 * stylesheet or the default, with a strong entity tag of its SHA-256. Both may be kept by any cache for a day.
 *
 * @param site - The instance's site settings.
 * @param stylesheet - The consumer's stylesheet, or `undefined` for the default.
 * @returns The two routes, by name.
 *
 * @example An instance with a stylesheet of its own
 * ```typescript
 * router({ ...staticRoutes(settings.site, options.stylesheet) })
 * ```
 */
export function staticRoutes(site: ForgeSite, stylesheet: string | undefined): Readonly<Record<string, Route>> {
  const robots = Buffer.from(site.robots ?? DEFAULT_ROBOTS)
  const sheet = Buffer.from(stylesheet ?? DEFAULT_STYLESHEET)
  const tag = `"${createHash('sha256').update(sheet).digest('hex')}"`
  return freeze({
    'static.robots': route('GET', '/robots.txt', () => ({
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' },
      body: robots,
    })),
    'static.stylesheet': route('GET', '/-/forge.css', () => ({
      status: 200,
      headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'public, max-age=86400', ETag: tag },
      body: sheet,
    })),
  })
}
