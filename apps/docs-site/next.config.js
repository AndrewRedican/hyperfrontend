/**
 * Content type served for the machine-readable counterpart of every
 * documentation page.
 *
 * `text/plain` rather than `text/markdown`: browsers have no renderer for
 * `text/markdown` and download the file instead of showing it, which turns
 * "view this page as Markdown" into a save dialog. Command-line clients,
 * scripts, and agents read UTF-8 text either way, so plain text is the type
 * that works for every consumer rather than most of them.
 *
 * A static export has no request pipeline to attach headers to, so the
 * deployed site repeats the rule in the `_headers` file its build writes
 * (`src/lib/edge-headers.ts`).
 */
const MARKDOWN_CONTENT_TYPE = 'text/plain; charset=utf-8'

/**
 * Where a local review's build writes its static export, relative to this
 * directory: set by `scripts/preview.ts --built`, so the export a reviewer is
 * shown never takes the place of `out/` or of another review's export.
 */
const REVIEW_EXPORT_DIR = process.env.HF_DOCS_REVIEW_EXPORT_DIR

/** Whether this build is a static export: a deployment's, or a local review's. */
const STATIC_EXPORT = Boolean(process.env.HF_DOCS_DEPLOYMENT || REVIEW_EXPORT_DIR)

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // A deployment's build is a static export; HF_DOCS_DEPLOYMENT is set by the run that deploys it
  ...(STATIC_EXPORT && { output: 'export' }),
  // With a static export, a distDir other than .next names where the export goes; the build's own files stay in .next
  ...(REVIEW_EXPORT_DIR && { distDir: REVIEW_EXPORT_DIR }),
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  // Allow Codespaces proxy
  allowedDevOrigins: ['*.app.github.dev'],
  // Static export has no request pipeline to attach headers to, so this runs only for the local server build
  ...(!STATIC_EXPORT && {
    async headers() {
      return [
        {
          source: '/:path*.md',
          headers: [{ key: 'Content-Type', value: MARKDOWN_CONTENT_TYPE }],
        },
      ]
    },
  }),
}

module.exports = nextConfig
