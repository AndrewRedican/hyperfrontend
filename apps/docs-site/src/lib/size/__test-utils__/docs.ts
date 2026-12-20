import type { SizeDocs } from '../docs'

/** The documentation of a package whose service entry point has a page, with one export in the reference. */
export const DOCS: SizeDocs = {
  packageHref: '/docs/libraries/forge/',
  entries: {
    './service': {
      href: '/docs/libraries/forge/service/',
      reference: '/docs/libraries/forge/service/',
      kinds: { runForge: 'function', settings: 'variable' },
    },
    '.': { href: null, reference: '/docs/libraries/forge/', kinds: { forge: 'namespace' } },
  },
  packages: { '@hyperfrontend/server': { docs: '/docs/libraries/server/', sizes: '/docs/sizes/server/' } },
}
