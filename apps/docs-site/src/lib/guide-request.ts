import { newIssuePage } from './repository'

/**
 * The repository issue form that collects guide requests. Prefilling works by
 * field id, which is the host's own mechanism, so no credentials, API calls, or
 * client-side integration are involved: the reader lands on a normal new-issue
 * page with the context already typed in, and reviews and submits it there.
 */
const GUIDE_REQUEST_TEMPLATE = 'guide_request.yml'

/**
 * Build the URL that opens a prefilled guide request on the repository's host.
 *
 * The package is prefilled only when the reader arrived from a package-scoped
 * view, so a request made from the unfiltered index does not claim a package
 * the reader never named.
 *
 * @param packageName - npm package the reader was looking at, when there was one
 * @returns Absolute new-issue URL targeting the guide request form
 *
 * @example Offer a request from a package's empty guides view
 * ```ts
 * buildGuideRequestUrl('@hyperfrontend/nexus')
 * // the host's new-issue form, its title naming the package and its package field filled in
 * ```
 */
export function buildGuideRequestUrl(packageName?: string): string {
  return newIssuePage({
    template: GUIDE_REQUEST_TEMPLATE,
    title: packageName ? `[GUIDE] ${packageName}: ` : '[GUIDE] ',
    fields: packageName ? { package: packageName } : undefined,
  })
}
