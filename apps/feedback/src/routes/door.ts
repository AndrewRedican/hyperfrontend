import type { Step } from '@hyperfrontend/server'
import { httpError } from '@hyperfrontend/server'
import { GATEWAY_KEY_HEADER } from '../gateway-only'

// note: The headers a request that passed through a proxy carries; the operator's command, run beside the service, sends none.
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-real-ip', GATEWAY_KEY_HEADER]

/**
 * Lets through only a caller on the machine itself that came through no proxy. The operator's command runs beside the service, through the
 * platform's shell, so nothing else on the private network reads a record, not even with the operator's key, and nothing the gateway
 * forwards does either: a request that carries a forwarding header or the gateway's key is refused whatever address it claims, so a client
 * whose address reads as loopback through a misconfigured proxy is refused as well.
 *
 * @param request - The request, whose headers are read.
 * @param context - The exchange, whose client address is read: with no forwarding header believed, it is the socket's peer.
 * @param next - The rest of the route.
 * @returns What the rest answers.
 * @throws {HttpError} 403 `loopback-only` for a caller from anywhere else, or one that came through a proxy.
 */
export const operatorDoor: Step = async (request, context, next) => {
  const { address } = context.client
  // how: a listener on `::` sees an IPv4 caller under its mapped IPv6 address
  const loopback = address === '::1' || address.replace('::ffff:', '').startsWith('127.')
  if (!loopback || FORWARDED.some((name) => request.headers[name] !== undefined)) {
    context.annotate('refused', 'loopback-only')
    throw httpError(403, 'loopback-only')
  }
  return next()
}
