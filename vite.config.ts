import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// assets/ is served as the public root, so assets/cities/x.webp loads from ./cities/x.webp.
// base './' keeps the build working from any sub-path (GitHub Pages, itch.io, a local file server).
// Two pages: index.html is the war strategy game, monopoly.html the original board game.
export default defineConfig({
  base: './',
  publicDir: 'assets',
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        monopoly: resolve(__dirname, 'monopoly.html'),
      },
    },
  },
});
