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

if (failed) {
  process.exitCode = 1;
}
