import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// The service, and the paths it serves that the page asks for
const service = process.env.SCRY_SERVICE ?? 'http://127.0.0.1:8080';
const servicePaths = ['/maps', '/clocks', '/asset-pack', '/biomes'];

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env.PORT ?? 5173),
    strictPort: true,
    proxy: Object.fromEntries(servicePaths.map(path => [path, service])),
  },
  worker: { format: 'es' },
  test: { include: ['src/**/*.test.ts'] },
});
