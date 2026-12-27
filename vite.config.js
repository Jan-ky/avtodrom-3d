import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // сборка открывается из любой папки, в том числе с GitHub Pages
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
});
