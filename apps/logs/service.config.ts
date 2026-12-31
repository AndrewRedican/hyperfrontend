import type { LogsSettings } from './src/settings'

/**
 * The configuration the service-logs service is built with: the immutable section holds the structural settings that are fixed when the service is built.
 *
 * `callers` is everyone who may call the service, each with its own key: a writer is a service that sends its lines, which are kept under the
 * writer's name here and under no name of its own choosing; the operator reads them. `retention` bounds what is kept, by age and, where a
 * flood outruns the age, by count, of which each writer has an equal share.
 */
const immutable: LogsSettings = {
  tenant: 'hyperfrontend',
  callers: [
    { name: 'statistics', variable: 'LOGS_KEY_STATISTICS', role: 'writer' },
    { name: 'run-state', variable: 'LOGS_KEY_RUN_STATE', role: 'writer' },
    { name: 'artifact-host', variable: 'LOGS_KEY_ARTIFACT_HOST', role: 'writer' },
    { name: 'shield', variable: 'LOGS_KEY_SHIELD', role: 'writer' },
    { name: 'forge', variable: 'LOGS_KEY_FORGE', role: 'writer' },
    { name: 'gateway', variable: 'LOGS_KEY_GATEWAY', role: 'writer' },
    { name: 'feedback', variable: 'LOGS_KEY_FEEDBACK', role: 'writer' },
    { name: 'operator', variable: 'LOGS_KEY_OPERATOR', role: 'operator' },
  ],
  retention: { days: 7, lines: 400000 },
}

export default { immutable }
