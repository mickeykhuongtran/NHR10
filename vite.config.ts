import path from 'path';
import { defineConfig, loadEnv, type Plugin, type PreviewServer, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';

// Keep the public documentation route identical in development and preview.
const integrationManualRoute = (): Plugin => {
    const mount = (server: ViteDevServer | PreviewServer) => {
      server.middlewares.use((req, _res, next) => {
        const match = req.url?.match(/^\/integration-manual\/?(\?.*)?$/);
        if (match) req.url = `/integration-manual/index.html${match[1] ?? ''}`;
        next();
      });
    };
    return {
      name: 'integration-manual-route',
      configureServer: mount,
      configurePreviewServer: mount,
    };
};

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      cacheDir: '.vite-cache',
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react(), integrationManualRoute()],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
