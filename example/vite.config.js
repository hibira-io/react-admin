import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    // The package is linked from "..": use one copy of React and react-admin.
    dedupe: ['react', 'react-dom', 'ra-core', '@tanstack/react-query', 'react-router', 'react-router-dom'],
  },
  server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:3001' } },
});
