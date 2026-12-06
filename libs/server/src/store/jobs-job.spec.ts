import { describe, expect, it } from '@hyperfrontend/testing'
import {
  backoffMs,
  enqueueProblem,
  jobPolicy,
  jobProblem,
  leasedJob,
  leaseOptionsProblem,
  queueOptionProblems,
  queuePolicy,
  resolveLeaseOptions,
} from './jobs-job'

const INVALID = 'store-argument-invalid'

const DEFAULT_POLICY = { attempts: 5, baseMs: 1000, factor: 2, capMs: 300000, jitter: 0.5 }

const FIELDS = {
  tenant: 'acme',
  queue: 'webhooks',
  id: '1',
  payloadText: '{"hook":"deploy","tries":[1,2]}',
  createdAt: 1700000000000,
  attempt: 1,
  maxAttempts: 5,
  delivery: 1,
  leaseUntil: 1700000030000,
}

describe('queueOptionProblems', () => {
  it('finds nothing in options that name nothing', () => {
    expect(queueOptionProblems({})).toEqual([null])
  })

  it.each([1, 65536, 1048576])('accepts a maxPayloadBytes of %s', (maxPayloadBytes) => {
    expect(queueOptionProblems({ maxPayloadBytes })).toEqual([null])
  })

  it.each([0, 1048577, 1.5, Number.NaN])('names a maxPayloadBytes of %s', (maxPayloadBytes) => {
    expect(queueOptionProblems({ maxPayloadBytes })).toEqual(['"maxPayloadBytes" must be an integer between 1 and 1048576.'])
  })

  it('names each problem of the retry policy on a line of its own', () => {
    expect(queueOptionProblems({ retry: { attempts: 0, baseMs: 0 } })).toEqual([
      null,
      'retry: "attempts" must be an integer between 1 and 100.',
      'retry: "baseMs" must be an integer between 1 and 86400000.',
    ])
  })

  it('names a retry policy that is no object', () => {
    expect(queueOptionProblems({ retry: 'never' })).toEqual([null, 'retry: The policy must be an object.'])
  })

  it('names a member of the retry policy that is no field of a policy', () => {
    expect(queueOptionProblems({ retry: { attempts: 8, baseMS: 5000 } })).toEqual([null, 'retry: "baseMS" is not an option.'])
  })

  it('finds nothing in a retry policy that resolves', () => {
    expect(queueOptionProblems({ retry: { attempts: 8, baseMs: 5000 } })).toEqual([null])
  })
})

describe('queuePolicy', () => {
  it('is five attempts with the default waits for a queue that names none', () => {
    expect(queuePolicy({})).toEqual(DEFAULT_POLICY)
  })

  it('is the policy the queue was given, with what it omits filled in', () => {
    expect(queuePolicy({ retry: { attempts: 8, baseMs: 5000 } })).toEqual({ ...DEFAULT_POLICY, attempts: 8, baseMs: 5000 })
  })
})

describe('enqueueProblem', () => {
  it.each([
    ['no options', undefined],
    ['empty options', {}],
    ['a delayMs of 0', { delayMs: 0 }],
    ['a delayMs of ten years', { delayMs: 315360000000 }],
    ['a retry policy that resolves', { retry: { attempts: 1 } }],
  ])('accepts %s', (_name, options) => {
    expect(enqueueProblem(options)).toBeNull()
  })

  it.each([
    ['options that are null', null],
    ['options that are text', 'soon'],
    ['options that are an array', []],
    ['a delayMs of -1', { delayMs: -1 }],
    ['a delayMs of 1.5', { delayMs: 1.5 }],
    ['a delayMs past ten years', { delayMs: 315360000001 }],
    ['a delayMs that is text', { delayMs: '5' }],
    ['a retry policy of no attempts', { retry: { attempts: 0 } }],
    ['a retry policy whose cap is below its first wait', { retry: { attempts: 3, baseMs: 5000, capMs: 1000 } }],
    ['a retry policy with a member that is no field of a policy', { retry: { attempts: 3, baseMS: 5000 } }],
    ['a retry policy that is null', { retry: null }],
    ['a member no enqueue has', { delayMS: 5000 }],
    ['a member no enqueue has beside one it has', { delayMs: 5000, delay: 5000 }],
    ['a member no enqueue has, set to undefined', { runAt: undefined }],
  ])('refuses %s', (_name, options) => {
    expect(enqueueProblem(options)).toBe(INVALID)
  })
})

describe('jobPolicy', () => {
  it('is the policy of the queue for a job enqueued without options', () => {
    expect(jobPolicy(undefined, queuePolicy({}))).toEqual(DEFAULT_POLICY)
  })

  it('is the policy of the queue for a job whose options name none', () => {
    expect(jobPolicy({ delayMs: 5 }, queuePolicy({}))).toEqual(DEFAULT_POLICY)
  })

  it('is the policy of the job, whole, in place of that of the queue', () => {
    expect(jobPolicy({ retry: { attempts: 2 } }, queuePolicy({ retry: { attempts: 9, baseMs: 7 } }))).toEqual({
      ...DEFAULT_POLICY,
      attempts: 2,
    })
  })
})

describe('leaseOptionsProblem', () => {
  it.each([
    ['a leaseMs of 1', { leaseMs: 1 }],
    ['a leaseMs of one day', { leaseMs: 86400000 }],
    ['a limit of 1', { leaseMs: 1000, limit: 1 }],
    ['a limit of 100', { leaseMs: 1000, limit: 100 }],
  ])('accepts %s', (_name, options) => {
    expect(leaseOptionsProblem(options)).toBeNull()
  })

  it.each([
    ['no options', undefined],
    ['options that are null', null],
    ['options that are a number', 30000],
    ['no leaseMs', {}],
    ['a leaseMs of 0', { leaseMs: 0 }],
    ['a leaseMs past one day', { leaseMs: 86400001 }],
    ['a leaseMs of 1.5', { leaseMs: 1.5 }],
    ['a leaseMs that is text', { leaseMs: '1000' }],
    ['a limit of 0', { leaseMs: 1000, limit: 0 }],
    ['a limit of 101', { leaseMs: 1000, limit: 101 }],
    ['a limit of 1.5', { leaseMs: 1000, limit: 1.5 }],
    ['a limit that is null', { leaseMs: 1000, limit: null }],
    ['a member no lease has', { leaseMs: 1000, max: 10 }],
    ['a member no lease has, set to undefined', { leaseMs: 1000, queue: undefined }],
  ])('refuses %s', (_name, options) => {
    expect(leaseOptionsProblem(options)).toBe(INVALID)
  })
})

describe('resolveLeaseOptions', () => {
  it('takes one job when the options name no limit', () => {
    expect(resolveLeaseOptions({ leaseMs: 30000 })).toEqual({ leaseMs: 30000, limit: 1 })
  })

  it('keeps a limit that was given', () => {
    expect(resolveLeaseOptions({ leaseMs: 30000, limit: 10 })).toEqual({ leaseMs: 30000, limit: 10 })
  })
})

describe('jobProblem', () => {
  it('accepts a value with a tenant, an id and a delivery, whatever else it holds', () => {
    expect(jobProblem({ tenant: 'acme|eu', id: '999999999999999', delivery: Number.MAX_SAFE_INTEGER, attempt: 'ignored' })).toBeNull()
  })

  it.each([
    ['a value that is null', null],
    ['a value that is text', '12'],
    ['a value that is an array', []],
    ['no tenant', { id: '1', delivery: 1 }],
    ['a tenant with a space', { tenant: 'ac me', id: '1', delivery: 1 }],
    ['no id', { tenant: 'acme', delivery: 1 }],
    ['an id that is a number', { tenant: 'acme', id: 1, delivery: 1 }],
    ['an id of 0', { tenant: 'acme', id: '0', delivery: 1 }],
    ['an id with a leading zero', { tenant: 'acme', id: '01', delivery: 1 }],
    ['an id of 16 digits', { tenant: 'acme', id: '1234567890123456', delivery: 1 }],
    ['no delivery', { tenant: 'acme', id: '1' }],
    ['a delivery of 0', { tenant: 'acme', id: '1', delivery: 0 }],
    ['a delivery of 1.5', { tenant: 'acme', id: '1', delivery: 1.5 }],
    ['a delivery past the safe integers', { tenant: 'acme', id: '1', delivery: Number.MAX_SAFE_INTEGER + 1 }],
    ['a delivery that is text', { tenant: 'acme', id: '1', delivery: '1' }],
  ])('refuses %s', (_name, job) => {
    expect(jobProblem(job)).toBe(INVALID)
  })
})

describe('leasedJob', () => {
  it('builds the job a worker receives, its payload parsed from the text', () => {
    expect(leasedJob(FIELDS)).toEqual({
      tenant: 'acme',
      queue: 'webhooks',
      id: '1',
      payload: { hook: 'deploy', tries: [1, 2] },
      createdAt: 1700000000000,
      attempt: 1,
      maxAttempts: 5,
      delivery: 1,
      leaseUntil: 1700000030000,
    })
  })

  it('carries no member for the text of the payload', () => {
    expect(Object.keys(leasedJob(FIELDS))).not.toContain('payloadText')
  })

  it('freezes the job', () => {
    expect(Object.isFrozen(leasedJob(FIELDS))).toBe(true)
  })

  it('parses a payload afresh for each hand-out', () => {
    expect(leasedJob(FIELDS).payload).not.toBe(leasedJob(FIELDS).payload)
  })

  it('throws for a text that is no JSON', () => {
    expect(() => leasedJob({ ...FIELDS, payloadText: '{"hook"' })).toThrow(SyntaxError)
  })
})

describe('backoffMs', () => {
  it.each([
    [1, 1000],
    [2, 2000],
    [4, 8000],
  ])('answers the wait after attempt %s of five', (attempts, wait) => {
    expect(backoffMs(queuePolicy({}), attempts, () => 0)).toBe(wait)
  })

  it('removes the share of the wait the draw says', () => {
    expect(backoffMs(queuePolicy({}), 1, () => 0.5)).toBe(750)
  })

  it.each([5, 6])('answers null when attempt %s of five failed: the job is dead', (attempts) => {
    expect(backoffMs(queuePolicy({}), attempts, () => 0)).toBeNull()
  })

  it('draws nothing for a job that is dead', () => {
    let draws = 0
    backoffMs(queuePolicy({ retry: { attempts: 1 } }), 1, () => {
      draws += 1
      return 0
    })
    expect(draws).toBe(0)
  })
})
