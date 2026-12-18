import { defineConfig } from 'vite';

export default defineConfig({
  base: '/todo-list/',
  resolve: {
    tsconfigPaths: true,
  },
  css: {
    modules: {
      localsConvention: 'camelCase',
    },
  },
});
