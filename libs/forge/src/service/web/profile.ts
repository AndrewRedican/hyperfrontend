/* lint-disable workspace/lib-require-jsdoc-example */
import type { Handler, Route, ServiceRequest, Step } from '@hyperfrontend/server'
import type { Identified, IdentityStep, MaybeIdentified, Principal } from '@hyperfrontend/server/identity'
import type { ForgeLimits } from '../limits'
import type { Registry } from '../registry/registry'
import type { TokenScope } from '../registry/tokens'
import type { ForgeRuntime } from '../runtime'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { chain, guard, httpError, route } from '@hyperfrontend/server'
import { ambientOrigin } from '@hyperfrontend/server/identity'
import { actorOf } from '../audit'
import { requireLease } from '../instance'
import { isOwner, listedCaller } from '../registry/access'
import { collaborationsOf, profileIdOf } from '../registry/profiles'
import { isPlainLabel } from '../text'
import { escapeHtml, htmlResponse, layout } from './html'

/** The identity steps of the profile page and the token forms. */
export interface PageIdentities {
  /** A session, or nobody. */
  readonly optional: IdentityStep<MaybeIdentified>
  /** A session, required. */
  readonly required: IdentityStep<Identified>
}

/** The path parameters of a token's revocation. */
interface TokenParams {
  /** The token's id. */
  readonly id: string
}

// note: The largest form body Forge reads: three short fields.
const FORM_BYTES = 4096

/**
 * Writes a time as a person reads it.
 *
 * @param ms - Milliseconds since the epoch.
 * @returns The date and time in UTC, to the minute.
 */
function when(ms: number): string {
  return `${createDate(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/**
 * Reads a form body of at most 4,096 bytes.
 *
 * @param request - A form's request.
 * @returns The form's fields.
 */
async function formOf(request: ServiceRequest): Promise<URLSearchParams> {
  if (!String(request.headers['content-type']).toLowerCase().startsWith('application/x-www-form-urlencoded'))
    throw httpError(415, 'media-type')
  return createURLSearchParams((await request.body.bytes(FORM_BYTES)).toString('utf8'))
}

/**
 * Builds the profile page and the token forms.
 *
 * @param runtime - The running instance.
 * @param registry - The registry of profiles and tokens.
 * @param identities - The pages' identity steps.
 * @param limits - The rate limits.
 * @returns The routes, by name.
 */
export function profileRoutes(
  runtime: ForgeRuntime,
  registry: Registry,
  identities: PageIdentities,
  limits: ForgeLimits
): Readonly<Record<string, Route>> {
  const { settings, tenant } = runtime
  const page = (title: string, body: string, extra: Readonly<Record<string, string>> = {}): ReturnType<typeof htmlResponse> =>
    htmlResponse(200, layout(settings.site, { title, body, signedIn: true }), 'private', extra)
  const scopesOf = (principal: Principal): readonly TokenScope[] =>
    isOwner(settings, principal) ? ['read', 'write', 'admin'] : ['read', 'write']
  const profilePage: Handler<MaybeIdentified> = async (_request, { principal }) => {
    const caller = listedCaller(settings, principal)
    if (caller === null)
      return { status: 303, headers: { Location: '/-/auth/sign-in?return_to=/-/profile', 'Cache-Control': 'no-store' }, body: null }
    const id = profileIdOf(caller.issuer, caller.subject)
    const profile = await registry.collections.profiles.get(tenant, id)
    const access = isOwner(settings, caller)
      ? '<li>Owner of every repository of this instance</li>'
      : (await collaborationsOf(registry.collections, tenant, id))
          .map(
            ({ record, access }) =>
              `<li><a href="/${escapeHtml(record.namespace)}/${escapeHtml(record.name)}">${escapeHtml(record.namespace)}/${escapeHtml(record.name)}</a> ${access}</li>`
          )
          .join('')
    const tokens = (await registry.tokens.liveOf(id))
      .map(
        (token) =>
          `<tr><td>${escapeHtml(token.name)}</td><td>${escapeHtml(token.scopes.join(' '))}</td><td>${when(token.createdAt)}</td><td>${when(token.expiresAt)}</td><td><form method="post" action="/-/tokens/${token.id}/revoke"><button type="submit">Revoke</button></form></td></tr>`
      )
      .join('')
    const choices = scopesOf(caller)
      .map((scope) => `<option value="${scope}">${scope}</option>`)
      .join('')
    return page(
      'Profile',
      [
        '<h1>Profile</h1>',
        `<dl class="profile"><dt>Name</dt><dd>${escapeHtml(profile?.value.name ?? '')}</dd><dt>Issuer</dt><dd>${escapeHtml(caller.issuer)}</dd><dt>Subject</dt><dd>${escapeHtml(caller.subject)}</dd><dt>Profile id</dt><dd>${id}</dd></dl>`,
        `<h2>Access</h2><ul class="access">${access}</ul>`,
        `<h2>Tokens</h2><table class="tokens"><tr><th>Name</th><th>Scopes</th><th>Created</th><th>Expires</th><th></th></tr>${tokens}</table>`,
        `<h2>New token</h2><form class="token" method="post" action="/-/tokens"><label>Name <input name="name" maxlength="64" required></label><label>Scope <select name="scope">${choices}</select></label><label>Days <input name="days" type="number" min="1" max="${runtime.limits.tokenDays}" value="90" required></label><button type="submit">Create</button></form>`,
        '<form class="sign-out" method="post" action="/-/auth/sign-out"><button type="submit">Sign out</button></form>',
      ].join('\n')
    )
  }
  const createToken: Handler<Identified> = async (request, { principal }) => {
    const form = await formOf(request)
    const name = form.get('name') ?? ''
    const scope = form.get('scope') ?? ''
    const daysText = String(form.get('days'))
    const days = /^[1-9][0-9]{0,3}$/.test(daysText) ? Number(daysText) : 0
    if (!isPlainLabel(name)) throw httpError(400, 'invalid-name')
    if (!(scopesOf(principal) as readonly string[]).includes(scope)) throw httpError(400, 'invalid-scope')
    if (days < 1 || days > runtime.limits.tokenDays) throw httpError(400, 'invalid-days')
    const id = profileIdOf(principal.issuer, principal.subject)
    if (!isOwner(settings, principal) && (await collaborationsOf(registry.collections, tenant, id)).length === 0)
      throw httpError(403, 'no-access')
    if ((await registry.tokens.liveOf(id)).length >= runtime.limits.tokens) throw httpError(409, 'too-many-tokens')
    const issued = await registry.tokens.issue(
      { profile: id, issuer: principal.issuer, subject: principal.subject },
      name,
      scope as TokenScope,
      days,
      actorOf(principal),
      'form'
    )
    return page(
      'New token',
      `<h1>New token</h1><p>This token is shown once. Copy it now: it cannot be shown again.</p><pre class="token">${escapeHtml(issued.token)}</pre><p><a href="/-/profile">Back to the profile</a></p>`,
      { 'Cache-Control': 'no-store' }
    )
  }
  const revokeToken: Handler<Identified, TokenParams> = async (request, { principal }) => {
    if (!(await registry.tokens.revoke(request.params.id, profileIdOf(principal.issuer, principal.subject), actorOf(principal), 'form')))
      throw httpError(404, 'not-found')
    return { status: 303, headers: { Location: '/-/profile', 'Cache-Control': 'no-store' }, body: null }
  }
  const forms = chain(
    chain(identities.required.step, ambientOrigin([runtime.values.http.FORGE_ORIGIN])),
    limits.caller as Step<Identified>,
    requireLease(runtime.lease)
  )
  return freeze({
    'web.profile': route('GET', '/-/profile', guard(chain(identities.optional.step, limits.caller), profilePage)),
    'tokens.create': route('POST', '/-/tokens', guard(chain(forms, limits.tokens), createToken)),
    'tokens.revoke': route('POST', '/-/tokens/:id/revoke', guard(forms, revokeToken)),
  })
}
