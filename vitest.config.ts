import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Upstream checkouts have their own workspace tests and test environment.
  test: { include: ['tests/**/*.test.{ts,mjs}'] },
})
