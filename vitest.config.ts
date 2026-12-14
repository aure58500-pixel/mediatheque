import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Tests run against the Firebase emulators (see `npm run test:emulators`):
// never against a real project.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
})
