import type { Running } from './__test-utils__/run'
import type { Received } from './__test-utils__/upstreams'
import { createServer } from 'node:net'
import { after, before } from 'node:test'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { FEEDBACK_HOST, refuseGateway, requestLine, RUNS_HOST, RUNS_KEY, runGateway, STATS_HOST, useUpstreams } from './__test-utils__/run'
import { BADGE } from './__test-utils__/upstreams'

/** The largest body either service takes: 8 MiB. */
const LARGEST_BODY = 8388608

/**
 * Reads what a stand-in says it received.
 *
 * @param body - The stand-in's answer, as the gateway passed it on.
 * @returns The request as the stand-in saw it.
 */
const received = (body: Buffer): Received => parse(body.toString('utf8')) as Received

describe('the gateway', () => {
  const upstreams = useUpstreams()
  let gateway: Running

  before(async () => {
    gateway = await runGateway(upstreams)
  })

  after(async () => {
    await gateway.stop()
  })

  describe('in front of the run-state service', () => {
    it('forwards a request for its host to it with the target as sent', async () => {
      expect(received((await gateway.send('/v1/acme/runs?limit=2', { host: RUNS_HOST })).body)).toMatchObject({
        upstream: 'run-state',
        method: 'GET',
        target: '/v1/acme/runs?limit=2',
      })
    })

    it('sends the key the service knows the gateway by under its own header', async () => {
      expect(received((await gateway.send('/v1/acme/runs', { host: RUNS_HOST })).body).key).toBe(RUNS_KEY)
    })

    it('names the service by its own origin and the client by the address the gateway read', async () => {
      const answer = await gateway.send('/v1/acme/runs', { host: RUNS_HOST })
      expect(received(answer.body)).toMatchObject({ host: upstreams.runs.origin.slice('http://'.length), forwardedFor: '127.0.0.1' })
    })

    it('reads the client two hops back, as the platform edge hands it on', async () => {
      const answer = await gateway.send('/v1/acme/runs', {
        host: RUNS_HOST,
        headers: { 'x-forwarded-for': '192.0.2.1, 203.0.113.5, 10.0.0.9' },
      })
      expect(received(answer.body).forwardedFor).toBe('203.0.113.5')
    })

    it('passes the service answer on byte for byte with its caching headers', async () => {
      const answer = await gateway.send('/badge.svg', { host: RUNS_HOST })
      expect({
        status: answer.status,
        type: answer.headers['content-type'],
        cache: answer.headers['cache-control'],
        tag: answer.headers['etag'],
        body: answer.body.equals(BADGE),
      }).toEqual({ status: 200, type: 'image/svg+xml', cache: 'public, max-age=300', tag: '"b1"', body: true })
    })

    it('passes on a body as large as either service takes', async () => {
      const answer = await gateway.send('/v1/acme/graph', { method: 'PUT', host: RUNS_HOST, body: Buffer.alloc(LARGEST_BODY, 7) })
      expect(received(answer.body).bytes).toBe(LARGEST_BODY)
    })

    it('refuses a larger body with 413 before the service is asked', async () => {
      const answer = await gateway.send('/v1/acme/graph', {
        method: 'PUT',
        host: RUNS_HOST,
        headers: { expect: '100-continue' },
        body: Buffer.alloc(LARGEST_BODY + 1, 7),
      })
      expect(answer.status).toBe(413)
    })

    it('passes on the service refusing an upload before it reads the body', async () => {
      const answer = await gateway.send('/early', { method: 'PUT', host: RUNS_HOST, body: Buffer.alloc(65536, 7) })
      expect({ status: answer.status, challenge: answer.headers['www-authenticate'] }).toEqual({ status: 401, challenge: 'Bearer' })
    })

    it('writes the client and the host ahead of what the forward noted in the request line', async () => {
      await gateway.send('/v1/acme/status', { host: RUNS_HOST })
      expect(await requestLine(gateway, '/v1/acme/status')).toMatch(/ client=127\.0\.0\.1 host=runs\.example upstream=run-state /)
    })
  })

  describe('in front of the statistics service', () => {
    it('forwards a request for its host to it', async () => {
      expect(received((await gateway.send('/v1/downloads', { host: STATS_HOST })).body).upstream).toBe('statistics')
    })

    it('matches the host in any letter case and with a port', async () => {
      expect(received((await gateway.send('/v1/downloads', { host: 'Stats.Example:443' })).body).upstream).toBe('statistics')
    })

    it('sends no key before one is set', async () => {
      expect(received((await gateway.send('/v1/downloads', { host: STATS_HOST })).body).key).toBeNull()
    })

    it('passes on a path the service claims for none of its routes, for its own tripwire to judge', async () => {
      expect((await gateway.send('/.env', { host: STATS_HOST })).status).toBe(404)
    })
  })

  describe('in front of the feedback service', () => {
    it('forwards a submission for its host to it with the target as sent', async () => {
      const answer = await gateway.send('/v1/ratings', { method: 'POST', host: FEEDBACK_HOST, body: Buffer.from('{}') })
      expect(received(answer.body)).toMatchObject({ upstream: 'feedback', method: 'POST', target: '/v1/ratings' })
    })
  })

  describe('for a host it does not know', () => {
    it('answers 404', async () => {
      expect((await gateway.send('/v1/downloads', { host: 'elsewhere.example' })).status).toBe(404)
    })

    it('writes the client and no host in the request line', async () => {
      await gateway.send('/unknown-host', { host: 'elsewhere.example' })
      expect(await requestLine(gateway, '/unknown-host')).toMatch(
        / status=404 outcome=sent ms=\d+ client=127\.0\.0\.1 tripwire=scan\.unknown-host failure=not-found$/
      )
    })
  })

  describe('to the platform', () => {
    it('answers the health probe on any host', async () => {
      expect((await gateway.send('/healthz', { host: 'elsewhere.example' })).body.toString('utf8')).toBe('ok')
    })

    it('is ready without asking the services behind it', async () => {
      expect(parse((await gateway.send('/readyz', { host: 'elsewhere.example' })).body.toString('utf8'))).toEqual({
        ready: true,
        checks: {},
      })
    })
  })
})

describe('the gateway against a scanner', () => {
  const upstreams = useUpstreams()

  it('refuses every request of a client whose request for an unknown host tripped the wire', async () => {
    const gateway = await runGateway(upstreams)
    const scanner = { 'x-forwarded-for': '203.0.113.9, 10.0.0.9' }
    const first = await gateway.send('/.env', { host: 'elsewhere.example', headers: scanner })
    const next = await gateway.send('/v1/downloads', { host: STATS_HOST, headers: scanner })
    expect({ first: first.status, next: next.status }).toEqual({ first: 404, next: 403 })
  })

  it('refuses every request of a client that named a host the gateway does not forward', async () => {
    const gateway = await runGateway(upstreams)
    const scanner = { 'x-forwarded-for': '203.0.113.11, 10.0.0.9' }
    const first = await gateway.send('/', { host: 'gateway.up.example', headers: scanner })
    const next = await gateway.send('/v1/downloads', { host: STATS_HOST, headers: scanner })
    expect({ first: first.status, next: next.status }).toEqual({ first: 404, next: 403 })
  })

  it('refuses a known host spelled with a trailing dot, and leaves its client alone', async () => {
    const gateway = await runGateway(upstreams)
    const client = { 'x-forwarded-for': '203.0.113.12, 10.0.0.9' }
    const first = await gateway.send('/v1/downloads', { host: `${STATS_HOST}.:443`, headers: client })
    const next = await gateway.send('/v1/downloads', { host: STATS_HOST, headers: client })
    expect({ first: first.status, next: next.status }).toEqual({ first: 404, next: 200 })
  })

  it('writes the refusal of a trailing dot in the request line', async () => {
    const gateway = await runGateway(upstreams)
    await gateway.send('/trailing-dot', { host: `${RUNS_HOST}.` })
    expect(await requestLine(gateway, '/trailing-dot')).toMatch(/ host-refused=trailing-dot failure=not-found$/)
  })

  it('leaves alone a client whose request for an unknown host a page of another site started', async () => {
    const gateway = await runGateway(upstreams)
    const client = { 'x-forwarded-for': '203.0.113.13, 10.0.0.9', 'sec-fetch-site': 'cross-site' }
    await gateway.send('/', { host: 'gateway.up.example', headers: client })
    expect((await gateway.send('/v1/downloads', { host: STATS_HOST, headers: client })).status).toBe(200)
  })

  it('leaves a client alone whose scanner path went to a host it knows', async () => {
    const gateway = await runGateway(upstreams)
    const client = { 'x-forwarded-for': '203.0.113.10, 10.0.0.9' }
    await gateway.send('/.env', { host: STATS_HOST, headers: client })
    expect((await gateway.send('/v1/downloads', { host: STATS_HOST, headers: client })).status).toBe(200)
  })
})

describe('the gateway count of requests', () => {
  const upstreams = useUpstreams()

  it('refuses an address past its requests a minute, whichever service they are for', async () => {
    const gateway = await runGateway(upstreams, { env: { GATEWAY_REQUESTS_PER_MINUTE: '2' } })
    await gateway.send('/v1/downloads', { host: STATS_HOST })
    await gateway.send('/v1/acme/runs', { host: RUNS_HOST })
    const third = await gateway.send('/v1/downloads', { host: STATS_HOST })
    expect({ status: third.status, retry: third.headers['retry-after'] }).toEqual({ status: 429, retry: expect.any(String) })
  })

  it('counts each address apart', async () => {
    const gateway = await runGateway(upstreams, { env: { GATEWAY_REQUESTS_PER_MINUTE: '1' } })
    await gateway.send('/v1/downloads', { host: STATS_HOST, headers: { 'x-forwarded-for': '203.0.113.20, 10.0.0.9' } })
    expect(
      (await gateway.send('/v1/downloads', { host: STATS_HOST, headers: { 'x-forwarded-for': '203.0.113.21, 10.0.0.9' } })).status
    ).toBe(200)
  })
})

describe('the gateway budget of answer bytes', () => {
  const upstreams = useUpstreams()

  /**
   * Runs a gateway whose budget for the statistics service is two badges, and spends it.
   *
   * @returns The gateway, its budget spent.
   */
  const spent = async (): Promise<Running> => {
    const gateway = await runGateway(upstreams, { env: { GATEWAY_BYTES_PER_HOUR_STATISTICS: `${2 * BADGE.length}` } })
    await gateway.send('/badge.svg', { host: STATS_HOST })
    await gateway.send('/badge.svg', { host: STATS_HOST })
    return gateway
  }

  it('refuses a read past the budget with 503 until the hour has let the bytes go', async () => {
    const answer = await (await spent()).send('/badge.svg', { host: STATS_HOST })
    expect({ status: answer.status, retry: answer.headers['retry-after'] }).toEqual({ status: 503, retry: '3600' })
  })

  it('lands a keyed write while the budget is spent', async () => {
    const answer = await (
      await spent()
    ).send('/v1/sizes/acme/lib/1.0.0', { method: 'PUT', host: STATS_HOST, headers: { 'x-api-key': 'k' } })
    expect(answer.status).toBe(200)
  })

  it('counts each service apart', async () => {
    expect((await (await spent()).send('/badge.svg', { host: RUNS_HOST })).status).toBe(200)
  })

  it('writes one line when the budget is spent, however many requests it refuses', async () => {
    const gateway = await spent()
    await gateway.send('/badge.svg', { host: STATS_HOST })
    await gateway.send('/badge.svg', { host: STATS_HOST })
    expect(gateway.written.filter((line) => line.startsWith('failure code=egress-budget-statistics '))).toHaveLength(1)
  })
})

describe('the gateway at start', () => {
  const upstreams = useUpstreams()

  it('refuses to start when two services are named by the same host', async () => {
    const refusal = await refuseGateway(upstreams, { env: { GATEWAY_HOST_STATISTICS: RUNS_HOST } })
    expect({ exitCode: refusal.exitCode, named: refusal.output.includes('GATEWAY_HOST_RUN_STATE and GATEWAY_HOST_STATISTICS') }).toEqual({
      exitCode: 1,
      named: true,
    })
  })

  it('names the pair when feedback shares a host with another service', async () => {
    const refusal = await refuseGateway(upstreams, { env: { GATEWAY_HOST_FEEDBACK: STATS_HOST } })
    expect(refusal.output.includes('GATEWAY_HOST_STATISTICS and GATEWAY_HOST_FEEDBACK')).toBe(true)
  })

  it('exits with code 1 when its port is taken', async () => {
    const taken = createServer()
    const port = await createPromise<number>((resolve) =>
      taken.listen(0, '127.0.0.1', () => resolve((taken.address() as { port: number }).port))
    )
    const refusal = await refuseGateway(upstreams, { env: { PORT: `${port}` } }).finally(() => taken.close())
    expect(refusal.exitCode).toBe(1)
  })

  it('exits with code 0 once it is asked to stop', async () => {
    const gateway = await runGateway(upstreams)
    expect(await gateway.stop()).toBe(0)
  })
})
