import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiPort = process.env.API_PORT ?? '3001';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5000,
    strictPort: true,
    allowedHosts: true,
    proxy: { '/api': { target: `http://localhost:${apiPort}`, ws: true } },
  },
  preview: { host: '0.0.0.0', port: 5000 },
});
