import type { ServiceClock } from '@hyperfrontend/server'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/** The system's timers and wall time, which every timer of the service is set on unless a spec hands in its own. */
export const SYSTEM_CLOCK: ServiceClock = /*#__PURE__*/ freeze({
  now: () => dateNow(),
  setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
  clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
})
