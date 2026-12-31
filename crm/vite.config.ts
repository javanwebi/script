import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(({command}) => {
  return {
    base: command === 'build' ? './' : '/',
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('xlsx')) return 'xlsx-vendor';
              if (id.includes('lucide-react')) return 'lucide-vendor';
              if (id.includes('motion')) return 'motion-vendor';
              if (id.includes('react-dom') || id.includes('react/')) return 'react-vendor';
              return 'vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // Sandbox live previews are served from *.e2b.app; Vite blocks unknown hosts by default.
      allowedHosts: ['.e2b.app', 'localhost', '127.0.0.1'],
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
