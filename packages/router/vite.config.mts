import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: {
        index: 'src/index.ts',
        matcher: 'src/matcher.ts',
        signals: 'src/signals.ts',
      },
      formats: ['cjs', 'es'],
    },
    rollupOptions: {
      external: [/^@control\.ts\//, /^@preact\/signals-core/],
    },
    sourcemap: true,
    target: 'es2020',
  },
  publicDir: false,
});
