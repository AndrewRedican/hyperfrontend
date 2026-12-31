/**
 * Where each live demo is served from, deployed and locally.
 *
 * Kept free of imports so tooling outside the Next build (the local preview
 * relay) can read the same facts the manifest embeds from, through Node's
 * own type stripping, instead of keeping a list of its own.
 *
 * @module lib/demo-origins
 */

/** Where one live demo is served from. */
export interface DemoOrigin {
  /** The `NEXT_PUBLIC_*` variable that overrides the deployed address, as `.env.development` sets it. */
  readonly variable: string
  /** Address of the deployed feature app, with a trailing slash; its origin is the demo project's `metadata.deploy.origin`. */
  readonly deployed: string
  /** Loopback port the demo is served on locally, by `hf dev` or by the preview relay standing in for it. */
  readonly localPort: number
  /** Workspace-relative path of the project.json that deploys the demo. */
  readonly project: string
}

/** Every live demo's origin, keyed by manifest slug. */
export const DEMO_ORIGINS = {
  clock: {
    variable: 'NEXT_PUBLIC_CLOCK_FEATURE_URL',
    deployed: 'https://demo-clock-production.up.railway.app/',
    localPort: 4280,
    project: 'apps/demos/clock/project.json',
  },
  heartbeat: {
    variable: 'NEXT_PUBLIC_HEARTBEAT_FEATURE_URL',
    deployed: 'https://demo-heartbeat-production.up.railway.app/',
    localPort: 4281,
    project: 'apps/demos/heartbeat/project.json',
  },
  'koi-pond': {
    variable: 'NEXT_PUBLIC_KOI_POND_FEATURE_URL',
    deployed: 'https://demo-koi-pond-production.up.railway.app/',
    localPort: 4282,
    project: 'apps/demos/koi-pond/host/project.json',
  },
} as const satisfies Record<string, DemoOrigin>
