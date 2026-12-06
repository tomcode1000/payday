import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['src/core/**/*.test.ts', 'server/src/**/*.test.ts', 'eval/**/*.test.ts'],
    environment: 'node',
  },
})
