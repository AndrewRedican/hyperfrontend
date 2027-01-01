import type { Product } from '@/lib/products'
import { CodeBlock } from '@/components/code-block'
import { H2 } from '@/components/heading-with-anchor'
import { addressesOf, repositoryAt } from '@hyperfrontend/forge/hosts'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { EXAMPLE_CHANGE_REQUEST, EXAMPLE_REMOTES } from './forge-content'

/** One remote and the address the library writes for its change request. */
interface HostRow {
  /** The Git remote */
  remote: string
  /** The host's name, as the remote spells it */
  host: string
  /** The change request's page, or null where nobody has confirmed one */
  address: string | null
}

/**
 * Ask the library itself for each example remote's change request page, at
 * build time, so the table can never claim an address the package does not write.
 *
 * @returns One row per example remote
 * @throws {Error} When an example remote is not one the library recognises
 */
function hostRows(): HostRow[] {
  return EXAMPLE_REMOTES.map((remote) => {
    const repository = repositoryAt(remote)
    if (repository === null) throw createError(`forge/hosts does not recognise the example remote ${remote}`)
    return {
      remote,
      host: repository.host.origin.replace(/^[a-z]+:\/\//, ''),
      address: addressesOf(repository).changeRequest(EXAMPLE_CHANGE_REQUEST),
    }
  })
}

/** The example, as a reader would write it. */
const SNIPPET = `import { addressesOf, repositoryAt } from '@hyperfrontend/forge/hosts'

const repository = repositoryAt(remote)
addressesOf(repository).changeRequest('${EXAMPLE_CHANGE_REQUEST}')`

/** Props for {@link ForgeAnyHost}. */
export interface ForgeAnyHostProps {
  /** Whose reference the section links to */
  product: Product
}

/**
 * Forge's other half, for the author of a tool rather than the operator of a
 * host: the same call answers the right link on each host, and null where a
 * page is not confirmed, so a tool never links to a page that may not exist.
 *
 * @param props - See {@link ForgeAnyHostProps}
 * @param props.product - Whose reference the section links to
 * @returns The section
 */
export function ForgeAnyHost({ product }: ForgeAnyHostProps) {
  const rows = hostRows()
  return (
    <section aria-labelledby="forge-any-host" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8 lg:pb-20">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-16">
        <div className="lg:col-span-5">
          <p className="font-mono text-xs font-semibold tracking-[0.16em] text-slate-500 uppercase dark:text-slate-400">For tool authors</p>
          <H2 id="forge-any-host" className="mt-3 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            One call, whichever host
          </H2>
          <p className="mt-3 text-lg leading-relaxed text-slate-600 dark:text-slate-300">
            A release script or a bot usually spells out one host. With the same package the host is a value your tool is handed, for links,
            pull requests, releases and webhooks alike.
          </p>
          <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
            It imports no Node.js built-in, so it runs in a browser too.{' '}
            <a
              href={`${product.docsRoute}/hosts/`}
              className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
            >
              Hosts reference <span aria-hidden="true">→</span>
            </a>
          </p>
        </div>
        <div className="min-w-0 lg:col-span-7">
          <CodeBlock code={SNIPPET} language="typescript" layout="full" className="mt-0" />
          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                The address each remote&apos;s change request {EXAMPLE_CHANGE_REQUEST} gets, computed by the package
              </caption>
              <thead className="bg-slate-50 text-xs tracking-wider text-slate-500 uppercase dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    remote
                  </th>
                  <th scope="col" className="px-4 py-2.5 font-semibold">
                    answers
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono text-xs dark:divide-slate-800">
                {rows.map((row) => (
                  <tr key={row.remote}>
                    <td className="px-4 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-400">{row.remote}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {row.address === null ? (
                        <span className="text-slate-500 dark:text-slate-400">
                          <span className="forge-ink font-semibold">null</span>
                          <span className="ml-2 font-sans">no confirmed page on {row.host}, so no link</span>
                        </span>
                      ) : (
                        <span className="text-slate-900 dark:text-slate-100">{row.address}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  )
}
