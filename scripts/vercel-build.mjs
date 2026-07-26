import { spawnSync } from 'node:child_process';
import { ensureDirectUrl } from './ensure-direct-url.mjs';

// migrate + next build need the real production DATABASE_URL from Vercel.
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
        `[vercel-build] optional step failed (${command} ${args.join(' ')}); continuing.`,
      );
      return false;
    }
    process.exit(result.status ?? 1);
  }
  return true;
}

// Migrations are already applied on prod. Neon free-tier network transfer
// exhaustion (or pooler lock timeouts) must not block shipping app code.
// Set REQUIRE_MIGRATE=1 on Vercel to fail the build if migrate fails.
const requireMigrate = process.env.REQUIRE_MIGRATE === '1';
console.log('[vercel-build] running prisma migrate deploy…');
run('npx', ['prisma', 'migrate', 'deploy'], { optional: !requireMigrate });

console.log('[vercel-build] running next build…');
run('npx', ['next', 'build']);
