import { execSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';

const packageDirs = ['control', 'min', 'signals', 'router', 'ssr', 'design-system'];

function checkTarget(files, target, label) {
  if (typeof target === 'string') {
    if (!files.has(target)) throw new Error(`${label} points to a file missing from the package: ${target}`);
  } else {
    for (const [condition, path] of Object.entries(target)) {
      checkTarget(files, path, `${label} (${condition})`);
    }
  }
}

for (const dir of packageDirs) {
  const cwd = new URL(`../packages/${dir}/`, import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL('package.json', cwd), 'utf8'));
  const archive = `check-exports-${randomUUID()}.tgz`;
  try {
    const packed = JSON.parse(
      execSync(`pnpm pack --json --out ${archive}`, {
        cwd,
        encoding: 'utf8',
      }),
    );
    const files = new Set(packed.files.map(({ path }) => `./${path}`));
    for (const [subpath, target] of Object.entries(manifest.exports)) {
      checkTarget(files, target, `${manifest.name} ${subpath}`);
    }
    console.log(`Verified packed exports for ${manifest.name}`);
  } finally {
    rmSync(new URL(archive, cwd), { force: true });
  }
}
