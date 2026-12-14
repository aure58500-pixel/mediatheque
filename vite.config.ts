import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { viteStaticCopy } from 'vite-plugin-static-copy'

const pdfjsAssets = ['cmaps', 'standard_fonts', 'wasm', 'iccs'] as const

/**
 * GitHub Pages serves a project site from a sub-path (https://<user>.github.io/<repo>/)
 * and cannot rewrite unknown URLs to index.html. With GITHUB_PAGES=true:
 *  - the base path becomes /<repo>/ (taken from GITHUB_REPOSITORY, set by GitHub Actions);
 *  - index.html is also published as 404.html, so that reloading or opening a deep
 *    link (/mediatheque/bibliotheque, /mediatheque/partition/…) still starts the application.
 * BASE_PATH overrides the base path for any other host (e.g. BASE_PATH=/ for a custom domain).
 */
const githubPages = process.env.GITHUB_PAGES === 'true'
const repository = process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'mediatheque'
const base = process.env.BASE_PATH ?? (githubPages ? `/${repository}/` : '/')

function spaFallbackFor404(): Plugin {
  return {
    name: 'portee:github-pages-spa-fallback',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const index = bundle['index.html']
      if (index?.type !== 'asset') {
        this.error('index.html is missing from the bundle: cannot create 404.html')
        return
      }
      this.emitFile({ type: 'asset', fileName: '404.html', source: index.source })
      // No Jekyll processing on GitHub Pages: files are served exactly as built.
      this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    // PDF.js loads these assets on demand (non-embedded fonts, CJK encodings,
    // JPEG 2000 / JBIG2 decoders, colour profiles). They are served as static
    // files so rendering fidelity does not depend on any external CDN.
    viteStaticCopy({
      targets: pdfjsAssets.map((dir) => ({
        src: `node_modules/pdfjs-dist/${dir}/*`,
        dest: `pdfjs/${dir}`,
        rename: { stripBase: true },
      })),
    }),
    githubPages && spaFallbackFor404(),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    // The only chunk above Vite's 500 kB default is PDF.js (≈ 150 kB gzipped),
    // which is downloaded on demand when a score is opened or imported.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // The React runtime changes rarely: keeping it in its own chunk lets browsers
        // reuse it across app updates. Everything else (PDF.js, animation features,
        // reader, dialogs…) is split automatically and loaded on demand.
        codeSplitting: {
          groups: [{ name: 'react', test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ }],
        },
      },
    },
  },
  server: { port: 5173 },
  preview: { port: 4173 },
})
