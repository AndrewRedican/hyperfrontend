import type { Handler } from '@hyperfrontend/server'
import type { MaybeIdentified } from '@hyperfrontend/server/identity'
import type { PageDeps } from './visit'
import { escapeHtml } from './html'
import { answerPage, enterSite } from './visit'

/** Where Forge's own documentation is: the one place a page names the software. */
export const FORGE_DOCUMENTATION = 'https://www.hyperfrontend.dev/docs/libraries/forge/'

/**
 * Builds the About page: who runs the instance, in the operator's own words and links; what software it is, which is the one place the
 * library is named; and what the marks beside people are. The three are kept apart: the software is not whoever runs it, and neither is
 * any repository.
 *
 * @param deps - What the pages are built from.
 * @returns A function that writes the page for one request.
 *
 * @example Mounted behind the front guard
 * ```typescript
 * route('GET', '/-/about', guard(front, aboutHandler(deps)))
 * ```
 */
export function aboutHandler(deps: PageDeps): Handler<MaybeIdentified> {
  const { site } = deps.runtime.settings
  const name = escapeHtml(site.name)
  const operator = site.operator
  const who =
    operator === undefined
      ? `<p>Whoever runs ${name} has not said here who they are.</p>`
      : `<p>${name} is run by ${operator.href === undefined ? escapeHtml(operator.name) : `<a href="${escapeHtml(operator.href)}">${escapeHtml(operator.name)}</a>`}. What is hosted here, and who may read it, is theirs to decide.</p>`
  const links = (site.links ?? []).map((link) => `<li><a href="${escapeHtml(link.href)}">${escapeHtml(link.label)}</a></li>`).join('')
  const body = [
    '<div class="prose">',
    `<h1>About ${name}</h1>`,
    site.intro === undefined ? '' : `<p class="lede">${escapeHtml(site.intro)}</p>`,
    `<h2>Who runs it</h2>${who}${links === '' ? '' : `<ul>${links}</ul>`}`,
    `<h2>The software</h2><p>This instance runs Forge: a Git host in one process on one volume, for people who would rather run their own. It is open source under the MIT licence, and it contacts no host but the ones whoever runs it has named: where people sign in, and where it mirrors, notifies and backs up to. <a href="${FORGE_DOCUMENTATION}">Forge's documentation</a> says how to run one.</p>`,
    '<h2>The marks beside people</h2><p>A signed-in person has a touchmark: a small struck shape drawn from the identity their sign-in provider gives. The same person has the same mark on every Forge instance that provider gives the same identity to, so someone you know elsewhere is recognised here. The identity cannot be read back from the mark. A name written in a commit is no identity, so it gets a mark in outline, drawn from the name alone.</p>',
    '</div>',
  ].join('\n')
  return async (request, context) =>
    answerPage(deps, await enterSite(deps, request, context), { title: 'About', body, canonical: '/-/about' })
}
