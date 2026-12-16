import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: __dirname,
  plugins: [react(), tailwindcss()],
  server: {
    port: 5174,
    proxy: {
      '/api/payments': { target: 'http://localhost:4002', changeOrigin: true },
      '/api/admin/scenario': { target: 'http://localhost:4002', changeOrigin: true },
      '/api/admin/config': { target: 'http://localhost:4002', changeOrigin: true },
      '/api': { target: 'http://localhost:4001', changeOrigin: true },
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
  },
});
