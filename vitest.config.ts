import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

const root = import.meta.dirname;

export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve(root, 'shared'),
      '@core': resolve(root, 'core'),
      '@renderer': resolve(root, 'src'),
    },
  },
  test: {
    environment: 'node',
    // #seam:pdfjs-test-assets – the fonts and decoders the tests draw with, before any test.
    globalSetup: ['scripts/test-setup.mjs'],
    include: [
      'core/**/*.test.ts',
      'electron/**/*.test.ts',
      'shared/**/*.test.ts',
      'src/**/*.test.ts',
      'scripts/**/*.test.ts',
    ],
    exclude: ['node_modules/**', 'out/**', 'release/**'],
  },
});
