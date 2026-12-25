import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  base: '/admin/',
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:7002',
      '/uploads': 'http://127.0.0.1:7002',
      '/fonts': 'http://127.0.0.1:7002',
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/naive-ui')) return 'naive-ui';
          if (id.includes('node_modules/vue')) return 'vue-vendor';
          if (id.includes('node_modules')) return 'vendor';
        },
      },
    },
  },
});
