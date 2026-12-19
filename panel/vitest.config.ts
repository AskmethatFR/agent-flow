import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['**/*.test.{ts,tsx}'],
    reporters: ['default', ['json', { outputFile: '../reports/vitest/vitest.json' }]],
  },
  resolve: {
    alias: {
      'react-native': fileURLToPath(new URL('./client/testing/react-native-double.ts', import.meta.url)),
    },
  },
})
