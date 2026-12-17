import { defineConfig } from 'vitest/config';

// Picked up by `ng test` via angular.json → test.options.runnerConfig.
// The Angular unit-test builder compiles the specs; this file only tunes Vitest itself.
export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    reporters: ['default'],
  },
});
