import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/')) return 'vendor';
          if (id.includes('/content/chapters/lesson-')) return 'practice';
          if (id.includes('/content/')) return 'textbook';
        },
      },
    },
  },
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
});

