import { execFileSync } from 'node:child_process';
import { arch, platform } from 'node:os';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const includeBench = process.argv.includes('--bench');
const pnpmCmd = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm';

console.log(`Environment: Node ${process.version}, ${platform()} ${arch()}`);
console.log('');
console.log('=== Bundle Size Report ===');
execFileSync(process.execPath, [fileURLToPath(new URL('./check-bundle-size.mjs', import.meta.url))], {
  cwd: REPO_ROOT,
  stdio: 'inherit',
});

if (includeBench) {
  console.log('');
  console.log('=== Benchmark Report ===');
  execFileSync(pnpmCmd, ['run', 'bench'], {
    cwd: REPO_ROOT,
    shell: process.platform === 'win32',
    stdio: 'inherit',
  });
}
