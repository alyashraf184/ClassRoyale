import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true,
        configure(proxy) {
          // A dev-server restart can interrupt a request before the API is ready.
          proxy.on('error', (_error, _request, response) => {
            if (response.headersSent || response.writableEnded || response.destroyed) return;
            response.writeHead(503, {
              'Content-Type': 'application/json',
              'Retry-After': '2',
            });
            response.end(JSON.stringify({
              error: 'The service is temporarily unavailable. Please try again shortly.',
            }));
          });
        },
      },
    },
  },
});
