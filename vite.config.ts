import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { offlineShell } from './scripts/offline-shell.ts';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), offlineShell()],
  // Retain the Vite 5 browser baseline for older POS WebViews.
  build: { target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'] },
  resolve: {
    alias: {
      // Tesseract's browser distribution omits its Node adapters and npm script metadata.
      'tesseract.js': path.resolve(
        import.meta.dirname,
        'node_modules/tesseract.js/dist/tesseract.esm.min.js'
      ),
      '@': path.resolve(import.meta.dirname, './src'),
      '@core': path.resolve(import.meta.dirname, './src/core'),
      '@features': path.resolve(import.meta.dirname, './src/features'),
      '@components': path.resolve(import.meta.dirname, './src/components'),
      '@layouts': path.resolve(import.meta.dirname, './src/layouts'),
      '@hooks': path.resolve(import.meta.dirname, './src/hooks'),
      '@utils': path.resolve(import.meta.dirname, './src/utils'),
    },
  },
  server: {
    port: 3001,
  },
});
