import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2022',
    rolldownOptions: { input: { main: 'index.html', admin: 'admin.html', grapes: 'grapes.html' } },
  },
});
