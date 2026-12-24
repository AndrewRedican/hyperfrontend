import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A kind of name the run-state service holds to a shape: in a path, in a query, or in a document. */
export type RunStateName = 'tenant' | 'host' | 'run' | 'attempt' | 'leg' | 'project' | 'change'

// note: The shape of each kind of name; an attempt is an integer from 1 to 999, written without a leading zero.
const SHAPES: Readonly<Record<RunStateName, RegExp>> = /*#__PURE__*/ freeze({
  tenant: /^[a-z0-9][a-z0-9-]{0,62}$/,
  host: /^[a-z][a-z0-9]{0,15}$/,
  run: /^[A-Za-z0-9._-]{1,64}$/,
  attempt: /^[1-9][0-9]{0,2}$/,
  leg: /^[a-z0-9][a-z0-9-]{0,31}$/,
  project: /^[A-Za-z0-9@/._-]{1,128}$/,
  change: /^[A-Za-z0-9._-]{1,64}$/,
})

/**
 * Tells whether a text is a well-formed name of its kind: the service's name for a repository (`tenant`) or for a CI host (`host`),
 * a run's id, an attempt's number as a path writes it, a leg, a project, or a change request's id.
 *
 * @param kind - Which kind of name the text should be.
 * @param value - The text, as a path, a query or a document holds it.
 * @returns `true` only for a text of the shape its kind has.
 *
 * @example Refusing a name before it is put into a path
 * ```typescript
 * import { isRunStateName } from '@hyperfrontend/forge/runs'
 *
 * isRunStateName('project', '@hyperfrontend/forge') // => true
 * isRunStateName('leg', 'linux') // => true
 * isRunStateName('leg', 'Linux/x64') // => false
 * isRunStateName('attempt', '07') // => false
 * ```
 */
export function isRunStateName(kind: RunStateName, value: string): boolean {
  return SHAPES[kind].test(value)
}
