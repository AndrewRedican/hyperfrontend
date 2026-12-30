/**
 * Options for the publish executor.
 */
export interface PublishExecutorOptions {
  /** Run in dry-run mode without actually publishing */
  dryRun?: boolean
  /** Custom npm registry URL. Defaults to the registry npm is configured with. */
  registry?: string
  /** NPM dist-tag to publish with. Defaults to `latest`. */
  tag?: string
  /** Publish access level for scoped packages. Defaults to `public`. */
  access?: 'public' | 'restricted'
  /** One-time password for npm 2FA */
  otp?: string
  /** Attach a provenance statement signed with the CI identity token */
  provenance?: boolean
}
