import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@familia1969/shared-domain': path.resolve(__dirname, 'packages/shared-domain/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: [
        'packages/shared-domain/src/**/*.ts',
        'apps/barber-platform/src/modules/whatsapp/fsm.ts',
        'apps/barber-platform/src/modules/billing/**/*.ts',
      ],
      thresholds: {
        branches: 90,
      },
    },
  },
});
