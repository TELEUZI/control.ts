import { copyFileSync, mkdirSync, readdirSync } from 'fs';
import { defineConfig } from 'vite';

const components = readdirSync('src/', 'utf-8');
const entries = Object.fromEntries(
  components.filter((file) => file.endsWith('.ts')).map((file) => [file.slice(0, -3), `src/${file}`]),
);
entries.dnd = 'src/dnd/index.ts';

export default defineConfig({
  plugins: [
    {
      name: 'copy-dnd-css',
      closeBundle() {
        mkdirSync('dist/dnd', { recursive: true });
        copyFileSync('src/dnd/dnd.css', 'dist/dnd/dnd.css');
      },
    },
  ],
  build: {
    lib: {
      entry: entries,
      formats: ['cjs', 'es'],
    },
    sourcemap: true,
    target: 'es2020',
  },
  publicDir: false,
});
