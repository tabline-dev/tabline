import { existsSync, readFileSync } from 'node:fs';
import { tokenPath, trackerHome } from '@tracker/core/paths';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const boardServer = process.env['TABLINE_BOARD_URL'] ?? 'http://127.0.0.1:4477';

function devToken(): Plugin {
  return {
    name: 'tracker-dev-token',
    apply: 'serve',
    transformIndexHtml: (html) => {
      const path = tokenPath(trackerHome());
      const token = existsSync(path) ? readFileSync(path, 'utf8').trim() : '';
      return html.replace(
        '<meta name="tracker-token" content="" />',
        `<meta name="tracker-token" content="${token}" />`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), devToken()],
  server: {
    proxy: {
      '/api': { target: boardServer, changeOrigin: true },
      '/events': { target: boardServer.replace(/^http/, 'ws'), ws: true, changeOrigin: true },
      '/term': { target: boardServer.replace(/^http/, 'ws'), ws: true, changeOrigin: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
