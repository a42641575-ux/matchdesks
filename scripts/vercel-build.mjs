import { spawnSync } from 'node:child_process';
import { ensureDirectUrl } from './ensure-direct-url.mjs';

// migrate + next build need the real production DATABASE_URL from Vercel.
ensureDirectUrl({ allowPlaceholder: false });

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('npx', ['prisma', 'migrate', 'deploy']);
run('npx', ['next', 'build']);
