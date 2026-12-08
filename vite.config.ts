import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { offlineShell } from './scripts/offline-shell';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), offlineShell()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@core': path.resolve(__dirname, './src/core'),
      '@features': path.resolve(__dirname, './src/features'),
      '@components': path.resolve(__dirname, './src/components'),
      '@layouts': path.resolve(__dirname, './src/layouts'),
      '@hooks': path.resolve(__dirname, './src/hooks'),
      '@utils': path.resolve(__dirname, './src/utils'),
    },
  },
  server: {
    port: 3001,
  },
});
