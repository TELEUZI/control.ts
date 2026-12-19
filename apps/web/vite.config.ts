import { defineConfig } from 'vite';

export default defineConfig({
  base: '/movie-app/',
  resolve: {
    tsconfigPaths: true,
  },
  css: {
    modules: {
      localsConvention: 'camelCase',
    },
  },
});
