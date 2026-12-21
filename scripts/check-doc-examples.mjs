import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const requireFromControl = createRequire(new URL('../packages/control/package.json', import.meta.url));
const tscBin = requireFromControl.resolve('typescript/bin/tsc');

const DOC_FILES = [
  'README.md',
  'docs/getting-started.md',
  'docs/compatibility-and-lifecycle.md',
  'packages/control/README.md',
  'packages/min/README.md',
  'packages/signals/README.md',
  'packages/router/README.md',
];

const FENCE_REGEX = /```(?:typescript|ts)\r?\n([\s\S]*?)\r?\n```/g;
const MIN_EXPECTED_EXAMPLES = 10;

const tmpDir = path.join(REPO_ROOT, 'node_modules', '.cache', `check-doc-examples-${randomUUID()}`);
mkdirSync(tmpDir, { recursive: true });

try {
  let checkedCount = 0;

  for (const relativeFile of DOC_FILES) {
    const absoluteFile = path.join(REPO_ROOT, relativeFile);
    const content = readFileSync(absoluteFile, 'utf8');
    const baseName = relativeFile.replace(/[/\\]/g, '__').replace(/\.md$/, '');

    let match;
    let blockIndex = 0;
    while ((match = FENCE_REGEX.exec(content)) !== null) {
      blockIndex += 1;
      const rawSnippet = match[1];
      const firstLine = rawSnippet.split(/\r?\n/, 1)[0]?.trim() ?? '';
      if (firstLine === '// check:skip') {
        continue;
      }

      checkedCount += 1;
      const hasModuleSyntax = /^\s*(?:import|export)\b/m.test(rawSnippet);
      const source = hasModuleSyntax ? `${rawSnippet}\n` : `${rawSnippet}\nexport {};\n`;
      const snippetPath = path.join(tmpDir, `${baseName}__${blockIndex}.ts`);
      writeFileSync(snippetPath, source, 'utf8');
    }
  }

  if (checkedCount < MIN_EXPECTED_EXAMPLES) {
    throw new Error(`Expected at least ${MIN_EXPECTED_EXAMPLES} TypeScript examples, found ${checkedCount}.`);
  }

  writeFileSync(
    path.join(tmpDir, 'ambient.d.ts'),
    [
      "declare module '@control.ts/control/dnd/dnd.css';",
      "declare module '@control.ts/min/dnd/dnd.css';",
      "declare module '@control.ts/signals/dnd/dnd.css';",
      '',
    ].join('\n'),
    'utf8',
  );

  const relFromTmp = (target) => path.relative(tmpDir, path.join(REPO_ROOT, target)).replaceAll('\\', '/');

  const tsconfig = {
    compilerOptions: {
      strict: true,
      target: 'ES2020',
      module: 'ESNext',
      moduleResolution: 'bundler',
      lib: ['ES2020', 'DOM', 'DOM.Iterable'],
      types: [],
      noEmit: true,
      skipLibCheck: true,
      paths: {
        '@control.ts/control': [relFromTmp('packages/control/dist/index.d.ts')],
        '@control.ts/control/dnd': [relFromTmp('packages/control/dist/dnd/index.d.ts')],
        '@control.ts/control/*': [relFromTmp('packages/control/dist/*.d.ts')],
        '@control.ts/min': [relFromTmp('packages/min/dist/index.d.ts')],
        '@control.ts/min/dnd': [relFromTmp('packages/min/dist/dnd/index.d.ts')],
        '@control.ts/min/*': [relFromTmp('packages/min/dist/*.d.ts')],
        '@control.ts/signals': [relFromTmp('packages/signals/dist/index.d.ts')],
        '@control.ts/signals/dnd': [relFromTmp('packages/signals/dist/dnd/index.d.ts')],
        '@control.ts/signals/*': [relFromTmp('packages/signals/dist/*.d.ts')],
        '@control.ts/router': [relFromTmp('packages/router/dist/index.d.ts')],
        '@control.ts/router/*': [relFromTmp('packages/router/dist/*.d.ts')],
        '@control.ts/ssr': [relFromTmp('packages/ssr/dist/index.d.ts')],
        '@control.ts/ssr/*': [relFromTmp('packages/ssr/dist/*.d.ts')],
      },
    },
    include: ['./*.ts', './ambient.d.ts'],
  };

  const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
  writeFileSync(tsconfigPath, `${JSON.stringify(tsconfig, null, 2)}\n`, 'utf8');

  execFileSync(process.execPath, [tscBin, '--noEmit', '-p', tsconfigPath], {
    cwd: REPO_ROOT,
    stdio: 'inherit',
  });

  console.log(`Verified ${checkedCount} TypeScript documentation examples across ${DOC_FILES.length} files.`);
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}
