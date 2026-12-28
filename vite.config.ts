import { readFileSync } from 'node:fs';
import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/PromptVault/',
  plugins: [
    react(),
    {
      name: 'highlight-js-license',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'licenses/highlight.js.txt',
          source: readFileSync(path.resolve(__dirname, 'node_modules/highlight.js/LICENSE')),
        });
      },
    },
  ],
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  }
});
