import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const requireFromMin = createRequire(new URL('../packages/min/package.json', import.meta.url));
const { build } = await import(pathToFileURL(requireFromMin.resolve('vite')).href);

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const VIRTUAL_ENTRY_ID = '\0virtual:bundle-size-entry';

function virtualEntryPlugin(code) {
  return {
    name: 'virtual-bundle-size-entry',
    resolveId(id) {
      if (id === VIRTUAL_ENTRY_ID) return id;
    },
    load(id) {
      if (id === VIRTUAL_ENTRY_ID) return code;
    },
  };
}

async function measureScenario(scenario) {
  const result = await build({
    configFile: false,
    publicDir: false,
    root: path.join(REPO_ROOT, scenario.root),
    logLevel: 'silent',
    plugins: [virtualEntryPlugin(scenario.code)],
    build: {
      write: false,
      target: 'es2020',
      minify: true,
      modulePreload: { polyfill: false },
      rollupOptions: {
        input: VIRTUAL_ENTRY_ID,
      },
    },
  });

  const outputs = Array.isArray(result) ? result : [result];
  const chunks = outputs.flatMap((output) => output.output).filter((item) => item.type === 'chunk');
  const combinedCode = chunks.map((chunk) => chunk.code).join('\n');
  const rawBytes = Buffer.byteLength(combinedCode, 'utf8');
  const gzipBytes = gzipSync(combinedCode).byteLength;

  return {
    ...scenario,
    rawBytes,
    gzipBytes,
  };
}

const scenarios = [
  {
    name: 'div (@control.ts/min)',
    root: 'packages/min',
    budgetGzip: 700,
    code: `import { div } from '@control.ts/min';\nconsole.log(div({ className: 'box', txt: 'Hello' }));\n`,
  },
  {
    name: 'div (@control.ts/min/element-tags)',
    root: 'packages/min',
    budgetGzip: 700,
    code: `import { div } from '@control.ts/min/element-tags';\nconsole.log(div({ className: 'box', txt: 'Hello' }));\n`,
  },
  {
    name: 'div$ (@control.ts/min)',
    root: 'packages/min',
    budgetGzip: 2400,
    code: `import { div$ } from '@control.ts/min';\nconsole.log(div$({ className: 'box', txt: 'Hello' }));\n`,
  },
  {
    name: 'menu + mount (@control.ts/min)',
    root: 'packages/min',
    budgetGzip: 1700,
    code: `import { a, li, mount, nav, ul } from '@control.ts/min';\nmount(document.body, nav({ className: 'nav' }, ul({}, li({}, a({ href: '/', txt: 'Home' })))));\n`,
  },
  {
    name: 'button$ + Signal (@control.ts/signals)',
    root: 'packages/signals',
    budgetGzip: 5000,
    code: `import { $, button$ } from '@control.ts/signals';\nconst label = $('Click');\nconsole.log(button$({ txt: label, onclick: () => { label.value = 'Done'; } }));\n`,
  },
  {
    name: 'matchRoute (@control.ts/router/matcher)',
    root: 'packages/router',
    budgetGzip: 600,
    code: `import { matchRoute } from '@control.ts/router/matcher';\nconsole.log(matchRoute('/items/:id', '/items/1'));\n`,
  },
  {
    name: 'createRouter + defineRoute (@control.ts/router)',
    root: 'packages/router',
    budgetGzip: 2100,
    code: `import { createRouter, defineRoute } from '@control.ts/router';\nconsole.log(createRouter({ routes: [defineRoute({ path: '/items/:id', component: ({ params }) => { throw params.id; } })] }));\n`,
  },
  {
    name: 'hydrate (@control.ts/ssr/client)',
    root: 'packages/ssr',
    budgetGzip: 4600,
    code: `import { hydrate } from '@control.ts/ssr/client';\nconsole.log(hydrate(document.body, () => document.createElement('div')));\n`,
  },
  {
    name: 'hydrateIslands (@control.ts/ssr/client)',
    root: 'packages/ssr',
    budgetGzip: 5600,
    code: `import { hydrateIslands } from '@control.ts/ssr/client';\nconsole.log(hydrateIslands({ counter: () => () => document.createElement('div') }));\n`,
  },
  {
    name: 'hydrate + replay (@control.ts/ssr/client)',
    root: 'packages/ssr',
    budgetGzip: 6200,
    code: `import { hydrate, replayQueuedEvents } from '@control.ts/ssr/client';\nconsole.log(hydrate(document.body, () => document.createElement('div'), { replayEvents: replayQueuedEvents }));\n`,
  },
  {
    name: 'hydrateIslands + replay (@control.ts/ssr/client)',
    root: 'packages/ssr',
    budgetGzip: 7200,
    code: `import { hydrateIslands, replayQueuedEvents } from '@control.ts/ssr/client';\nconsole.log(hydrateIslands({ counter: () => () => document.createElement('div') }, { replayEvents: replayQueuedEvents }));\n`,
  },
];

const results = [];
for (const scenario of scenarios) {
  results.push(await measureScenario(scenario));
}

const nameWidth = Math.max(...results.map((r) => r.name.length), 'Scenario'.length);
const pad = (value, width) => String(value).padStart(width);
console.log(
  `${'Scenario'.padEnd(nameWidth)} | ${pad('Minified (B)', 12)} | ${pad('Gzip (B)', 8)} | ${pad('Budget (B)', 10)} | Status`,
);
console.log(`${'-'.repeat(nameWidth)}-+-${'-'.repeat(12)}-+-${'-'.repeat(8)}-+-${'-'.repeat(10)}-+-------`);

let failed = false;
for (const row of results) {
  const ok = row.gzipBytes <= row.budgetGzip;
  if (!ok) failed = true;
  console.log(
    `${row.name.padEnd(nameWidth)} | ${pad(row.rawBytes, 12)} | ${pad(row.gzipBytes, 8)} | ${pad(row.budgetGzip, 10)} | ${ok ? 'PASS' : 'FAIL'}`,
  );
}

const rootDiv = results.find((r) => r.name === 'div (@control.ts/min)');
const directDiv = results.find((r) => r.name === 'div (@control.ts/min/element-tags)');
if (rootDiv && directDiv) {
  const diff = rootDiv.gzipBytes - directDiv.gzipBytes;
  if (diff > 32) {
    console.error(
      `Tree-shaking regression: div (@control.ts/min) (${rootDiv.gzipBytes} B) exceeds div (@control.ts/min/element-tags) (${directDiv.gzipBytes} B) by ${diff} B (max +32 B).`,
    );
    failed = true;
  } else {
    console.log(
      `Tree-shaking check passed: root div vs element-tags delta is ${diff >= 0 ? `+${diff}` : diff} B (limit +32 B).`,
    );
  }
}

function parseByteValue(cell) {
  const match = cell
    .replace(/`/g, '')
    .trim()
    .match(/^([\d,]+)(?:\s*B)?$/);
  if (!match) return Number.NaN;
  return Number.parseInt(match[1].replace(/,/g, ''), 10);
}

function getMarkdownRowCells(content, label) {
  const lines = content.split(/\r?\n/);
  for (const line of lines) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line
      .trim()
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());
    if (cells[0] === label) {
      return cells;
    }
  }
  return null;
}

function verifyDocsSync(measuredResults) {
  const byName = new Map(measuredResults.map((row) => [row.name, row]));
  const driftErrors = [];

  const checkDoc = (relativePath, checks) => {
    const fullPath = path.join(REPO_ROOT, relativePath);
    const content = readFileSync(fullPath, 'utf8');

    for (const check of checks) {
      const result = byName.get(check.scenario);
      if (!result) {
        driftErrors.push(`${relativePath}: unknown scenario "${check.scenario}"`);
        continue;
      }

      const cells = getMarkdownRowCells(content, check.label);
      if (!cells) {
        driftErrors.push(`${relativePath}: missing table row "${check.label}"`);
        continue;
      }

      for (const column of check.columns) {
        const expected = result[column.field];
        const actual = parseByteValue(cells[column.index] ?? '');
        if (actual !== expected) {
          driftErrors.push(
            `${relativePath} ("${check.label}", ${column.name}): documented ${cells[column.index] ?? '<missing>'} != measured ${expected.toLocaleString('en-US')} B`,
          );
        }
      }
    }
  };

  checkDoc('README.md', [
    {
      label: 'Plain `div()` (`@control.ts/min` or `@control.ts/min/element-tags`)',
      scenario: 'div (@control.ts/min)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Menu with `mount()` (`@control.ts/min`)',
      scenario: 'menu + mount (@control.ts/min)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Managed `div$()` (`BaseComponent`, `@control.ts/min`)',
      scenario: 'div$ (@control.ts/min)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Reactive `button$()` + `Signal` (`@control.ts/signals`, incl. `@preact/signals-core`)',
      scenario: 'button$ + Signal (@control.ts/signals)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Route matcher `matchRoute()` (`@control.ts/router/matcher`)',
      scenario: 'matchRoute (@control.ts/router/matcher)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Core `createRouter()` + `defineRoute()` (`@control.ts/router`)',
      scenario: 'createRouter + defineRoute (@control.ts/router)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Client hydration `hydrate()` (`@control.ts/ssr/client`)',
      scenario: 'hydrate (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Island orchestrator `hydrateIslands()` (`@control.ts/ssr/client`)',
      scenario: 'hydrateIslands (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Client hydration `hydrate()` + `replayQueuedEvents()` (`@control.ts/ssr/client`)',
      scenario: 'hydrate + replay (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
    {
      label: 'Island orchestrator `hydrateIslands()` + `replayQueuedEvents()` (`@control.ts/ssr/client`)',
      scenario: 'hydrateIslands + replay (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped' },
      ],
    },
  ]);

  checkDoc('docs/getting-started.md', [
    {
      label: '**Plain DOM factories**',
      scenario: 'div (@control.ts/min)',
      columns: [{ index: 2, field: 'gzipBytes', name: 'Measured Gzipped Size' }],
    },
    {
      label: '**Managed `BaseComponent`**',
      scenario: 'div$ (@control.ts/min)',
      columns: [{ index: 2, field: 'gzipBytes', name: 'Measured Gzipped Size' }],
    },
    {
      label: '**Reactive Signals**',
      scenario: 'button$ + Signal (@control.ts/signals)',
      columns: [{ index: 2, field: 'gzipBytes', name: 'Measured Gzipped Size' }],
    },
  ]);

  checkDoc('docs/benchmarks-and-size.md', [
    {
      label: '`div` (`@control.ts/min`)',
      scenario: 'div (@control.ts/min)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`div` (`@control.ts/min/element-tags`)',
      scenario: 'div (@control.ts/min/element-tags)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`menu + mount` (`@control.ts/min`)',
      scenario: 'menu + mount (@control.ts/min)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`div$` (`@control.ts/min`)',
      scenario: 'div$ (@control.ts/min)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`button$ + Signal` (`@control.ts/signals`)',
      scenario: 'button$ + Signal (@control.ts/signals)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`matchRoute` (`@control.ts/router/matcher`)',
      scenario: 'matchRoute (@control.ts/router/matcher)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`createRouter + defineRoute` (`@control.ts/router`)',
      scenario: 'createRouter + defineRoute (@control.ts/router)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`hydrate` (`@control.ts/ssr/client`)',
      scenario: 'hydrate (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`hydrateIslands` (`@control.ts/ssr/client`)',
      scenario: 'hydrateIslands (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`hydrate + replay` (`@control.ts/ssr/client`)',
      scenario: 'hydrate + replay (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
    {
      label: '`hydrateIslands + replay` (`@control.ts/ssr/client`)',
      scenario: 'hydrateIslands + replay (@control.ts/ssr/client)',
      columns: [
        { index: 1, field: 'rawBytes', name: 'Minified (B)' },
        { index: 2, field: 'gzipBytes', name: 'Gzipped (B)' },
        { index: 3, field: 'budgetGzip', name: 'Budget (B)' },
      ],
    },
  ]);

  if (driftErrors.length > 0) {
    console.error('Bundle-size documentation drift detected:');
    for (const error of driftErrors) {
      console.error(`  - ${error}`);
    }
    return false;
  }

  console.log(
    'Bundle-size documentation sync check passed (README.md, docs/getting-started.md, docs/benchmarks-and-size.md).',
  );
  return true;
}

if (!verifyDocsSync(results)) {
  failed = true;
}

if (failed) {
  process.exitCode = 1;
}
