import { spawnSync } from 'node:child_process';
import { ensureDirectUrl } from './ensure-direct-url.mjs';

// Render Free Web Service build: migrate (best-effort) then next build.
ensureDirectUrl({ allowPlaceholder: false });

function run(command, args, { optional = false } = {}) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    if (optional) {
      console.warn(
        `[render-build] optional step failed (${command} ${args.join(' ')}); continuing.`,
      );
      return false;
    }
    process.exit(result.status ?? 1);
  }
  return true;
}

const requireMigrate = process.env.REQUIRE_MIGRATE === '1';
console.log('[render-build] running prisma migrate deploy…');
run('npx', ['prisma', 'migrate', 'deploy'], { optional: !requireMigrate });

console.log('[render-build] running next build…');
run('npx', ['next', 'build']);
