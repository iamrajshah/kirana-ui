import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      coverage: {
        provider: 'v8',
        reportOnFailure: true,
        include: ['src/**/*.{ts,tsx}'],
        exclude: ['src/**/*.{test,spec}.{ts,tsx}', 'src/**/*.d.ts'],
        reporter: ['text-summary', 'json-summary', 'lcov'],
        thresholds: { lines: 90, statements: 90, branches: 90, functions: 90 },
      },
    },
  })
);
