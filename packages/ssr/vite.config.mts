import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: 'src/index.ts',
        server: 'src/server.ts',
        client: 'src/client.ts',
      },
      formats: ['cjs', 'es'],
    },
    rollupOptions: {
      external: [/^@control\.ts\//, /^node:/],
    },
    sourcemap: true,
    target: 'es2020',
  },
  publicDir: false,
});
