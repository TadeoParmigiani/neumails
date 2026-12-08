import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // La API corre aparte; el proxy mantiene un solo origen (cookies SameSite=Strict).
    proxy: { '/api': 'http://127.0.0.1:3000' },
  },
});
