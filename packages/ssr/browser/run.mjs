import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createRenderContext, renderDocument, renderIsland, renderToString } from '@control.ts/ssr/server';
import { build } from 'vite';

import { buildForm, buildTable } from './components.mjs';

const chrome =
  process.env.CHROME_BIN ||
  [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/chromium',
  ].find(existsSync) ||
  'google-chrome';

// Inline the consumer bundle so the test needs neither a dev server nor a driver.
const [bundle] = await build({
  configFile: false,
  logLevel: 'error',
  publicDir: false,
  build: {
    write: false,
    minify: false,
    lib: { entry: fileURLToPath(new URL('./client.mjs', import.meta.url)), formats: ['iife'], name: 'test' },
  },
});
const context = createRenderContext();
const page = renderDocument({
  html: [
    renderIsland('UserTable', buildTable, { context }).html,
    renderIsland('UserTable', buildTable, { context }).html,
    `<div id="form-root">${renderToString(buildForm, { hydrate: true }).html}</div>`,
  ].join(''),
  eventReplay: ['click', 'input', 'change', 'submit'],
});
const dir = mkdtempSync(join(tmpdir(), 'control-ssr-'));
try {
  const file = join(dir, 'index.html');
  const script = bundle.output[0].code.replaceAll('</script', '<\\/script');
  writeFileSync(
    file,
    page.replace('</body>', () => '<script>' + script + '</script></body>'),
  );
  const dom = execFileSync(
    chrome,
    [
      '--headless',
      '--disable-background-networking',
      '--no-first-run',
      '--no-default-browser-check',
      '--user-data-dir=' + join(dir, 'profile'),
      '--dump-dom',
      pathToFileURL(file).href,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 45000 },
  );
  const result = /<body>([\s\S]*?)<\/body>/.exec(dom)?.[1].trim();
  if (result !== 'PASS') throw new Error(result?.slice(0, 1000) || 'Browser test did not run');
  console.log('Browser hydration and event replay passed');
} finally {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
