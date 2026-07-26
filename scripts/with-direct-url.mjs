import { spawnSync } from 'node:child_process';
import { ensureDirectUrl } from './ensure-direct-url.mjs';

ensureDirectUrl();

const args = process.argv.slice(2);
if (args.length === 0) process.exit(0);

const result = spawnSync(args[0], args.slice(1), {
  stdio: 'inherit',
  env: process.env,
  shell: process.platform === 'win32',
});
process.exit(result.status ?? 1);
