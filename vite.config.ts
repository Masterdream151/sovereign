import { defineConfig } from 'vite';
const names = { entryFileNames: 'assets/[name].js', chunkFileNames: 'assets/[name].js', assetFileNames: 'assets/[name][extname]' };
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsInlineLimit: 200000, chunkSizeWarningLimit: 3000, modulePreload: false, rollupOptions: { output: { ...names, entryFileNames: 'assets/app.js' } } },
  worker: { format: 'es', rollupOptions: { output: names } },
  plugins: [{ name: 'plain-tags', transformIndexHtml: (html) => html.replace(/ crossorigin/g, '') }],
});
