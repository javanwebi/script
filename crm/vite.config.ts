import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  // Keep the CRM deployable below /crm/ while using Vite's default,
  // dependency-aware chunking. Manual vendor splitting previously separated
  // React from packages that import its hooks and caused a blank-screen crash
  // (Cannot read properties of undefined: useLayoutEffect).
  base: command === 'build' ? './' : '/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
    dedupe: ['react', 'react-dom'],
  },
  build: {
    rollupOptions: {
      output: {
        // Intentionally do not define manualChunks here. Let Rollup preserve
        // the dependency graph for React, Radix and Motion.
      },
    },
  },
  server: {
    // HMR is disabled in AI Studio via DISABLE_HMR env VAR.
    // Do not modify—file watching is disabled to prevent flickering during agent edits.
    hmr: process.env.DISABLE_HMR !== 'true',
    // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  },
}));
